import { Visitor, ERBOpenTagNode, HTMLOpenTagNode, HTMLCloseTagNode, HTMLElementNode, HTMLAttributeNode, HTMLAttributeValueNode, LiteralNode, WhitespaceNode, ERBContentNode } from "@herb-tools/core"
import { isHTMLAttributeNode, isERBOpenTagNode, isPositionEqual, isLiteralNode, isRubyLiteralNode, isRubyHTMLAttributesSplatNode, isWhitespaceNode, Token } from "@herb-tools/core"

import { ASTRewriter } from "../ast-rewriter.js"
import { asMutable } from "../mutable.js"

import type { RewriteContext } from "../context.js"
import type { ERBNode, Node, RubyHTMLAttributesSplatNode, RubyLiteralNode } from "@herb-tools/core"

function createWhitespaceNode(): WhitespaceNode {
  return WhitespaceNode.build({ value: Token.from("TOKEN_WHITESPACE", " ") })
}

function createERBOutputNode(node: RubyLiteralNode | RubyHTMLAttributesSplatNode): ERBContentNode {
  return ERBContentNode.build({
    location: node.location,
    tag_opening: Token.from("TOKEN_ERB_START", "<%="),
    content: Token.from("TOKEN_ERB_CONTENT", ` ${node.content} `),
    tag_closing: Token.from("TOKEN_ERB_END", "%>"),
    valid: true,
  })
}

const NESTED_ATTRIBUTE_VALUE_PREFIX = "::Herb::Engine.nested_attribute_value("

function isHelperAttribute(node: HTMLAttributeNode): boolean {
  if (!node.equals || !node.value) return false
  if (node.equals.value.trim() !== "=") return true

  return node.value.children.some(child => isRubyLiteralNode(child))
}

function isNilAttribute(node: HTMLAttributeNode): boolean {
  if (!node.value || node.value.open_quote || node.value.children.length !== 1) return false

  const [child] = node.value.children
  if (!isRubyLiteralNode(child)) return false

  const content = child.content.trim()

  return content === "nil" || content === `${NESTED_ATTRIBUTE_VALUE_PREFIX}nil)`
}

