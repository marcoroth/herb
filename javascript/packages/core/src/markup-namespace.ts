import { MATHML_HTML_INTEGRATION_POINT_ENCODINGS, MATHML_TEXT_INTEGRATION_POINTS, SVG_HTML_INTEGRATION_POINTS } from "./svg-mathml.js"

export type MarkupNamespace = "html" | "svg" | "mathml"

export function elementNamespace(tagName: string | null, surrounding: MarkupNamespace): MarkupNamespace {
  const name = tagName?.toLowerCase()

  if (surrounding === "svg" || name === "svg") return "svg"
  if (name === "math") return "mathml"

  return surrounding
}

export function contentNamespace(tagName: string | null, namespace: MarkupNamespace, encoding?: string | null): MarkupNamespace {
  const name = tagName?.toLowerCase()

  if (!name || namespace === "html") return namespace
  if (namespace === "svg") return SVG_HTML_INTEGRATION_POINTS.has(name) ? "html" : "svg"
  if (MATHML_TEXT_INTEGRATION_POINTS.has(name)) return "html"

  const isHTMLEncoding = encoding ? MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(name)?.includes(encoding.toLowerCase()) : false

  return isHTMLEncoding ? "html" : "mathml"
}
