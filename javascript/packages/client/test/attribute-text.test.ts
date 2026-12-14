import { describe, expect, test } from "vitest"

import { decodeReferences, parseAttributeText } from "../src/markup/attribute-text"

const SVG_NAMESPACE = "http://www.w3.org/2000/svg"
const MATH_NAMESPACE = "http://www.w3.org/1998/Math/MathML"
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink"
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace"
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/"

function read(text: string, namespace: string | null = null): [string, string | null, string][] {
  return parseAttributeText(text, namespace).map((attribute) => [attribute.name, attribute.namespace, attribute.value])
}

describe("reading attribute text", () => {
  test("lowercases names and keeps the first of a repeated name", () => {
    expect(read(`DATA-A=1 data-B='two' id="first" ID="second" hidden`)).toEqual([
      ["data-a", null, "1"],
      ["data-b", null, "two"],
      ["id", null, "first"],
      ["hidden", null, ""],
    ])
  })

  test("decodes character references and keeps quotes of the other kind", () => {
    expect(read(`title="a &amp; b &lt;&#65;&#x42;&copy;" alt='"x"'`)).toEqual([
      ["title", null, "a & b <AB©"],
      ["alt", null, `"x"`],
    ])
  })

  test("stops at the end of the tag and reads nothing after it", () => {
    expect(read(`a=1></div><img src=x onerror="alert(1)"`)).toEqual([["a", null, "1"]])
  })

  test("adjusts names and namespaces on an SVG element", () => {
    expect(read(`viewbox="0 0 1 1" xlink:href="#a" xml:lang="en" xmlns:xlink="${XLINK_NAMESPACE}" Class="c"`, SVG_NAMESPACE)).toEqual([
      ["viewBox", null, "0 0 1 1"],
      ["xlink:href", XLINK_NAMESPACE, "#a"],
      ["xml:lang", XML_NAMESPACE, "en"],
      ["xmlns:xlink", XMLNS_NAMESPACE, XLINK_NAMESPACE],
      ["class", null, "c"],
    ])
  })

  test("adjusts names on a MathML element", () => {
    expect(read(`definitionurl="https://example.com" mathvariant="bold"`, MATH_NAMESPACE)).toEqual([
      ["definitionURL", null, "https://example.com"],
      ["mathvariant", null, "bold"],
    ])
  })

  test("reads empty text as no attributes", () => {
    expect(read("")).toEqual([])
  })
})

describe("decoding a value", () => {
  test("decodes references and keeps double quotes", () => {
    expect(decodeReferences(`a &amp; "b" &lt;c&gt;`)).toBe(`a & "b" <c>`)
  })
})
