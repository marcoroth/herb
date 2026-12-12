import { Visitor, Location, ERBOpenTagNode, ERBEndNode, HTMLElementNode, HTMLVirtualCloseTagNode, createSyntheticToken, findPreferredHelperForTag, HELPER_REGISTRY } from "@herb-tools/core"
import { getStaticAttributeName, isLiteralNode, isHTMLOpenTagNode, isHTMLTextNode, isHTMLAttributeNode, isERBContentNode, isWhitespaceNode } from "@herb-tools/core"

import { ASTRewriter } from "../ast-rewriter.js"
import { asMutable } from "../mutable.js"

import type { RewriteContext } from "../context.js"
import type { Node, HTMLAttributeValueNode } from "@herb-tools/core"

/**
 * Escapes content for a Ruby double-quoted literal.
 *
 * `#` only starts an interpolation before `{`, `$` or `@`, so it is only
 * escaped there and `href="#"` stays readable.
 */
function escapeRubyString(content: string): string {
  return content
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/#(?=[{$@])/g, "\\#")
}

/**
 * Wraps content in a Ruby double-quoted literal, escaping it first.
 */
function rubyString(content: string): string {
  return `"${escapeRubyString(content)}"`
}

/**
 * Checks whether an expression holds top-level whitespace once strings and
 * bracketed groups are skipped.
 *
 * `dom_id post` does, `dom_id(post)` doesn't. The former would absorb every
 * argument that follows it once spliced into an argument list or hash.
 */
function hasTopLevelWhitespace(expression: string): boolean {
  let depth = 0
  let quote: string | null = null

  for (let index = 0; index < expression.length; index++) {
    const character = expression[index]

    if (quote) {
      if (character === "\\") index++
      else if (character === quote) quote = null

      continue
    }

    if (character === '"' || character === "'") {
      quote = character
    } else if (character === "(" || character === "[" || character === "{") {
      depth++
    } else if (character === ")" || character === "]" || character === "}") {
      depth--

      if (depth < 0) return true
    } else if (depth === 0 && /\s/.test(character)) {
      return true
    }
  }

  return depth !== 0 || quote !== null
}

/**
 * Wraps an expression in parentheses unless it is self-delimiting.
 */
function serializeExpression(expression: string): string {
  if (!expression) return '""'

  return hasTopLevelWhitespace(expression) ? `(${expression})` : expression
}

function serializeAttributeValue(value: HTMLAttributeValueNode): string {
  const hasERB = value.children.some(child => isERBContentNode(child))

  if (hasERB && value.children.length === 1 && isERBContentNode(value.children[0])) {
    return serializeExpression(value.children[0].content?.value?.trim() ?? "")
  }

  const parts: string[] = []

  for (const child of value.children) {
    if (isLiteralNode(child)) {
      parts.push(escapeRubyString(child.content))
    } else if (isERBContentNode(child)) {
      parts.push(`#{${child.content?.value?.trim() ?? ""}}`)
    }
  }

  return `"${parts.join("")}"`
}

function dashToUnderscore(string: string): string {
  return string.replace(/-/g, "_")
}

const TAG_OPEN = /<[a-zA-Z]/

/**
 * Returns the body content when it is a single literal, as raw text elements
 * (`script`, `style`) produce.
 */
function singleLiteralBodyContent(node: HTMLElementNode): string | null {
  if (!node.body || node.body.length !== 1) return null
  if (!isLiteralNode(node.body[0])) return null

  return node.body[0].content
}

/**
 * Checks whether the body has to be passed as a string argument instead of a block.
 *
 * A raw text body is inert inside `<script>`, but a helper block body is lexed as
 * markup, so `i<n` would read as a tag. Passing it as a Ruby string keeps it inert.
 */
function usesStringBodyForm(node: HTMLElementNode): boolean {
  const content = singleLiteralBodyContent(node)

  return content !== null && TAG_OPEN.test(content)
}

