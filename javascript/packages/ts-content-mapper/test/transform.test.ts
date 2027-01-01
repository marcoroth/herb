import dedent from "dedent"
import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { transform } from "../src/index.js"
import { SpanMapKind } from "../src/protocol.js"

const HEADER = `import type { HTMLElements } from "@herb-tools/ts-content-mapper/elements";\n`

describe("transform", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function checks(source: string): string {
    const { text } = transform(Herb, source)

    expect(text.startsWith(HEADER)).toBe(true)

    return text.slice(HEADER.length)
  }

  function mapped(source: string): [string, string][] {
    const { text, mappings } = transform(Herb, source)

    return mappings.map(([virtualStart, virtualLength, originalStart, originalLength]) => [
      text.slice(virtualStart, virtualStart + virtualLength),
      source.slice(originalStart, originalStart + originalLength),
    ])
  }

  test("checks each attribute on its own", () => {
    expect(checks(`<button type="submit" name="save">Save</button>`)).toBe(dedent`
      ({ type: "submit" }) satisfies HTMLElements["button"];
      ({ name: "save" }) satisfies HTMLElements["button"];
    ` + "\n")
  })

  test("writes attributes without a value as an empty string", () => {
    expect(checks(`<input disabled>`)).toBe(`({ disabled: "" }) satisfies HTMLElements["input"];\n`)
  })

  test("accepts any type for values with ERB", () => {
    expect(checks(`<input type="<%= type %>" class="a <%= b %>">`)).toBe(dedent`
      ({ type: null! as any }) satisfies HTMLElements["input"];
      ({ class: null! as any }) satisfies HTMLElements["input"];
    ` + "\n")
  })

  test("checks attributes and tags inside ERB control flow", () => {
    expect(checks(`<% if a %><div class="a" <% if b %>id="b"<% end %>><% else %><div class="c"><% end %></div>`)).toBe(dedent`
      ({ class: "a" }) satisfies HTMLElements["div"];
      ({ id: "b" }) satisfies HTMLElements["div"];
      ({ class: "c" }) satisfies HTMLElements["div"];
    ` + "\n")
  })

  test("checks the attributes of tag helpers", () => {
    expect(checks(`<%= tag.div type: "text" do %>1<% end %>`)).toBe(`({ type: "text" }) satisfies HTMLElements["div"];\n`)
    expect(checks(`<%= content_tag :button, "Save", type: :submit %>`)).toBe(`({ type: "submit" }) satisfies HTMLElements["button"];\n`)
    expect(checks(`<button <%= tag.attributes(type: "submit") %>>Save</button>`)).toBe(`({ type: "submit" }) satisfies HTMLElements["button"];\n`)

    expect(checks(`<%= tag.input "type" => "text", aria: { live: "off" }, tabindex: 1, disabled: a?, title: "a\\"b", name: b, data: { a: 1 }, escape: false %>`)).toBe(dedent`
      ({ type: "text" }) satisfies HTMLElements["input"];
      ({ "aria-live": "off" }) satisfies HTMLElements["input"];
      ({ tabindex: "1" }) satisfies HTMLElements["input"];
      ({ disabled: "" }) satisfies HTMLElements["input"];
      ({ title: "a\"b" }) satisfies HTMLElements["input"];
      ({ name: null! as any }) satisfies HTMLElements["input"];
    ` + "\n")
  })

  test("leaves out hashes that are only known when the template renders", () => {
    expect(checks(`<%= tag.div data: options, aria: labels %>`)).toBe("")
    expect(checks(`<%= tag.div data: "a" %>`)).toBe(`({ data: "a" }) satisfies HTMLElements["div"];\n`)
    expect(checks(`<%= tag.object data: url %>`)).toBe("")
  })

  test("maps tag helpers to the template", () => {
    expect(mapped(`<%= tag.div aria: { live: "off" }, "id" => :é, class: ["a", "b"] %>`)).toMatchInlineSnapshot(`
      [
        [
          ""aria-live"",
          "live",
        ],
        [
          "off",
          "off",
        ],
        [
          "id",
          "id",
        ],
        [
          "é",
          "é",
        ],
        [
          "class",
          "class",
        ],
        [
          ""a b"",
          "["a", "b"]",
        ],
      ]
    `)
  })

  test("leaves out helpers with options that aren't attributes", () => {
    expect(checks(`<%= link_to "Delete", "/", method: :delete, remote: true %>`)).toBe("")
    expect(checks(`<%= image_tag "a.png", size: "16x16" %>`)).toBe("")
  })

  test("matches keywords without regard to case", () => {
    expect(checks(`<form method="POST"></form>`)).toBe(`({ method: "post" }) satisfies HTMLElements["form"];\n`)
    expect(checks(`<ol type="A"></ol>`)).toBe(`({ type: "A" }) satisfies HTMLElements["ol"];\n`)
  })

  test("decodes character references the way a browser does", () => {
    expect(checks(`<button type="subm&#105;t" title="a &amp; b"></button>`)).toBe(dedent`
      ({ type: "submit" }) satisfies HTMLElements["button"];
      ({ title: "a & b" }) satisfies HTMLElements["button"];
    ` + "\n")
    expect(checks(`<input maxlength="&#x31;0">`)).toBe(`({ maxlength: "10" }) satisfies HTMLElements["input"];\n`)
    expect(checks(`<div title="&quot;"></div>`)).toBe(`({ title: "\\"" }) satisfies HTMLElements["div"];\n`)
  })

  test("keeps character references in tag helpers as written", () => {
    expect(checks(`<%= tag.button type: "subm&#105;t" %>`)).toBe(`({ type: "subm&#105;t" }) satisfies HTMLElements["button"];\n`)
    expect(checks(`<button <%= tag.attributes(type: "subm&#105;t") %>></button>`)).toBe(`({ type: "subm&#105;t" }) satisfies HTMLElements["button"];\n`)
  })

  test("checks standard attributes with a hyphen on every element", () => {
    expect(checks(`<div http-equiv="refresh" Accept-Charset="utf-8" v-if="a"></div>`)).toBe(dedent`
      ({ "http-equiv": "refresh" }) satisfies HTMLElements["div"];
      ({ "accept-charset": "utf-8" }) satisfies HTMLElements["div"];
    ` + "\n")
  })

  test("skips framework attributes, event handlers and names with ERB", () => {
    expect(checks(`<div data-a="1" x-data @click="a" :class="b" hx-get="/" onclick="a()" <%= name %>="b"></div>`)).toBe("")
  })

  test("skips SVG, MathML, custom, unknown and obsolete elements", () => {
    expect(checks(`<svg viewBox="0"><a foo="1"></a></svg><math foo="1"></math><my-tag foo="1"></my-tag><foo bar="1"></foo><blink foo="1"></blink>`)).toBe("")
  })

  test("maps names and values back to the template after an emoji", () => {
    expect(mapped(`<p>😀</p><button type="submit" aria-label="Save">😀</button>`)).toEqual([
      ["type", "type"],
      ["submit", "submit"],
      [`"aria-label"`, "aria-label"],
      ["Save", "Save"],
    ])
  })

  test("maps an empty value to the position between its quotes", () => {
    const source = `<button type=""></button>`
    const { mappings } = transform(Herb, source)

    expect(mappings[1].slice(1)).toEqual([0, source.indexOf(`""`) + 1, 0, SpanMapKind.Verbatim])
  })

  test("escapes values that are not valid in a string literal", () => {
    expect(checks(`<div title='Say "hi"\nnow'></div>`)).toBe(`({ title: "Say \\"hi\\"\\nnow" }) satisfies HTMLElements["div"];\n`)
  })

  test("does not map changed text verbatim", () => {
    const { mappings } = transform(Herb, `<form METHOD="POST" title='"'></form>`)

    expect(mappings.map(mapping => mapping[4])).toEqual([SpanMapKind.Atom, SpanMapKind.Atom, SpanMapKind.Verbatim, SpanMapKind.Atom])
  })
})
