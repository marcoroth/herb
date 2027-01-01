import { TextEdit, Range, Position } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { ParserService } from "./parser_service"
import { LineContextCollector } from "./line_context_collector"

import { lineIndexFromColumn, lspLine } from "./range_utils"
import { determineStrategy, commentLineContent, uncommentLineContent, uncommentERBText, carriesCommentedTagPrefix, spansMultipleLines } from "./comment_ast_utils"

import { isERBCommentNode, isInlineRubyCommentNode } from "@herb-tools/core"

import type { LineInfo } from "./line_context_collector"
import type { ERBContentNode, HTMLCommentNode } from "@herb-tools/core"

export class CommentProvider {
  private parserService: ParserService

  constructor(parserService: ParserService) {
    this.parserService = parserService
  }

  toggleLineComment(document: TextDocument, range: Range): TextEdit[] {
    const parseResult = this.parserService.parseDocument(document)
    const collector = new LineContextCollector()

    collector.visit(parseResult.document)

    const startLine = range.start.line
    const endLine = range.end.line
    const lineInfos: LineInfo[] = []

    for (let line = startLine; line <= endLine; line++) {
      const lineText = this.getLineText(document, line)

      if (lineText.trim() === "") {
        continue
      }

      if (this.lineIsIfFalseWrapped(lineText) !== null) {
        lineInfos.push({ line, context: "erb-comment", node: null })
        continue
      }

      const htmlCommentNode = collector.htmlCommentNodesPerLine.get(line)
      const info = collector.lineMap.get(line)

      if (htmlCommentNode && this.htmlCommentSpansLine(htmlCommentNode, lineText)) {
        lineInfos.push({ line, context: "html-comment", node: htmlCommentNode })
      } else if (info) {
        if (info.context === "ruby") {
          const context = lineText.trimStart().startsWith("#") ? "erb-comment" : "ruby"

          lineInfos.push({ line, context, node: info.node })
        } else if (info.context === "html-comment") {
          lineInfos.push({ line, context: "html-content", node: null })
        } else {
          lineInfos.push(info)
        }
      } else {
        lineInfos.push({ line, context: "html-content", node: null })
      }
    }

    if (lineInfos.length === 0) return []

    const allCommented = lineInfos.every(
      info => info.context === "erb-comment" || info.context === "html-comment"
    )

    const edits: TextEdit[] = []

    if (allCommented) {
      for (const info of lineInfos) {
        const lineText = this.getLineText(document, info.line)
        const edit = this.uncommentLine(info, lineText, collector, document.uri)

        if (edit) edits.push(edit)
      }
    } else {
      for (const info of lineInfos) {
        if (info.context === "erb-comment" || info.context === "html-comment") continue

        const lineText = this.getLineText(document, info.line)
        const erbNodes = collector.erbNodesPerLine.get(info.line) || []
        const edit = this.commentLine(info, lineText, erbNodes, collector, document.uri)

        if (edit) edits.push(edit)
      }
    }

    return edits
  }

  toggleBlockComment(document: TextDocument, range: Range): TextEdit[] {
    const parseResult = this.parserService.parseDocument(document)
    const collector = new LineContextCollector()

    collector.visit(parseResult.document)

    if (this.selectionIsRubyLines(document, collector, range.start.line, range.end.line)) {
      return this.toggleRubyLineComments(document, range.start.line, range.end.line)
    }

    const { startLine, endLine } = this.expandAcrossMultilineTags(collector, range.start.line, range.end.line)

    const firstLineText = this.getLineText(document, startLine)
    const lastLineText = this.getLineText(document, endLine)
    const isWrapped = firstLineText.trim() === "<% if false %>" && lastLineText.trim() === "<% end %>"

    if (isWrapped) {
      return [
        TextEdit.del(Range.create(endLine, 0, endLine + 1, 0)),
        TextEdit.del(Range.create(startLine, 0, startLine + 1, 0)),
      ]
    } else {
      const firstLineIndent = this.getIndentation(firstLineText)

      return [
        TextEdit.insert(Position.create(endLine + 1, 0), `${firstLineIndent}<% end %>\n`),
        TextEdit.insert(Position.create(startLine, 0), `${firstLineIndent}<% if false %>\n`),
      ]
    }
  }

