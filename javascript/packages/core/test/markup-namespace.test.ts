import { describe, expect, test } from "vitest"

import { contentNamespace, elementNamespace } from "../src/markup-namespace.js"

import type { MarkupNamespace } from "../src/markup-namespace.js"

describe("elementNamespace", () => {
  test.each<[string | null, MarkupNamespace, MarkupNamespace]>([
    ["div", "html", "html"],
    ["svg", "html", "svg"],
    ["SVG", "html", "svg"],
    ["math", "html", "mathml"],
    ["circle", "svg", "svg"],
    ["math", "svg", "svg"],
    ["mi", "mathml", "mathml"],
    ["svg", "mathml", "svg"],
    [null, "html", "html"],
    [null, "svg", "svg"],
  ])("puts %s inside %s content into the %s namespace", (tagName, surrounding, namespace) => {
    expect(elementNamespace(tagName, surrounding)).toBe(namespace)
  })
})

describe("contentNamespace", () => {
  test.each<[string | null, MarkupNamespace, string | null, MarkupNamespace]>([
    ["div", "html", null, "html"],
    ["svg", "svg", null, "svg"],
    ["foreignObject", "svg", null, "html"],
    ["foreignobject", "svg", null, "html"],
    ["title", "svg", null, "html"],
    ["math", "mathml", null, "mathml"],
    ["mtext", "mathml", null, "html"],
    ["annotation-xml", "mathml", null, "mathml"],
    ["annotation-xml", "mathml", "text/html", "html"],
    ["annotation-xml", "mathml", "Application/XHTML+XML", "html"],
    ["annotation-xml", "mathml", "application/mathml-presentation+xml", "mathml"],
    ["mrow", "mathml", "text/html", "mathml"],
    [null, "svg", null, "svg"],
  ])("treats the content of %s in the %s namespace with encoding %s as %s", (tagName, namespace, encoding, content) => {
    expect(contentNamespace(tagName, namespace, encoding)).toBe(content)
  })
})
