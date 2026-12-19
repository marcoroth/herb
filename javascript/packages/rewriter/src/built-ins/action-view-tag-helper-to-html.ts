import { Visitor, HTMLOpenTagNode, HTMLCloseTagNode, HTMLElementNode, HTMLAttributeValueNode, WhitespaceNode, ERBContentNode } from "@herb-tools/core"
import { isHTMLAttributeNode, isERBOpenTagNode, isRubyLiteralNode, isRubyHTMLAttributesSplatNode, isRubyHelperOptionNode, isRubyHelperOptionsNode, isWhitespaceNode, Token } from "@herb-tools/core"

import { ASTRewriter } from "../ast-rewriter.js"
import { asMutable } from "../mutable.js"

import type { RewriteContext } from "../context.js"
import type { Node } from "@herb-tools/core"

function createWhitespaceNode(): WhitespaceNode {
  return WhitespaceNode.build({ value: Token.from("TOKEN_WHITESPACE", " ") })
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
        if (child.equals && child.equals.value !== "=") {
          asMutable(child).equals = Token.from("TOKEN_EQUALS", "=")
        }

        if (child.value) {
          this.transformAttributeValue(child.value)
        }

        const previous = index > 0 ? node.children[index - 1] : null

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

    const wrapper = openTag.children.find(child => isRubyHelperOptionsNode(child))

    if (wrapper && wrapper.options.filter(isRubyHelperOptionNode).some(option => option.role === "implicit")) {
      this.visitChildNodes(node)
      return
    }

    const htmlChildren: Node[] = []

    if (wrapper) {
      const options = wrapper.content.startsWith("{") ? wrapper.content : `{${wrapper.content}}`

      htmlChildren.push(createWhitespaceNode())

      htmlChildren.push(ERBContentNode.build({
        tag_opening: Token.from("TOKEN_ERB_START", "<%="),
        content: Token.from("TOKEN_ERB_CONTENT", ` tag.attributes(${options}) `),
        tag_closing: Token.from("TOKEN_ERB_END", "%>"),
        valid: true,
      }))
    }

    for (const child of openTag.children) {
      if (isRubyHelperOptionsNode(child)) {
        continue
      }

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

      htmlChildren.push(createWhitespaceNode())

      if (isHTMLAttributeNode(child)) {
        if (child.equals && child.equals.value !== "=") {
          asMutable(child).equals = Token.from("TOKEN_EQUALS", "=")
        }

        if (child.value) {
          this.transformAttributeValue(child.value)
        }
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

        if (!this.shallow) {
          this.visit(child)
        }

        return child
      })
    }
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
