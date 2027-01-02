import { beforeAll, describe, test, expect } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { HTML_INTERACTIVE_CONDITIONS, getHTMLElement } from "../src/html-elements.js"
import { isInlineElement, isWhitespacePreservingElement } from "../src/html-constants.js"

import type { HTMLElementNode } from "@herb-tools/core"
import type { Node } from "../src/nodes.js"

describe("HTML_INTERACTIVE_CONDITIONS", () => {
  test("names the attribute that makes an element interactive", () => {
    expect([...HTML_INTERACTIVE_CONDITIONS]).toEqual([
      ["a", { attribute: "href", except: null }],
      ["audio", { attribute: "controls", except: null }],
      ["img", { attribute: "usemap", except: null }],
      ["input", { attribute: "type", except: "hidden" }],
      ["video", { attribute: "controls", except: null }],
    ])
  })
})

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
      notAtEndOf: [],
      invalidBefore: [],
      invalidAtEndOf: [],
    })

    expect(getHTMLElement("colgroup")?.optionalEndTag?.notBefore).toEqual(["col", "template"])
    expect(getHTMLElement("dt")?.optionalEndTag?.invalidAtEndOf).toEqual(["div", "dl"])
  })

  test("tells apart what HTML allows before an omitted end tag and what only browsers do", () => {
    const optionalEndTag = getHTMLElement("p")?.optionalEndTag

    expect(optionalEndTag?.before).toEqual(expect.arrayContaining(["dialog", "search"]))
    expect(optionalEndTag?.notAtEndOf).toEqual(["a", "audio", "del", "ins", "map", "noscript", "video"])
    expect(optionalEndTag?.invalidBefore).toEqual(["center", "dd", "dir", "dt", "li", "listing", "plaintext", "summary", "xmp"])
  })

  test("returns no docs for elements without an MDN page", () => {
    expect(getHTMLElement("blink")?.docs).toBeNull()
  })

  test("returns null for elements that HTML doesn't define", () => {
    expect(getHTMLElement("my-element")).toBeNull()
  })
})

describe("isWhitespacePreservingElement", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test.each([
    ["pre", true],
    ["TEXTAREA", true],
    ["div", false],
    [null, false],
  ])("returns the expected result for %s", (tagName, expected) => {
    expect(isWhitespacePreservingElement(tagName)).toBe(expected)
  })
  test.each([
    ["<PRE></PRE>", true],
    ["<div></div>", false],
    [`<% if a %><pre class="a"><% else %><pre class="b"><% end %></pre>`, true],
    ["<%= tag.pre do %><% end %>", true],
  ])("accepts the element and its open tag for %s", (source, expected) => {
    const element = Herb.parse(source, { action_view_helpers: true }).value.children[0] as HTMLElementNode

    expect(element.type).toBe("AST_HTML_ELEMENT_NODE")
    expect(isWhitespacePreservingElement(element)).toBe(expected)
    expect(isWhitespacePreservingElement(element.open_tag)).toBe(expected)
  })
})

describe("isInlineElement", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test.each([
    ["span", true],
    ["STRONG", true],
    ["div", false],
    [null, false],
  ])("returns the expected result for %s", (tagName, expected) => {
    expect(isInlineElement(tagName)).toBe(expected)
  })

  test.each([
    ["<SPAN></SPAN>", true],
    ["<div></div>", false],
    ["<%= tag.span do %><% end %>", true],
    ["<% if a %><span><% end %>b<% if a %></span><% end %>", false],
    ["text", false],
  ])("accepts any node for %s", (source, expected) => {
    const node = Herb.parse(source, { action_view_helpers: true }).value.children[0] as unknown as Node

    expect(isInlineElement(node)).toBe(expected)
  })

  test("narrows a node to an element", () => {
    const node = Herb.parse("<span>a</span>").value.children[0] as unknown as Node

    expect(isInlineElement(node) && node.body.length).toBe(1)
    expect(isInlineElement(node) && isInlineElement(node.open_tag)).toBe(false)
  })
})