  private commentLine(info: LineInfo, lineText: string, erbNodes: ERBContentNode[], collector: LineContextCollector, uri: string): TextEdit | null {
    const lineRange = Range.create(info.line, 0, info.line, lineText.length)
    const indent = this.getIndentation(lineText)
    const content = lineText.trimStart()
    const htmlCommentNode = collector.htmlCommentNodesPerLine.get(info.line)

    if (info.context === "ruby") {
      return TextEdit.insert(Position.create(info.line, indent.length), "# ")
    }

    if (htmlCommentNode) {
      return TextEdit.replace(lineRange, `${indent}<% if false %>${content}<% end %>`)
    }

    const strategy = determineStrategy(erbNodes, lineText)

    if (strategy === "single-erb") {
      const node = erbNodes[0]
      const insertColumn = lineIndexFromColumn(lineText, node.tag_opening!.location.start.column) + 2

      return TextEdit.insert(Position.create(info.line, insertColumn), "#")
    }

    const result = commentLineContent(lineText, erbNodes, strategy, this.parserService, uri)

    return TextEdit.replace(lineRange, indent + result)
  }

  private lineIsIfFalseWrapped(lineText: string): string | null {
    const trimmed = lineText.trimStart()
    const indent = this.getIndentation(lineText)

    if (trimmed.startsWith("<% if false %>") && trimmed.endsWith("<% end %>")) {
      const inner = trimmed.slice("<% if false %>".length, -"<% end %>".length)

      return indent + inner
    }

    return null
  }

  private expandAcrossMultilineTags(collector: LineContextCollector, startLine: number, endLine: number): { startLine: number, endLine: number } {
    const startInfo = collector.lineMap.get(startLine)
    const endInfo = collector.lineMap.get(endLine)
    const startNode = startInfo?.node as ERBContentNode | null
    const endNode = endInfo?.node as ERBContentNode | null

    if (startNode?.tag_opening && (startInfo!.context === "ruby" || startInfo!.context === "erb-comment")) {
      startLine = Math.min(startLine, lspLine(startNode.tag_opening.location.start))
    }

    if (endNode?.tag_closing && (endInfo!.context === "ruby" || endInfo!.context === "erb-comment" || endInfo!.context === "erb-tag")) {
      endLine = Math.max(endLine, lspLine(endNode.tag_closing.location.end))
    }

    return { startLine, endLine }
  }

  private selectionIsRubyLines(document: TextDocument, collector: LineContextCollector, startLine: number, endLine: number): boolean {
    let hasRubyLine = false

    for (let line = startLine; line <= endLine; line++) {
      const lineText = this.getLineText(document, line)

      if (lineText.trim() === "") continue
      if (collector.lineMap.get(line)?.context !== "ruby") return false

      hasRubyLine = true
    }

    return hasRubyLine
  }

  private toggleRubyLineComments(document: TextDocument, startLine: number, endLine: number): TextEdit[] {
    const lineTexts: { line: number, text: string }[] = []

    for (let line = startLine; line <= endLine; line++) {
      const text = this.getLineText(document, line)

      if (text.trim() !== "") {
        lineTexts.push({ line, text })
      }
    }

    const allCommented = lineTexts.every(({ text }) => text.trimStart().startsWith("#"))
    const edits: TextEdit[] = []

    for (const { line, text } of lineTexts) {
      const edit = allCommented
        ? this.uncommentRubyLine(text, line)
        : TextEdit.insert(Position.create(line, this.getIndentation(text).length), "# ")

      if (edit) edits.push(edit)
    }

    return edits
  }

