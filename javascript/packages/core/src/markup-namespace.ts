import { MATHML_HTML_INTEGRATION_POINT_ENCODINGS, MATHML_IN_TEXT_ELEMENTS, MATHML_TEXT_INTEGRATION_POINTS, SVG_HTML_INTEGRATION_POINTS } from "./svg-mathml.js"

export type MarkupNamespace = "html" | "svg" | "mathml"
export type MarkupContent = MarkupNamespace | "mathml_text"

export function elementNamespace(tagName: string | null, surrounding: MarkupContent): MarkupNamespace {
  const name = tagName?.toLowerCase() ?? ""

  if (surrounding === "svg" || name === "svg") return "svg"
  if (name === "math") return "mathml"
  if (surrounding === "mathml_text") return MATHML_IN_TEXT_ELEMENTS.has(name) ? "mathml" : "html"

  return surrounding
}

export function markupContent(tagName: string | null, namespace: MarkupNamespace, encoding?: string | null): MarkupContent {
  const name = tagName?.toLowerCase()

  if (!name || namespace === "html") return namespace
  if (namespace === "svg") return SVG_HTML_INTEGRATION_POINTS.has(name) ? "html" : "svg"
  if (MATHML_TEXT_INTEGRATION_POINTS.has(name)) return "mathml_text"

  const isHTMLEncoding = encoding ? MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(name)?.includes(encoding.toLowerCase()) : false

  return isHTMLEncoding ? "html" : "mathml"
}
