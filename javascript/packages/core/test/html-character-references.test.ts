import { describe, test, expect } from "vitest"

import { isValidCharacterReference } from "../src/html-character-references.js"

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
