/**
 * Reads attribute text the way the HTML parser reads the attributes of a start tag.
 *
 * The text goes into a document of its own, made by `DOMParser`, as the attributes of a single
 * element. That document is inert, so nothing in the text runs or loads, and only that element's
 * attributes are read back. The browser decides everything else, so names are lowercased, a
 * repeated name keeps its first value, character references are decoded, and a `>` ends the tag.
 * On an SVG or MathML element the element is parsed in that namespace, so `viewbox` becomes
 * `viewBox` and `xlink:href` lands in the XLink namespace.
 */

export interface ParsedAttribute {
  name: string
  namespace: string | null
  value: string
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg"
const MATH_NAMESPACE = "http://www.w3.org/1998/Math/MathML"

const WRAPPERS: Record<string, [string, string, number]> = {
  [SVG_NAMESPACE]: ["<svg><g ", " ></g></svg>", 2],
  [MATH_NAMESPACE]: ["<math><mrow ", " ></mrow></math>", 2],
}

let parser: DOMParser | null = null

export function parseAttributeText(text: string, namespace: string | null = null): ParsedAttribute[] {
  const [before, after, depth] = (namespace && WRAPPERS[namespace]) || ["<div ", " ></div>", 1]

  parser ??= new DOMParser()

  const document = parser.parseFromString(`${before}${text}${after}`, "text/html")

  let element = document.body.firstElementChild

  for (let level = 1; level < depth; level += 1) {
    element = element?.firstElementChild ?? null
  }

  return [...(element?.attributes ?? [])].map((attribute) => ({ name: attribute.name, namespace: attribute.namespaceURI, value: attribute.value }))
}

export function decodeReferences(raw: string): string {
  return parseAttributeText(`value="${raw.replace(/"/g, "&quot;")}"`)[0]?.value ?? raw
}