function escapeAttributeValue(content: string, escape: boolean): string {
  const escaped = escape ? content.replace(/&/g, "&amp;").replace(/</g, "&lt;") : content

  return escaped.replace(/"/g, "&quot;")
}

function dependsOnEscapeOption(openTag: ERBOpenTagNode): boolean {
  if (!openTag.escape_dynamic) return false

  return openTag.children.some(child =>
    isHTMLAttributeNode(child) && child.value?.children.some(valueChild =>
      isLiteralNode(valueChild) && escapeAttributeValue(valueChild.content, true) !== escapeAttributeValue(valueChild.content, false)
    )
  )
}

class ActionViewTagHelperToHTMLVisitor extends Visitor {
  private shallow: boolean
  private includeBody: boolean
  private insideOpenTag = false

  constructor(options: { shallow?: boolean; includeBody?: boolean } = {}) {
    super()
    this.shallow = options.shallow ?? false
    this.includeBody = options.includeBody ?? true
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    asMutable(node).children = this.transformOpenTagChildren(node.children)

    this.visitWithin(true, node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.visitWithin(false, node)
  }

  visitERBNode(node: ERBNode): void {
    if (!this.insideOpenTag) return

    if ("statements" in node) {
      asMutable(node).statements = this.transformNestedChildren(node.statements)
    }

    if ("body" in node) {
      asMutable(node).body = this.transformNestedChildren(node.body)
    }
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (!node.element_source) {
      this.visitChildNodes(node)
      return
    }

    const openTag = node.open_tag

    if (!isERBOpenTagNode(openTag)) {
      this.visitChildNodes(node)
      return
    }

    const tagName = openTag.tag_name

    if (!tagName) {
      this.visitChildNodes(node)
      return
    }

    if (dependsOnEscapeOption(openTag)) {
      if (!this.shallow) {
        this.visitChildNodes(node)
      }

      return
    }

    const htmlChildren: Node[] = []
    const escape = !openTag.escape_disabled

    for (const child of openTag.children) {
      if (isRubyHTMLAttributesSplatNode(child)) {
        htmlChildren.push(createWhitespaceNode())

        htmlChildren.push(createERBOutputNode(child))

        continue
      }

      if (isHTMLAttributeNode(child) && isNilAttribute(child)) continue

      htmlChildren.push(createWhitespaceNode())

      if (isHTMLAttributeNode(child)) {
        this.escapeAttribute(child, escape)
        this.normalizeAttribute(child)
      }

      htmlChildren.push(child)
    }

    const htmlOpenTag = HTMLOpenTagNode.build({
      location: openTag.location,
      tag_opening: Token.from("TOKEN_HTML_TAG_START", "<"),
      tag_name: Token.from("TOKEN_IDENTIFIER", tagName.value),
      tag_closing: node.is_void ? Token.from("TOKEN_HTML_TAG_SELF_CLOSE", " />") : Token.from("TOKEN_HTML_TAG_END", ">"),
      children: htmlChildren,
      is_void: node.is_void,
    })

    this.visitWithin(true, htmlOpenTag)

    asMutable(node).open_tag = htmlOpenTag

    if (node.is_void) {
      asMutable(node).close_tag = null
    } else if (node.close_tag) {
      const htmlCloseTag = HTMLCloseTagNode.build({
        location: node.close_tag.location,
        tag_opening: Token.from("TOKEN_HTML_TAG_START_CLOSE", "</"),
        tag_name: Token.from("TOKEN_IDENTIFIER", tagName.value),
        tag_closing: Token.from("TOKEN_HTML_TAG_END", ">"),
      })

      asMutable(node).close_tag = htmlCloseTag
    }

    asMutable(node).element_source = "HTML"

    if (!this.includeBody) {
      asMutable(node).body = []
    } else if (node.body) {
      asMutable(node).body = node.body.map(child => {
        if (isRubyLiteralNode(child)) {
          return createERBOutputNode(child)
        }

        if (!this.shallow) {
          this.visit(child)
        }

        return child
      })
    }
  }

  private visitWithin(insideOpenTag: boolean, node: Node): void {
    const previous = this.insideOpenTag

    this.insideOpenTag = insideOpenTag
    this.visitChildNodes(node)
    this.insideOpenTag = previous
  }

  private transformOpenTagChildren(children: Node[]): Node[] {
    const newChildren: Node[] = []

    for (const child of children) {
      if (isHTMLAttributeNode(child)) {
        if (isNilAttribute(child)) {
          if (isWhitespaceNode(newChildren.at(-1))) {
            newChildren.pop()
          }

          continue
        }

        this.transformAttribute(child)

        if (!isWhitespaceNode(newChildren.at(-1))) {
          newChildren.push(createWhitespaceNode())
        }
      }

      newChildren.push(isRubyHTMLAttributesSplatNode(child) ? createERBOutputNode(child) : child)
    }

    return newChildren
  }

  private transformNestedChildren(children: Node[]): Node[] {
    const newChildren: Node[] = []
    let omitted = false

    for (const child of children) {
      if (isHTMLAttributeNode(child) && isNilAttribute(child)) {
        omitted = true
        continue
      }

      const previous = newChildren.at(-1)

      if (isWhitespaceNode(child)) {
        if (omitted && isWhitespaceNode(previous)) {
          newChildren.pop()
        }
      } else if (previous && !isWhitespaceNode(previous) && !isPositionEqual(previous.location.end, child.location.start)) {
        newChildren.push(createWhitespaceNode())
      }

      if (isHTMLAttributeNode(child)) {
        this.transformAttribute(child)
      }

      newChildren.push(isRubyHTMLAttributesSplatNode(child) ? createERBOutputNode(child) : child)
      omitted = false
    }

    return newChildren
  }

  private transformAttribute(node: HTMLAttributeNode): void {
    if (isHelperAttribute(node)) {
      this.escapeAttribute(node, true)
    }

    this.normalizeAttribute(node)
  }

  private normalizeAttribute(node: HTMLAttributeNode): void {
    if (node.equals && node.equals.value !== "=") {
      asMutable(node).equals = Token.from("TOKEN_EQUALS", "=")
    }

    if (node.value) {
      this.transformAttributeValue(node.value)
    }
  }

  private escapeAttribute(node: HTMLAttributeNode, escape: boolean): void {
    if (!node.value) return

    asMutable(node.value).children = node.value.children.map(child => {
      if (!isLiteralNode(child)) return child

      return LiteralNode.build({ location: child.location, content: escapeAttributeValue(child.content, escape) })
    })
  }

  private transformAttributeValue(value: HTMLAttributeValueNode): void {
    const mutableValue = asMutable(value)
    const hasRubyLiteral = value.children.some(child => isRubyLiteralNode(child))

    if (hasRubyLiteral) {
      const newChildren: Node[] = value.children.map(child => {
        if (isRubyLiteralNode(child)) {
          return createERBOutputNode(child)
        }

        return child
      })

      mutableValue.children = newChildren
    }

    if (!value.quoted) {
      mutableValue.quoted = true
      mutableValue.open_quote = Token.from("TOKEN_QUOTE", '"')
      mutableValue.close_quote = Token.from("TOKEN_QUOTE", '"')
    }
  }
}

export class ActionViewTagHelperToHTMLRewriter extends ASTRewriter {
  get name(): string {
    return "action-view-tag-helper-to-html"
  }

  get description(): string {
    return "Converts ActionView tag helpers to raw HTML elements"
  }

  rewrite<T extends Node>(node: T, context: RewriteContext): T {
    const visitor = new ActionViewTagHelperToHTMLVisitor({ shallow: context.shallow, includeBody: context.includeBody })

    visitor.visit(node)

    return node
  }
}