  private uncommentLine(info: LineInfo, lineText: string, collector: LineContextCollector, uri: string): TextEdit | null {
    const lineRange = Range.create(info.line, 0, info.line, lineText.length)
    const indent = this.getIndentation(lineText)
    const ifFalseContent = this.lineIsIfFalseWrapped(lineText)

    if (ifFalseContent !== null) {
      return TextEdit.replace(lineRange, ifFalseContent)
    }

    if (info.context === "erb-comment") {
      const node = info.node as ERBContentNode | null
      if (!node?.tag_opening || !node?.tag_closing) return null

      if (!(isERBCommentNode(node) || isInlineRubyCommentNode(node)) || lspLine(node.tag_opening.location.start) !== info.line) {
        return this.uncommentRubyLine(lineText, info.line)
      }

      const contentValue = (node as any).content?.value as string | null
      const trimmedContent = contentValue?.trim() || ""

      if (trimmedContent.startsWith("<") && !trimmedContent.startsWith("<%")) {
        return TextEdit.replace(lineRange, `${indent}${trimmedContent}`)
      }

      const erbNodes = collector.erbNodesPerLine.get(info.line) || []
      const continued = erbNodes.find(spansMultipleLines)

      if (continued?.tag_opening?.value === "<%#") {
        const tagStart = lineIndexFromColumn(lineText, continued.tag_opening.location.start.column)
        const before = uncommentLineContent(lineText.substring(indent.length, tagStart), this.parserService, uri)
        const tag = uncommentERBText(lineText.substring(tagStart), continued, this.parserService.commentedERBTagPrefixes(undefined, uri))

        return TextEdit.replace(lineRange, indent + before + tag)
      }

      if (erbNodes.length > 1) {
        const content = lineText.trimStart()
        const result = uncommentLineContent(content, this.parserService, uri)

        return TextEdit.replace(lineRange, indent + result)
      }

      const hashColumn = lineIndexFromColumn(lineText, node.tag_opening.location.start.column) + 2

      if (carriesCommentedTagPrefix(contentValue ?? "", this.parserService.commentedERBTagPrefixes(undefined, uri))) {
        return TextEdit.del(Range.create(info.line, hashColumn, info.line, hashColumn + 2))
      }

      return TextEdit.del(Range.create(info.line, hashColumn, info.line, hashColumn + 1))
    }

    if (info.context === "html-comment") {
      const commentNode = info.node as HTMLCommentNode | null

      if (commentNode?.comment_start && commentNode?.comment_end) {
        const contentStart = lineIndexFromColumn(lineText, commentNode.comment_start.location.end.column)
        const contentEnd = lineIndexFromColumn(lineText, commentNode.comment_end.location.start.column)
        const innerContent = lineText.substring(contentStart, contentEnd).trim()

        const result = uncommentLineContent(innerContent, this.parserService, uri)

        return TextEdit.replace(lineRange, `${indent}${result}`)
      }
    }

    return null
  }

  private uncommentRubyLine(lineText: string, line: number): TextEdit | null {
    const content = lineText.trimStart()

    if (!content.startsWith("#")) return null

    const hashColumn = lineText.length - content.length
    const deleteLength = content.startsWith("# ") ? 2 : 1

    return TextEdit.del(Range.create(line, hashColumn, line, hashColumn + deleteLength))
  }

  private htmlCommentSpansLine(node: HTMLCommentNode, lineText: string): boolean {
    if (!node.comment_start || !node.comment_end) return false
    if (node.comment_start.location.start.line !== node.comment_end.location.end.line) return false

    const commentStart = lineIndexFromColumn(lineText, node.comment_start.location.start.column)
    const commentEnd = lineIndexFromColumn(lineText, node.comment_end.location.end.column)
    const contentBefore = lineText.substring(0, commentStart).trim()
    const contentAfter = lineText.substring(commentEnd).trim()

    return contentBefore === "" && contentAfter === ""
  }

  private getLineText(document: TextDocument, line: number): string {
    return document.getText(Range.create(line, 0, line + 1, 0)).replace(/\n$/, "")
  }

  private getIndentation(lineText: string): string {
    const match = lineText.match(/^(\s*)/)

    return match ? match[1] : ""
  }
}
