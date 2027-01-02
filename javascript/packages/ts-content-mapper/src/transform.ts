import { Visitor, HTML_ELEMENT_ATTRIBUTES, decodeAttributeValue, getHTMLAttribute, getTagLocalName, isDeprecatedElement, isERBOpenTagNode, isKnownHTMLElement, isLiteralNode } from "@herb-tools/core"

import { VirtualDocument } from "./virtual-document.js"

import type { ERBOpenTagNode, HerbBackend, HTMLAttributeNode, HTMLConditionalElementNode, HTMLElementNode, HTMLOpenTagNode, LiteralNode, Node } from "@herb-tools/core"
import type { TransformResult } from "./protocol.js"

const ELEMENTS_MODULE = "@herb-tools/ts-content-mapper/elements"

export const INTERNAL_ERROR_CODE = 1001

/**
 * Every option of these helpers is an attribute. Helpers like `link_to` also take options of their own.
 */
const TYPED_HELPERS = new Set([
  "ActionView::Helpers::TagHelper#tag",
  "ActionView::Helpers::TagHelper#content_tag",
])

/**
 * Rails turns a hash for these options into attributes with the option as their prefix.
 */
const HASH_OPTIONS = new Set(["aria", "data"])

const FOREIGN_CONTENT_ELEMENTS = new Set(["svg", "math"])

/**
 * Standard attributes with a hyphen in their name, like `http-equiv`.
 */
const HYPHENATED_ATTRIBUTES = new Set(
  [...HTML_ELEMENT_ATTRIBUTES.values()].flat().map(attribute => attribute.name).filter(name => name.includes("-")),
)

const PLAIN_ATTRIBUTE_NAME = /^[a-z]+$/i
const ARIA_ATTRIBUTE_NAME = /^aria-/i
const EVENT_HANDLER_NAME = /^on/i
const NEEDS_ESCAPING = /["\\\r\n\u2028\u2029]/

function isTypedElement(tagName: string): boolean {
  if (!isKnownHTMLElement(tagName)) return false

  return !isDeprecatedElement(tagName) || HTML_ELEMENT_ATTRIBUTES.has(tagName.toLowerCase())
}

/**
 * Frameworks like Alpine, Vue and htmx add their own attributes, and all of them
 * use characters that only a few standard attributes without a prefix have.
 */
function isTypedAttribute(name: string): boolean {
  if (ARIA_ATTRIBUTE_NAME.test(name) || HYPHENATED_ATTRIBUTES.has(name.toLowerCase())) return true

  return PLAIN_ATTRIBUTE_NAME.test(name) && !EVENT_HANDLER_NAME.test(name)
}

function isStatic(nodes: Node[]): nodes is LiteralNode[] {
  return nodes.every(isLiteralNode)
}

function isDynamicHashOption({ name, value }: HTMLAttributeNode): boolean {
  if (!name || !value || !isStatic(name.children)) return false

  return HASH_OPTIONS.has(name.children.map(child => child.content).join("")) && !isStatic(value.children)
}

class AttributeCollector extends Visitor {
  readonly attributes: HTMLAttributeNode[] = []

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.attributes.push(node)
  }
}

class ElementTypeVisitor extends Visitor {
  private readonly document: VirtualDocument

  constructor(document: VirtualDocument) {
    super()
    this.document = document
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (FOREIGN_CONTENT_ELEMENTS.has(getTagLocalName(node) ?? "")) return

    const { open_tag, element_source } = node

    if (open_tag && isERBOpenTagNode(open_tag) && TYPED_HELPERS.has(element_source)) {
      this.writeAttributes(open_tag)
    }

    super.visitHTMLElementNode(node)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    if (FOREIGN_CONTENT_ELEMENTS.has(getTagLocalName(node.open_tag) ?? "")) return

    this.visit(node.open_tag)
    this.visitAll(node.body)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.writeAttributes(node)
  }

  private writeAttributes(node: HTMLOpenTagNode | ERBOpenTagNode): void {
    const tagName = node.tag_name?.value

    if (!tagName || !isTypedElement(tagName)) return

    const collector = new AttributeCollector()
    collector.visitAll(node.children)

    for (const attribute of collector.attributes) {
      if (isERBOpenTagNode(node) && isDynamicHashOption(attribute)) continue

      this.writeAttribute(tagName.toLowerCase(), attribute)
    }
  }

  private writeAttribute(tagName: string, attribute: HTMLAttributeNode): void {
    const nameNode = attribute.name

    if (!nameNode || !isStatic(nameNode.children)) return

    const name = nameNode.children.map(child => child.content).join("")

    if (!isTypedAttribute(name)) return

    this.document.write("({ ")
    this.writeName(name, nameNode)
    this.document.write(": ")
    this.writeValue(tagName, name, attribute)
    this.document.write(` }) satisfies HTMLElements["${tagName}"];\n`)
  }

  private writeName(name: string, node: Node): void {
    const start = this.document.offsetAt(node.location.start)
    const end = this.document.offsetAt(node.location.end)

    if (PLAIN_ATTRIBUTE_NAME.test(name) && name === name.toLowerCase() && name === this.document.sourceBetween(start, end)) {
      this.document.copy(start, end)
    } else {
      this.document.replace(JSON.stringify(name.toLowerCase()), start, end)
    }
  }

  private writeValue(tagName: string, name: string, attribute: HTMLAttributeNode): void {
    const value = attribute.value

    if (!value) return this.document.write('""')
    if (!isStatic(value.children)) return this.document.write("null! as any")

    const [first] = value.children
    const last = value.children[value.children.length - 1]
    const start = this.document.offsetAt(first?.location.start ?? value.open_quote?.location.end ?? value.location.start)
    const end = last ? this.document.offsetAt(last.location.end) : start
    const text = decodeAttributeValue(value.children.map(child => child.content).join(""), attribute)
    const normalized = this.normalizeKeyword(tagName, name, text)

    if (normalized !== text || text !== this.document.sourceBetween(start, end) || NEEDS_ESCAPING.test(text)) {
      return this.document.replace(JSON.stringify(normalized), start, end)
    }

    this.document.write('"')
    this.document.copy(start, end)
    this.document.write('"')
  }

  /**
   * HTML matches keyword values without regard to case, so `method="POST"` is valid.
   */
  private normalizeKeyword(tagName: string, name: string, value: string): string {
    const values = getHTMLAttribute(tagName, name)?.values ?? []
    const lowercased = value.toLowerCase()

    if (values.includes(value) || !values.includes(lowercased)) return value

    return lowercased
  }
}

export interface TransformOptions {
  /** Module the element types are imported from */
  elementsModule?: string
}

export function transform(herb: HerbBackend, source: string, options: TransformOptions = {}): TransformResult {
  const { elementsModule = ELEMENTS_MODULE } = options
  const document = new VirtualDocument(source)

  document.write(`import type { HTMLElements } from ${JSON.stringify(elementsModule)};\n`)

  try {
    new ElementTypeVisitor(document).visit(herb.parse(source, { action_view_helpers: true }).value)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    return {
      text: "export {}\n",
      extension: ".ts",
      mappings: [],
      diagnostics: [{
        messageText: `Herb failed to read this template: ${message}`,
        start: 0,
        length: source.length,
        code: INTERNAL_ERROR_CODE,
      }],
    }
  }

  return { text: document.text, extension: ".ts", mappings: document.mappings }
}