/**
 * Checks whether a tag has to go through `content_tag` rather than `tag.*`.
 *
 * Namespaced names like `d:response` don't survive `tag.${name}`, but
 * `content_tag "d:response"` takes the name as an argument.
 */
function needsContentTag(tag: string): boolean {
  return !RUBY_LABEL.test(dashToUnderscore(tag))
}

const RUBY_LABEL = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/**
 * Serializes a hash key, quoting names that aren't valid Ruby labels.
 *
 * Attribute names like `stroke-width`, `http-equiv` or `xml:lang` are not
 * valid labels, so they are emitted as `"stroke-width":` instead.
 */
function serializeKey(name: string): string {
  if (RUBY_LABEL.test(name)) return name

  return rubyString(name)
}

interface SerializedAttributes {
  attributes: string
  href: string | null
  id: string | null
  src: string | null
}

function serializeAttributes(children: Node[], options: { extractHref?: boolean, extractId?: boolean, extractSrc?: boolean } = {}): SerializedAttributes {
  const regular: string[] = []
  const prefixed: Map<string, string[]> = new Map()

  let href: string | null = null
  let id: string | null = null
  let src: string | null = null

  for (const child of children) {
    if (!isHTMLAttributeNode(child)) continue

    const name = getStaticAttributeName(child.name!)
    if (!name) continue

    const value = child.value ? serializeAttributeValue(child.value) : "true"

    if (options.extractHref && name === "href") {
      href = value
      continue
    }

    if (options.extractId && name === "id") {
      id = value
      continue
    }

    if (options.extractSrc && name === "src") {
      src = value
      continue
    }

    const dataMatch = name.match(/^(data|aria)-(.+)$/)

    if (dataMatch) {
      const [, prefix, rest] = dataMatch

      if (!prefixed.has(prefix)) {
        prefixed.set(prefix, [])
      }

      prefixed.get(prefix)!.push(`${serializeKey(dashToUnderscore(rest))}: ${value}`)
    } else {
      regular.push(`${serializeKey(name)}: ${value}`)
    }
  }

  const parts = [...regular]

  for (const [prefix, entries] of prefixed) {
    parts.push(`${prefix}: { ${entries.join(", ")} }`)
  }

  return { attributes: parts.join(", "), href, id, src }
}

function isTextOnlyBody(body: Node[]): boolean {
  if (body.length !== 1 || !isHTMLTextNode(body[0])) return false

  return !body[0].content.includes("\n")
}

