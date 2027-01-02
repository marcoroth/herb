import { describe, expect, test } from "vitest"

import { elementNamespace, markupContent } from "../src/markup-namespace.js"

import type { MarkupContent, MarkupNamespace } from "../src/markup-namespace.js"

describe("elementNamespace", () => {
  test.each<[string | null, MarkupContent, MarkupNamespace]>([
    ["div", "html", "html"],
    ["svg", "html", "svg"],
    ["SVG", "html", "svg"],
    ["math", "html", "mathml"],
    ["circle", "svg", "svg"],
    ["math", "svg", "svg"],
    ["mi", "mathml", "mathml"],
    ["svg", "mathml", "svg"],
    ["div", "mathml_text", "html"],
    ["mglyph", "mathml_text", "mathml"],
    ["malignmark", "mathml_text", "mathml"],
    ["svg", "mathml_text", "svg"],
    ["math", "mathml_text", "mathml"],
    ["mglyph", "html", "html"],
    [null, "mathml_text", "html"],
    [null, "html", "html"],
    [null, "svg", "svg"],
  ])("puts %s inside %s content into the %s namespace", (tagName, surrounding, namespace) => {
    expect(elementNamespace(tagName, surrounding)).toBe(namespace)
  })
})

describe("markupContent", () => {
  test.each<[string | null, MarkupNamespace, string | null, MarkupContent]>([
    ["div", "html", null, "html"],
    ["svg", "svg", null, "svg"],
    ["foreignObject", "svg", null, "html"],
    ["foreignobject", "svg", null, "html"],
    ["title", "svg", null, "html"],
    ["math", "mathml", null, "mathml"],
    ["mtext", "mathml", null, "mathml_text"],
    ["mi", "mathml", null, "mathml_text"],
    ["mglyph", "mathml", null, "mathml"],
    ["mi", "html", null, "html"],
    ["annotation-xml", "mathml", null, "mathml"],
    ["annotation-xml", "mathml", "text/html", "html"],
    ["annotation-xml", "mathml", "Application/XHTML+XML", "html"],
    ["annotation-xml", "mathml", "application/mathml-presentation+xml", "mathml"],
    ["mrow", "mathml", "text/html", "mathml"],
    [null, "svg", null, "svg"],
  ])("treats the content of %s in the %s namespace with encoding %s as %s", (tagName, namespace, encoding, content) => {
    expect(markupContent(tagName, namespace, encoding)).toBe(content)
  })
})
