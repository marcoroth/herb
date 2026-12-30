import { Visitor, HTML_ELEMENT_ATTRIBUTES, getHTMLAttribute, getTagLocalName, isDeprecatedElement, isKnownHTMLElement, isLiteralNode } from "@herb-tools/core"

import { VirtualDocument } from "./virtual-document.js"

import type { HerbBackend, HTMLAttributeNode, HTMLElementNode, HTMLOpenTagNode, LiteralNode, Node } from "@herb-tools/core"
import type { TransformResult } from "./protocol.js"

const ELEMENTS_MODULE = "@herb-tools/ts-content-mapper/elements"

export const INTERNAL_ERROR_CODE = 1001

const FOREIGN_CONTENT_ELEMENTS = new Set(["svg", "math"])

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
 * use characters that no standard attribute without a prefix has.
 */
function isTypedAttribute(name: string): boolean {
  if (ARIA_ATTRIBUTE_NAME.test(name)) return true

  return PLAIN_ATTRIBUTE_NAME.test(name) && !EVENT_HANDLER_NAME.test(name)
}

function isStatic(nodes: Node[]): nodes is LiteralNode[] {
  return nodes.every(isLiteralNode)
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

    super.visitHTMLElementNode(node)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const tagName = node.tag_name?.value

    if (!tagName || !isTypedElement(tagName)) return

    const collector = new AttributeCollector()
    collector.visitAll(node.children)

    for (const attribute of collector.attributes) {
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

    if (PLAIN_ATTRIBUTE_NAME.test(name) && name === name.toLowerCase()) {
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
    const text = value.children.map(child => child.content).join("")
    const normalized = this.normalizeKeyword(tagName, name, text)

    if (normalized !== text || NEEDS_ESCAPING.test(text)) {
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

export function transform(herb: HerbBackend, source: string): TransformResult {
  const document = new VirtualDocument(source)

  document.write(`import type { HTMLElements } from "${ELEMENTS_MODULE}";\n`)

  try {
    new ElementTypeVisitor(document).visit(herb.parse(source).value)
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
