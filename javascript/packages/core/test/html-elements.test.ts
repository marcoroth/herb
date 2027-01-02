import { describe, test, expect } from "vitest"

import { getHTMLElement } from "../src/html-elements.js"

describe("getHTMLElement", () => {
  test("returns the categories and the content of the element", () => {
    expect(getHTMLElement("BUTTON")).toEqual({
      name: "button",
      description: "Clickable button",
      docs: "https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/button",
      isVoid: false,
      isDeprecated: false,
      categories: ["flow", "phrasing", "interactive", "listed", "labelable", "submittable", "form-associated", "palpable"],
      conditionalCategories: [],
      content: { categories: ["phrasing"], elements: [], text: true, transparent: false, forbiddenCategories: ["interactive"], forbiddenElements: [] },
      contentConditions: [],
      optionalEndTag: null,
    })
  })

  test("returns content that depends on the position of the element", () => {
    expect(getHTMLElement("div")?.contentConditions).toEqual([
      { parents: ["dl"], ancestors: [], content: { categories: ["script-supporting"], elements: ["dt", "dd"], text: false, transparent: false, forbiddenCategories: [], forbiddenElements: [] } },
      { parents: [], ancestors: ["option", "optgroup", "select"], content: { categories: [], elements: [], text: false, transparent: true, forbiddenCategories: [], forbiddenElements: [] } },
    ])
  })

  test("returns no content for elements that HTML doesn't restrict", () => {
    expect(getHTMLElement("svg")?.content).toBeNull()
    expect(getHTMLElement("template")?.content).toBeNull()
  })

  test("returns where the end tag can be omitted", () => {
    expect(getHTMLElement("option")?.optionalEndTag).toEqual({
      before: ["hr", "optgroup", "option"],
      notBefore: [],
      atEndOf: ["datalist", "optgroup", "select"],
      invalidBefore: [],
      invalidAtEndOf: [],
    })

    expect(getHTMLElement("colgroup")?.optionalEndTag?.notBefore).toEqual(["col", "template"])
    expect(getHTMLElement("dt")?.optionalEndTag?.invalidAtEndOf).toEqual(["div", "dl"])
  })

  test("tells apart what HTML allows before an omitted end tag and what only browsers do", () => {
    const optionalEndTag = getHTMLElement("p")?.optionalEndTag

    expect(optionalEndTag?.before).toEqual(expect.arrayContaining(["dialog", "search"]))
    expect(optionalEndTag?.invalidBefore).toEqual(["center", "dd", "dir", "dt", "li", "listing", "plaintext", "summary", "xmp"])
  })

  test("returns no docs for elements without an MDN page", () => {
    expect(getHTMLElement("blink")?.docs).toBeNull()
  })

  test("returns null for elements that HTML doesn't define", () => {
    expect(getHTMLElement("my-element")).toBeNull()
  })
})
