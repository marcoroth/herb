import { describe, test, expect } from "vitest"

import { decodeCharacterReferences, isValidCharacterReference } from "../src/html-character-references.js"

describe("isValidCharacterReference", () => {
  test.each([
    "&amp;",
    "&nbsp;",
    "&#60;",
    "&#x3C;",
    "&#X3C;",
    "&#x3c;",
    "&#X3c;",
  ])("accepts %s", (reference) => {
    expect(isValidCharacterReference(reference)).toBe(true)
  })

  test.each([
    "&",
    "&amp",
    "&notanentity;",
    "&#;",
    "&#x;",
    "&#X;",
    "&#xZZ;",
    "&#XZZ;",
    "&#60a;",
  ])("rejects %s", (reference) => {
    expect(isValidCharacterReference(reference)).toBe(false)
  })
})

describe("decodeCharacterReferences", () => {
  test.each([
    ["a &amp; b", "a & b"],
    ["subm&#105;t", "submit"],
    ["&#x31;0", "10"],
    ["subm&#105t", "submit"],
    ["subm&#x69t", "submit"],
    ["&#490", "\u01ea"],
    ["&#60a;", "<a;"],
    ["&#; &#x; &#xg", "&#; &#x; &#xg"],
    ["&#0;", "\ufffd"],
    ["&#xD800;", "\ufffd"],
    ["&notanentity; &amp", "&notanentity; &amp"],
  ])("decodes %s", (text, decoded) => {
    expect(decodeCharacterReferences(text)).toBe(decoded)
  })
})
