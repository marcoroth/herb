import { IdentityPrinter } from "@herb-tools/printer"

import {
  ERBContentNode,
  Token,
  getSourceBody,
  getTagName,
  isERBOutputNode,
  isHTMLTextNode,
  isInlineElement,
  isLiteralNode,
  isWhitespacePreservingElement,
} from "@herb-tools/core"

import type * as Nodes from "@herb-tools/core"

const ERB_TAG_MODIFIERS = new Set(["#", "=", "-", "%"])

const BARE = /[A-Za-z0-9\-_=]/
const QUOTE = /["']/

const UNKNOWN_OUTPUT = "a"

export function erbTagContent(node: Nodes.Node): string {
  return ((node as unknown as { content?: { value?: string } }).content?.value) ?? ""
}

export function endsInLineComment(content: string): boolean {
  const line = content.slice(content.lastIndexOf("\n") + 1)
  const stack: string[] = []

  const INTERPOLATION = ""

  for (let index = 0; index < line.length; index++) {
    const character = line[index]
    const quote = stack[stack.length - 1]

    if (quote) {
      if (character === "\\") {
        index++
      } else if (character === "#" && line[index + 1] === "{" && quote !== "'") {
        stack.push(INTERPOLATION)
        index++
      } else if (character === quote) {
        stack.pop()
      }

      continue
    }

    if (character === '"' || character === "'" || character === "`") {
      stack.push(character)
    } else if (character === "}" && stack.length > 0) {
      stack.pop()
    } else if (character === "#" && line[index + 1] !== "{") {
      return stack.length === 0
    }
  }

  return false
}

function isConditionalComment(node: Nodes.HTMLCommentNode): boolean {
  const text = node.children.map(child => (isHTMLTextNode(child) || isLiteralNode(child) ? child.content : "")).join("")

  return text.trimStart().startsWith("[if") || text.includes("<![endif]")
}

function isHerbDirective(node: Nodes.ERBCommentNode): boolean {
  return erbTagContent(node).trimStart().startsWith("herb:")
}

/**
 * Prints an HTML+ERB document with the whitespace that does not survive rendering
 * removed, and with the comments that carry no markup left out.
 */
export class MinifyPrinter extends IdentityPrinter {
  private pendingSpace = false
  private hasRenderedContent = false
  private preserveDepth = 0
  private printingConditionalTags = false
  private pendingNewline = false
  private openTagDepth = 0
  private attributeDepth = 0
  private attributeNameDepth = 0
  private attributeName: string | null = null
  private attributeQuote: string | null = null
  private attributeFromHelper = false
  private printingComment = false
  private lastRendered = ""

  private emit(content: string, rendered = true): void {
    this.flushNewline()
    this.write(content)

    if (rendered && content.length > 0) {
      this.lastRendered = content[content.length - 1]
    }
  }

  private flushNewline(): void {
    if (!this.pendingNewline) return

    this.pendingNewline = false
    this.write("\n")
    this.lastRendered = "\n"
  }

  private flushSpace(): void {
    if (this.pendingSpace && this.hasRenderedContent) this.emit(" ")

    this.pendingSpace = false
  }

  private separate(alsoAfterQuote: boolean): void {
    if (BARE.test(this.lastRendered) || (alsoAfterQuote && QUOTE.test(this.lastRendered))) {
      this.emit(" ")
    }
  }

  private writeText(content: string): void {
    if (this.preserveDepth > 0) {
      this.emit(content)
      this.hasRenderedContent = true
      return
    }

    const collapsed = content.replace(/\s+/g, " ")
    const core = collapsed.trim()

    if (collapsed.startsWith(" ")) this.pendingSpace = true

    if (core === "") return

    this.flushSpace()
    this.emit(core)

    this.hasRenderedContent = true
    this.pendingSpace = collapsed.endsWith(" ")
  }

  visitHTMLTextNode(node: Nodes.HTMLTextNode): void {
    this.writeText(node.content)
  }

  visitLiteralNode(node: Nodes.LiteralNode): void {
    if (this.attributeDepth > 0) {
      const content = this.escapeAttributeContent(node.content)

      if (this.attributeName === "class") {
        this.writeText(content)
      } else {
        this.emit(content)
      }

      return
    }

    if (this.openTagDepth > 0 || this.preserveDepth > 0) {
      this.emit(node.content)
      return
    }

    this.writeText(node.content)
  }

  private escapeAttributeContent(content: string): string {
    const escaped = this.attributeFromHelper ? content.replaceAll("&", "&amp;") : content

    return this.attributeQuote === '"' ? escaped.replaceAll('"', "&quot;") : escaped
  }

  visitWhitespaceNode(_node: Nodes.WhitespaceNode): void {
    if (this.openTagDepth > 0) return

    this.pendingSpace = true
  }

  private printConditionalTags(conditional: Nodes.Node): void {
    this.printingConditionalTags = true
    this.visit(conditional)
    this.printingConditionalTags = false
  }

  private printElement(
    tagName: string,
    open: Nodes.Node | null,
    body: Nodes.Node[],
    close: Nodes.Node | null,
    printTag: (tag: Nodes.Node) => void = tag => this.visit(tag),
  ): void {
    const inline = isInlineElement(tagName)
    const preserve = isWhitespacePreservingElement(tagName)

    if (inline) {
      this.flushSpace()
    } else {
      this.pendingSpace = false
    }

    if (open) printTag(open)

    if (!inline) this.hasRenderedContent = false

    if (preserve) this.preserveDepth++

    for (const child of body) this.visit(child)

    if (preserve) this.preserveDepth--

    if (!inline) this.pendingSpace = false

    if (close) printTag(close)

    if (!inline) this.pendingSpace = false

    this.hasRenderedContent = inline
  }

  visitHTMLElementNode(node: Nodes.HTMLElementNode): void {
    this.printElement(getTagName(node) ?? "", node.open_tag, getSourceBody(node), node.close_tag)
  }

  visitHTMLConditionalElementNode(node: Nodes.HTMLConditionalElementNode): void {
    this.printElement(
      node.tag_name?.value ?? "",
      node.open_conditional,
      node.body,
      node.close_conditional,
      conditional => this.printConditionalTags(conditional),
    )
  }

  private printsPreservingConditionalTag(node: Nodes.HTMLOpenTagNode | Nodes.HTMLCloseTagNode): boolean {
    return this.printingConditionalTags && isWhitespacePreservingElement(node)
  }

  visitHTMLOpenTagNode(node: Nodes.HTMLOpenTagNode): void {
    this.emit(node.tag_opening?.value ?? "<")
    this.emit(node.tag_name?.value ?? "")

    this.openTagDepth++

    for (const child of node.children) this.visit(child)

    this.openTagDepth--

    const closing = node.tag_closing?.value ?? ">"

    if (closing.includes("/") && BARE.test(this.lastRendered)) this.emit(" ")

    this.emit(closing)

    if (this.printsPreservingConditionalTag(node)) this.preserveDepth++
  }

  visitHTMLCloseTagNode(node: Nodes.HTMLCloseTagNode): void {
    if (this.printsPreservingConditionalTag(node)) this.preserveDepth--

    this.emit(node.tag_opening?.value ?? "</")
    this.emit(node.tag_name?.value ?? "")
    this.emit(node.tag_closing?.value ?? ">")
  }

  visitHTMLAttributeNode(node: Nodes.HTMLAttributeNode): void {
    if (this.lastRendered !== "" && !/\s/.test(this.lastRendered)) this.emit(" ")

    const previousName = this.attributeName
    const previousFromHelper = this.attributeFromHelper

    this.attributeName = node.name?.children
      ?.map(child => (isLiteralNode(child) ? child.content : ""))
      .join("")
      .toLowerCase() ?? null

    if (node.name) {
      this.attributeNameDepth++
      this.visit(node.name)
      this.attributeNameDepth--
    }

    this.attributeFromHelper = !!node.equals && node.equals.value.trim() !== "="

    if (node.equals) this.emit("=")
    if (node.equals && node.value) this.visit(node.value)

    this.attributeName = previousName
    this.attributeFromHelper = previousFromHelper
  }

  visitHTMLAttributeValueNode(node: Nodes.HTMLAttributeValueNode): void {
    this.attributeDepth++

    const previousQuote = this.attributeQuote

    this.attributeQuote = node.quoted ? (node.open_quote?.value ?? '"') : null

    if (this.attributeQuote) this.emit(this.attributeQuote)

    const previousPendingSpace = this.pendingSpace
    const previousHasRenderedContent = this.hasRenderedContent

    this.pendingSpace = false
    this.hasRenderedContent = false

    for (const child of node.children) this.visit(child)

    this.pendingSpace = previousPendingSpace
    this.hasRenderedContent = previousHasRenderedContent

    if (node.quoted) this.emit(node.close_quote?.value ?? '"')

    this.attributeQuote = previousQuote
    this.attributeDepth--
  }

  visitRubyLiteralNode(node: Nodes.RubyLiteralNode): void {
    if (this.attributeDepth === 0) {
      super.visitRubyLiteralNode(node)
      return
    }

    this.printRubyOutput(node.content)
  }

  visitRubyHTMLAttributesSplatNode(node: Nodes.RubyHTMLAttributesSplatNode): void {
    this.printRubyOutput(node.content)
  }

  visitHTMLCommentNode(node: Nodes.HTMLCommentNode): void {
    if (!isConditionalComment(node)) return

    this.flushNewline()
    this.flushSpace()
    super.visitHTMLCommentNode(node)
    this.hasRenderedContent = true
  }

  visitERBCommentNode(node: Nodes.ERBCommentNode): void {
    if (!isHerbDirective(node)) return

    this.printingComment = true
    this.printERBNode(node)
    this.printingComment = false
  }

  visitHTMLDoctypeNode(node: Nodes.HTMLDoctypeNode): void {
    this.flushNewline()
    this.pendingSpace = false
    this.preserveDepth++
    super.visitHTMLDoctypeNode(node)
    this.preserveDepth--
  }

  visitXMLDeclarationNode(node: Nodes.XMLDeclarationNode): void {
    this.flushNewline()
    this.pendingSpace = false
    this.preserveDepth++
    super.visitXMLDeclarationNode(node)
    this.preserveDepth--
  }

  protected printERBNode(node: Nodes.ERBNode): void {
    const content = erbTagContent(node)
    const output = isERBOutputNode(node)

    if (this.attributeDepth > 0) {
      if (this.attributeName === "class") this.flushSpace()
    } else if (this.attributeNameDepth > 0) {
      // no separator inside an attribute name
    } else if (this.openTagDepth > 0) {
      this.separate(output)
    } else if (output) {
      this.flushSpace()
    }

    this.emit(node.tag_opening?.value ?? "", false)
    this.emit(this.minifyTagContent(content), false)
    this.emit(node.tag_closing?.value ?? "", false)

    if (output) {
      this.hasRenderedContent = true
      this.lastRendered = UNKNOWN_OUTPUT
    }

    this.pendingNewline = endsInLineComment(content)
  }

  private printRubyOutput(content: string): void {
    this.printERBNode(ERBContentNode.build({
      tag_opening: Token.from("TOKEN_ERB_START", "<%="),
      content: Token.from("TOKEN_ERB_CONTENT", ` ${content} `),
      tag_closing: Token.from("TOKEN_ERB_END", "%>"),
      valid: true,
    }))
  }

  private minifyTagContent(content: string): string {
    if (this.printingComment) return content
    if (content.includes("\n")) return content

    const trimmed = content.trim()

    if (trimmed === content) return content
    if (trimmed.length === 0) return trimmed
    if (ERB_TAG_MODIFIERS.has(trimmed[0])) return content
    if (ERB_TAG_MODIFIERS.has(trimmed[trimmed.length - 1])) return content

    return trimmed
  }
}