class HTMLToActionViewTagHelperVisitor extends Visitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    const openTag = node.open_tag

    if (!isHTMLOpenTagNode(openTag)) {
      this.visitChildNodes(node)
      return
    }

    const tagName = openTag.tag_name

    if (!tagName) {
      this.visitChildNodes(node)
      return
    }

    if (node.body) {
      for (const child of node.body) {
        this.visit(child)
      }
    }

    const preferredHelper = findPreferredHelperForTag(tagName.value)
    const attributes = openTag.children.filter(child => !isWhitespaceNode(child))
    const implicitAttrName = preferredHelper?.implicitAttribute?.name
    const hasSrcAttribute = attributes.some(child => isHTMLAttributeNode(child) && getStaticAttributeName(child.name!) === "src")
    const { attributes: attributesString, href, id, src } = serializeAttributes(attributes, {
      extractHref: implicitAttrName === "href",
      extractId: implicitAttrName === "id",
      extractSrc: implicitAttrName === "src" || tagName.value === "script",
    })
    const hasBody = node.body && node.body.length > 0 && !node.is_void
    const isInlineContent = hasBody && isTextOnlyBody(node.body)

    let content: string
    let elementSource: string

    if (preferredHelper?.name === "link_to") {
      content = this.buildLinkToContent(node, attributesString, href, isInlineContent)
      elementSource = preferredHelper.source
    } else if (preferredHelper?.name === "turbo_frame_tag") {
      content = this.buildTurboFrameTagContent(node, attributesString, id, isInlineContent)
      elementSource = preferredHelper.source
    } else if (preferredHelper?.name === "image_tag") {
      content = this.buildImageTagContent(attributesString, src)
      elementSource = preferredHelper.source
    } else if (tagName.value === "script" && hasSrcAttribute) {
      content = this.buildJavascriptIncludeTagContent(attributesString, src)
      elementSource = HELPER_REGISTRY["javascript_include_tag"].source
    } else if (tagName.value === "script") {
      content = this.buildJavascriptTagContent(node, attributesString, isInlineContent)
      elementSource = HELPER_REGISTRY["javascript_tag"].source
    } else if (needsContentTag(tagName.value)) {
      content = this.buildContentTagContent(tagName.value, node, attributesString, isInlineContent)
      elementSource = HELPER_REGISTRY["content_tag"].source
    } else {
      content = this.buildTagContent(tagName.value, node, attributesString, isInlineContent)
      elementSource = HELPER_REGISTRY["tag"].source
    }

    const erbOpenTag = new ERBOpenTagNode({
      type: "AST_ERB_OPEN_TAG_NODE",
      location: openTag.location,
      errors: [],
      tag_opening: createSyntheticToken("<%="),
      content: createSyntheticToken(content),
      tag_closing: createSyntheticToken("%>"),
      tag_name: createSyntheticToken(tagName.value),
      children: [],
    })

    asMutable(node).open_tag = erbOpenTag
    asMutable(node).element_source = elementSource

    const isScript = tagName.value === "script"
    const isInlineLiteralContent = isScript && hasBody && node.body.length === 1 && isLiteralNode(node.body[0]) && !node.body[0].content.includes("\n")
    const isVoidHelper = preferredHelper?.isVoid ?? node.is_void
    const isInlineForm = isInlineContent || isInlineLiteralContent || usesStringBodyForm(node) || isVoidHelper || (preferredHelper?.name === "turbo_frame_tag" && !hasBody) || (isScript && hasSrcAttribute)

    if (node.is_void) {
      asMutable(node).close_tag = null
    } else if (isInlineForm) {
      asMutable(node).body = []

      const virtualClose = new HTMLVirtualCloseTagNode({
        type: "AST_HTML_VIRTUAL_CLOSE_TAG_NODE",
        location: Location.zero,
        errors: [],
        tag_name: createSyntheticToken(tagName.value),
      })

      asMutable(node).close_tag = virtualClose
    } else if (node.close_tag) {
      const erbEnd = new ERBEndNode({
        type: "AST_ERB_END_NODE",
        location: node.close_tag.location,
        errors: [],
        tag_opening: createSyntheticToken("<%"),
        content: createSyntheticToken(" end "),
        tag_closing: createSyntheticToken("%>"),
      })

      asMutable(node).close_tag = erbEnd
    }
  }

  private buildTagContent(tag: string, node: HTMLElementNode, attributes: string, isInlineContent: boolean): string {
    const methodName = dashToUnderscore(tag)

    if (usesStringBodyForm(node)) {
      const args = [rubyString(singleLiteralBodyContent(node)!)]

      if (attributes) args.push(attributes)

      return ` tag.${methodName} ${args.join(", ")} `
    }

    if (node.is_void) {
      return attributes
        ? ` tag.${methodName} ${attributes} `
        : ` tag.${methodName} `
    }

    if (isInlineContent && isHTMLTextNode(node.body[0])) {
      const textContent = node.body[0].content

      return attributes
        ? ` tag.${methodName} ${rubyString(textContent)}, ${attributes} `
        : ` tag.${methodName} ${rubyString(textContent)} `
    }

    return attributes
      ? ` tag.${methodName} ${attributes} do `
      : ` tag.${methodName} do `
  }

  private buildContentTagContent(tag: string, node: HTMLElementNode, attributes: string, isInlineContent: boolean): string {
    const name = rubyString(tag)

    if (node.is_void) {
      return attributes
        ? ` content_tag ${name}, nil, ${attributes} `
        : ` content_tag ${name} `
    }

    if (isInlineContent && isHTMLTextNode(node.body[0])) {
      const textContent = rubyString(node.body[0].content)

      return attributes
        ? ` content_tag ${name}, ${textContent}, ${attributes} `
        : ` content_tag ${name}, ${textContent} `
    }

    return attributes
      ? ` content_tag ${name}, ${attributes} do `
      : ` content_tag ${name} do `
  }

  private buildTurboFrameTagContent(node: HTMLElementNode, attributes: string, id: string | null, isInlineContent: boolean): string {
    const args: string[] = []

    if (id) {
      args.push(id)
    }

    if (isInlineContent && isHTMLTextNode(node.body[0])) {
      args.push(rubyString(node.body[0].content))
    }

    if (attributes) {
      args.push(attributes)
    }

    const argString = args.join(", ")

    if (isInlineContent || !node.body || node.body.length === 0) {
      return argString ? ` turbo_frame_tag ${argString} ` : ` turbo_frame_tag `
    }

    return argString ? ` turbo_frame_tag ${argString} do ` : ` turbo_frame_tag do `
  }

  private buildJavascriptTagContent(node: HTMLElementNode, attributes: string, isInlineContent: boolean): string {
    if (usesStringBodyForm(node)) {
      const args = [rubyString(singleLiteralBodyContent(node)!)]

      if (attributes) args.push(attributes)

      return ` javascript_tag ${args.join(", ")} `
    }

    const bodyNode = node.body?.[0]
    const isInlineLiteral = node.body.length === 1 && bodyNode && isLiteralNode(bodyNode) && !bodyNode.content.includes("\n")
    const isInlineText = isInlineContent && isHTMLTextNode(bodyNode)

    if (isInlineText || isInlineLiteral) {
      const textContent = isHTMLTextNode(bodyNode) ? bodyNode.content : bodyNode.content
      const args = [rubyString(textContent)]

      if (attributes) args.push(attributes)

      return ` javascript_tag ${args.join(", ")} `
    }

    return attributes
      ? ` javascript_tag ${attributes} do `
      : ` javascript_tag do `
  }

  private buildJavascriptIncludeTagContent(attributes: string, source: string | null): string {
    const args: string[] = []

    if (source) args.push(source)
    if (attributes) args.push(attributes)

    const argString = args.join(", ")

    return argString ? ` javascript_include_tag ${argString} ` : ` javascript_include_tag `
  }

  private buildImageTagContent(attributes: string, source: string | null): string {
    const args: string[] = []

    if (source) args.push(source)
    if (attributes) args.push(attributes)

    const argString = args.join(", ")

    return argString ? ` image_tag ${argString} ` : ` image_tag `
  }

  private buildLinkToContent(node: HTMLElementNode, attribute: string, href: string | null, isInlineContent: boolean): string {
    const args: string[] = []

    if (isInlineContent && isHTMLTextNode(node.body[0])) {
      args.push(rubyString(node.body[0].content))
    }

    if (href) {
      args.push(href)
    }

    if (attribute) {
      args.push(attribute)
    }

    const argString = args.join(", ")

    if (isInlineContent) {
      return argString ? ` link_to ${argString} ` : ` link_to `
    }

    return argString ? ` link_to ${argString} do ` : ` link_to do `
  }
}

export class HTMLToActionViewTagHelperRewriter extends ASTRewriter {
  get name(): string {
    return "html-to-action-view-tag-helper"
  }

  get description(): string {
    return "Converts raw HTML elements to ActionView tag helpers (tag.*, turbo_frame_tag, javascript_tag, javascript_include_tag, image_tag)"
  }

  rewrite<T extends Node>(node: T, _context: RewriteContext): T {
    const visitor = new HTMLToActionViewTagHelperVisitor()

    visitor.visit(node)

    return node
  }
}
