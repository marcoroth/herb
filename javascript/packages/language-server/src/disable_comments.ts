import { Position, SourceOffsets, Visitor } from "@herb-tools/core"
import { Herb } from "@herb-tools/node-wasm"
import { EnclosingTags, parseHerbDisableContent } from "@herb-tools/linter"
import { Range, TextEdit } from "vscode-languageserver/node"

import type { ERBCommentNode, HerbDirectiveNode, ParseOptions } from "@herb-tools/core"

interface DisableComment {
  node: HerbDirectiveNode | ERBCommentNode
  rules: string
}

class DisableCommentCollector extends Visitor {
  public readonly comments = new Map<number, DisableComment>()

  visitHerbDirectiveNode(node: HerbDirectiveNode): void {
    if (node.key?.value === "disable") this.collect({ node, rules: node.arguments?.value ?? "" })
  }

  visitERBCommentNode(node: ERBCommentNode): void {
    const comment = parseHerbDisableContent(node.content?.value ?? "")

    if (comment) this.collect({ node, rules: comment.rulesString })
  }

  private collect(comment: DisableComment): void {
    const { start, end } = comment.node.location

    if (start.line === end.line && !this.comments.has(start.line)) this.comments.set(start.line, comment)
  }
}

/**
 * The `herb:disable` comments of a template, and the edits that add rules to them.
 */
export class DisableComments {
  private readonly source: string
  private readonly lines: string[]
  private readonly offsets: SourceOffsets
  private readonly enclosingTags: EnclosingTags
  private readonly comments: Map<number, DisableComment>

  constructor(source: string, parserOptions?: ParseOptions) {
    const parseResult = Herb.parse(source, { ...parserOptions, herb_directives: true })
    const collector = new DisableCommentCollector()
    collector.visit(parseResult.value)

    this.source = source
    this.lines = source.split(/\r\n|\r|\n/)
    this.offsets = SourceOffsets.for(source)
    this.enclosingTags = new EnclosingTags(parseResult, Herb.lex(source, parserOptions))
    this.comments = collector.comments
  }

  /**
   * The line a comment for an offense starting at `position` belongs on, or `null` when there is none.
   * Columns of `position` count UTF-16 code units, the way editors do.
   */
  lineFor(position: Position): number | null {
    if (position.line > this.lines.length) return null

    const index = this.offsets.stringIndexFromPosition(position)
    const start = index === null ? position : this.offsets.characterPositionFromStringIndex(index)
    const candidates = this.enclosingTags.disableLinesFor(start)

    return candidates.find(line => this.comments.has(line) || this.enclosingTags.allowsCommentAfter(line)) ?? null
  }

  /**
   * The edit that disables a rule, or `all` rules, in the comment on a line. Returns `null` when
   * the comment already names the rule.
   */
  editFor(line: number, ruleName: string): TextEdit | null {
    const lineText = this.lines[line - 1]
    const range = Range.create(line - 1, 0, line - 1, lineText.length)
    const comment = this.comments.get(line)

    if (!comment) return TextEdit.replace(range, `${lineText} <%# herb:disable ${ruleName} %>`)

    const entries = this.entriesOf(comment)
    const lineScopedNames = entries.flatMap(entry => entry.ruleNames)
    const fileScopedNames = entries.flatMap(entry => entry.fileScopedEntries.map(({ name }) => name))

    if (lineScopedNames.includes("all")) return null
    if ([...lineScopedNames, ...fileScopedNames].includes(ruleName)) return null

    const keptEntries = ruleName === "all" ? entries.filter(entry => entry.fileScopedEntries.length > 0) : entries
    const rules = [...keptEntries.map(entry => entry.rulesString), ruleName].join(", ")

    const lineStart = this.offsets.stringIndexFromPosition(new Position(line, 0))
    const start = this.offsets.stringIndexFromCharacterPosition(comment.node.location.start)
    const end = this.offsets.stringIndexFromCharacterPosition(comment.node.location.end)

    if (lineStart === null || start === null || end === null) return null

    const before = this.source.slice(lineStart, start)
    const after = this.source.slice(end, lineStart + lineText.length)

    return TextEdit.replace(range, `${before}<%# herb:disable ${rules} ${comment.node.tag_closing?.value ?? "%>"}${after}`)
  }

  private entriesOf(comment: DisableComment) {
    return comment.rules.split(",").flatMap(entry => parseHerbDisableContent(`herb:disable ${entry}`) ?? [])
  }
}
