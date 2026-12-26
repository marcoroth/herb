import { Visitor, ERBOpenTagNode, HTMLOpenTagNode, HTMLCloseTagNode, HTMLElementNode, HTMLAttributeNode, HTMLAttributeValueNode, HTMLTextNode, LiteralNode, WhitespaceNode, ERBContentNode } from "@herb-tools/core"
import { isHTMLAttributeNode, isHTMLTextNode, isHTMLVirtualCloseTagNode, isERBOpenTagNode, isLiteralNode, isRubyLiteralNode, isRubyHTMLAttributesSplatNode, isWhitespaceNode, HELPER_REGISTRY, RAW_TEXT_ELEMENTS, Token } from "@herb-tools/core"

import { ASTRewriter } from "../ast-rewriter.js"
import { asMutable } from "../mutable.js"

import type { RewriteContext } from "../context.js"
import type { Node } from "@herb-tools/core"

function createWhitespaceNode(): WhitespaceNode {
  return WhitespaceNode.build({ value: Token.from("TOKEN_WHITESPACE", " ") })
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

function escapeText(content: string, tagName: string): string {
  const escaped = content.replace(/&/g, "&amp;").replace(/</g, "&lt;")

  if (!RAW_TEXT_ELEMENTS.has(tagName.toLowerCase())) return escaped

  return escaped.replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

function helperContent(node: HTMLElementNode): Node[] {
  return isHTMLVirtualCloseTagNode(node.close_tag) ? node.body : []
}

function hasEscapableText(node: HTMLElementNode, tagName: string): boolean {
  return helperContent(node).some(child => isHTMLTextNode(child) && escapeText(child.content, tagName) !== child.content)
}

function hasEscapableAttribute(openTag: ERBOpenTagNode): boolean {
  return openTag.children.some(child =>
    isHTMLAttributeNode(child) && child.value?.children.some(valueChild =>
      isLiteralNode(valueChild) && escapeAttributeValue(valueChild.content, true) !== escapeAttributeValue(valueChild.content, false)
    )
  )
}

function hasRubyValue(node: HTMLElementNode, openTag: ERBOpenTagNode): boolean {
  if (helperContent(node).some(child => isRubyLiteralNode(child))) return true

  return openTag.children.some(child =>
    isHTMLAttributeNode(child) && !isNilAttribute(child) && child.value?.children.some(valueChild => isRubyLiteralNode(valueChild))
  )
}

function hasERBOpening(node: HTMLElementNode, openTag: ERBOpenTagNode): boolean {
  if (helperContent(node).some(child => isHTMLTextNode(child) && child.content.includes("<%"))) return true

  return openTag.children.some(child =>
    isHTMLAttributeNode(child) && child.value?.children.some(valueChild => isLiteralNode(valueChild) && valueChild.content.includes("<%"))
  )
}

function hasRuntimeLinkOptions(node: HTMLElementNode, openTag: ERBOpenTagNode): boolean {
  if (node.element_source !== HELPER_REGISTRY["link_to"].source) return false

  return openTag.children.some(child => isRubyHTMLAttributesSplatNode(child) && !child.prefix)
}

function requiresHelper(node: HTMLElementNode, openTag: ERBOpenTagNode, tagName: string): boolean {
  if (hasRuntimeLinkOptions(node, openTag)) return true

  const hasSplat = openTag.children.some(child => isRubyHTMLAttributesSplatNode(child))

  if (openTag.escape_disabled) return hasSplat || hasRubyValue(node, openTag) || hasERBOpening(node, openTag)
  if (!openTag.escape_dynamic) return false
  if (hasSplat && node.element_source === HELPER_REGISTRY["content_tag"].source) return true
  if (hasEscapableAttribute(openTag) || hasEscapableText(node, tagName)) return true

  return !hasSplat && hasRubyValue(node, openTag)
}

class ActionViewTagHelperToHTMLVisitor extends Visitor {
  private shallow: boolean
  private includeBody: boolean

  constructor(options: { shallow?: boolean; includeBody?: boolean } = {}) {
    super()
    this.shallow = options.shallow ?? false
    this.includeBody = options.includeBody ?? true
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const newChildren: Node[] = []

    for (let index = 0; index < node.children.length; index++) {
      const child = node.children[index]

      if (isHTMLAttributeNode(child)) {
        if (isNilAttribute(child)) {
          if (isWhitespaceNode(newChildren.at(-1))) {
            newChildren.pop()
          }

          continue
        }

        if (isHelperAttribute(child)) {
          this.escapeAttribute(child, true)
        }

        if (child.equals && child.equals.value !== "=") {
          asMutable(child).equals = Token.from("TOKEN_EQUALS", "=")
        }

        if (child.value) {
          this.transformAttributeValue(child.value)
        }

        const previous = newChildren.at(-1)

        if (!previous || !isWhitespaceNode(previous)) {
          newChildren.push(createWhitespaceNode())
        }
      }

      newChildren.push(child)
    }

    asMutable(node).children = newChildren

    this.visitChildNodes(node)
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

    if (requiresHelper(node, openTag, tagName.value)) {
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

        htmlChildren.push(ERBContentNode.build({
          tag_opening: Token.from("TOKEN_ERB_START", "<%="),
          content: Token.from("TOKEN_ERB_CONTENT", ` ${child.content} `),
          tag_closing: Token.from("TOKEN_ERB_END", "%>"),
          valid: true,
        }))

        continue
      }

      if (isHTMLAttributeNode(child) && isNilAttribute(child)) continue

      htmlChildren.push(createWhitespaceNode())

      if (isHTMLAttributeNode(child)) {
        this.escapeAttribute(child, escape)

        if (child.equals && child.equals.value !== "=") {
          asMutable(child).equals = Token.from("TOKEN_EQUALS", "=")
        }

        if (child.value) {
          this.transformAttributeValue(child.value)
        }
      }

      htmlChildren.push(child)
    }

    const escapesText = escape && isHTMLVirtualCloseTagNode(node.close_tag)

    const htmlOpenTag = HTMLOpenTagNode.build({
      location: openTag.location,
      tag_opening: Token.from("TOKEN_HTML_TAG_START", "<"),
      tag_name: Token.from("TOKEN_IDENTIFIER", tagName.value),
      tag_closing: node.is_void ? Token.from("TOKEN_HTML_TAG_SELF_CLOSE", " />") : Token.from("TOKEN_HTML_TAG_END", ">"),
      children: htmlChildren,
      is_void: node.is_void,
    })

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
          return ERBContentNode.build({
            location: child.location,
            tag_opening: Token.from("TOKEN_ERB_START", "<%="),
            content: Token.from("TOKEN_ERB_CONTENT", ` ${child.content} `),
            tag_closing: Token.from("TOKEN_ERB_END", "%>"),
            valid: true,
          })
        }

        if (escapesText && isHTMLTextNode(child)) {
          return HTMLTextNode.build({ location: child.location, content: escapeText(child.content, tagName.value) })
        }

        if (!this.shallow) {
          this.visit(child)
        }

        return child
      })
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
          return ERBContentNode.build({
            location: child.location,
            tag_opening: Token.from("TOKEN_ERB_START", "<%="),
            content: Token.from("TOKEN_ERB_CONTENT", ` ${child.content} `),
            tag_closing: Token.from("TOKEN_ERB_END", "%>"),
            valid: true,
          })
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
