import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { fixabilityFor } from "../../src/fixability.js"
import { ERBRequireWhitespaceRule } from "../../src/rules/erb-require-whitespace-inside-tags.js"
import { HTMLNoDeprecatedAttributesRule } from "../../src/rules/html-no-deprecated-attributes.js"

const CONTEXT = { framework: "actionview" } as const

function createLinter(): Linter {
  return new Linter(Herb, [HTMLNoDeprecatedAttributesRule])
}

function fixabilities(source: string) {
  return createLinter().lint(source, CONTEXT).offenses.map(offense => fixabilityFor(offense, HTMLNoDeprecatedAttributesRule))
}

function expectFix(source: string, expected: string, offenseCount = 1): void {
  const safe = { autocorrectable: true, unsafeAutocorrectable: false }

  expect(fixabilities(source)).toEqual(Array(offenseCount).fill(safe))

  const result = createLinter().autofix(source, CONTEXT)

  expect(result.source).toBe(expected)
  expect(result.fixed).toHaveLength(offenseCount)
  expect(result.unfixed).toHaveLength(0)
  expect(Herb.parse(result.source).recursiveErrors()).toHaveLength(0)
}

function expectUnsafeFix(source: string, expected: string, offenseCount = 1): void {
  const unsafe = { autocorrectable: false, unsafeAutocorrectable: true }

  expect(fixabilities(source)).toEqual(Array(offenseCount).fill(unsafe))

  const safeResult = createLinter().autofix(source, CONTEXT)

  expect(safeResult.source).toBe(source)
  expect(safeResult.fixed).toHaveLength(0)

  const result = createLinter().autofix(source, CONTEXT, undefined, { includeUnsafe: true })

  expect(result.source).toBe(expected)
  expect(result.fixed).toHaveLength(offenseCount)
  expect(result.unfixed).toHaveLength(0)
  expect(Herb.parse(result.source).recursiveErrors()).toHaveLength(0)
}

function expectNoFix(source: string, offenseCount = 1): void {
  const notFixable = { autocorrectable: false, unsafeAutocorrectable: false }

  expect(fixabilities(source)).toEqual(Array(offenseCount).fill(notFixable))

  const result = createLinter().autofix(source, CONTEXT, undefined, { includeUnsafe: true })

  expect(result.source).toBe(source)
  expect(result.fixed).toHaveLength(0)
  expect(result.unfixed).toHaveLength(offenseCount)
}

describe("html-no-deprecated-attributes autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  describe("renames HTML and SVG attributes", () => {
    test.each([
      [`<svg><use xlink:href="#icon"></use></svg>`, `<svg><use href="#icon"></use></svg>`],
      [`<svg><use class="icon" xlink:href='#icon' width="10"/></svg>`, `<svg><use class="icon" href='#icon' width="10"/></svg>`],
      [`<svg><use XLINK:HREF="#icon"></use></svg>`, `<svg><use href="#icon"></use></svg>`],
      [`<svg><use xlink:href="<%= icon %>"></use></svg>`, `<svg><use href="<%= icon %>"></use></svg>`],
      [`<svg><use xlink:href = "#icon-<%= name %>"></use></svg>`, `<svg><use href = "#icon-<%= name %>"></use></svg>`],
      [`<iframe src="/a" mozallowfullscreen></iframe>`, `<iframe src="/a" allowfullscreen></iframe>`],
      [`<iframe src="/a" webkitallowfullscreen="true"></iframe>`, `<iframe src="/a" allowfullscreen="true"></iframe>`],
      [`<svg><use <% if icon %>xlink:href="#icon"<% end %>></use></svg>`, `<svg><use <% if icon %>href="#icon"<% end %>></use></svg>`],
    ])("%s", (source, expected) => {
      expectFix(source, expected)
    })

    test("on several elements", () => {
      expectFix(dedent`
        <svg>
          <use xlink:href="#first"></use>
          <use xlink:href="#second"></use>
        </svg>
      `, dedent`
        <svg>
          <use href="#first"></use>
          <use href="#second"></use>
        </svg>
      `, 2)
    })
  })

  describe("removes attributes with an existing replacement", () => {
    test.each([
      [`<svg><use href="#a" xlink:href="#b"></use></svg>`, `<svg><use href="#a"></use></svg>`, 1],
      [`<svg><use xlink:href="#b" href="#a"></use></svg>`, `<svg><use href="#a"></use></svg>`, 1],
      [`<svg><use href="<%= icon %>" xlink:href="#icon"/></svg>`, `<svg><use href="<%= icon %>"/></svg>`, 1],
      [`<iframe src="/a" allowfullscreen mozallowfullscreen webkitallowfullscreen></iframe>`, `<iframe src="/a" allowfullscreen></iframe>`, 2],
      [`<iframe src="/a" webkitallowfullscreen mozallowfullscreen allowfullscreen></iframe>`, `<iframe src="/a" allowfullscreen></iframe>`, 2],
    ])("%s", (source, expected, offenseCount) => {
      expectFix(source, expected, offenseCount)
    })

    test("when both prefixed attributes have the same replacement", () => {
      expectFix(`<iframe src="/a" webkitallowfullscreen mozallowfullscreen></iframe>`, `<iframe src="/a" allowfullscreen></iframe>`, 2)
    })

    test("and keeps the whitespace in front of an ERB tag that follows directly", () => {
      expectFix(
        `<svg><use href="#a" xlink:href="#b"<% if small? %> width="10"<% end %>></use></svg>`,
        `<svg><use href="#a" <% if small? %> width="10"<% end %>></use></svg>`,
      )
    })

    test("with an attribute on its own line", () => {
      expectFix(dedent`
        <iframe
          src="/a"
          mozallowfullscreen
          allowfullscreen
        ></iframe>
      `, dedent`
        <iframe
          src="/a"
          allowfullscreen
        ></iframe>
      `)
    })
  })

  describe("removes attributes with a dynamic value with an unsafe fix", () => {
    test.each([
      [`<svg><use href="#a" xlink:href="<%= icon = "#a" %>"/></svg><%= icon %>`, `<svg><use href="#a"/></svg><%= icon %>`],
      [`<svg><use href="<%= icon %>" xlink:href="<%= icon %>"/></svg>`, `<svg><use href="<%= icon %>"/></svg>`],
      [`<svg><use href="#a" xlink:href="#<% if large? %>large<% end %>"/></svg>`, `<svg><use href="#a"/></svg>`],
    ])("%s", (source, expected) => {
      expectUnsafeFix(source, expected)
    })
  })

  describe("replaces the name of a link with an unsafe fix", () => {
    test.each([
      [`<a name="top">Top</a>`, `<a id="top">Top</a>`],
      [`<a name="top" id="top">Top</a>`, `<a id="top">Top</a>`],
      [`<a name="q&amp;a">Top</a>`, `<a id="q&amp;a">Top</a>`],
      [`<a name="top" id="t&#111;p">Top</a>`, `<a id="t&#111;p">Top</a>`],
      [`<%= link_to "Home", root_path, name: "home" %>`, `<%= link_to "Home", root_path, id: "home" %>`],
      [`<%= link_to root_path, name: "home" do %>Home<% end %>`, `<%= link_to root_path, id: "home" do %>Home<% end %>`],
    ])("%s", (source, expected) => {
      expectUnsafeFix(source, expected)
    })
  })

  describe("renames options of Action View helpers", () => {
    test.each([
      [`<svg><%= tag.use "xlink:href": "#icon" %></svg>`, `<svg><%= tag.use href: "#icon" %></svg>`],
      [`<svg><%= tag.use 'xlink:href': icon, class: "icon" %></svg>`, `<svg><%= tag.use href: icon, class: "icon" %></svg>`],
      [`<svg><%= tag.use "xlink:href" => "#icon" %></svg>`, `<svg><%= tag.use "href" => "#icon" %></svg>`],
      [`<svg><%= tag.use :"xlink:href" => "#icon" %></svg>`, `<svg><%= tag.use :href => "#icon" %></svg>`],
      [`<svg><%= content_tag(:use, nil, { "xlink:href": "#icon" }) %></svg>`, `<svg><%= content_tag(:use, nil, { href: "#icon" }) %></svg>`],
      [`<svg><%= tag.a "xlink:href": "/" do %>Home<% end %></svg>`, `<svg><%= tag.a href: "/" do %>Home<% end %></svg>`],
      [`<svg><%= tag.use "xlink:href": "#icon" if icon? %></svg>`, `<svg><%= tag.use href: "#icon" if icon? %></svg>`],
      [`<svg><%= tag.use class: "é😀", "xlink:href": "#é" %></svg>`, `<svg><%= tag.use class: "é😀", href: "#é" %></svg>`],
      [`<p>é😀</p><svg><%= tag.use(\n  class: "é😀",\n  "xlink:href": "#icon",\n) %></svg>`, `<p>é😀</p><svg><%= tag.use(\n  class: "é😀",\n  href: "#icon",\n) %></svg>`],
      [`<%= tag.iframe src: "/a", mozallowfullscreen: true %>`, `<%= tag.iframe src: "/a", allowfullscreen: true %>`],
      [`<%= tag.iframe webkitallowfullscreen: true do %>Video<% end %>`, `<%= tag.iframe allowfullscreen: true do %>Video<% end %>`],
    ])("%s", (source, expected) => {
      expectFix(source, expected)
    })

    test("in several calls of the same tag", () => {
      expectFix(
        `<svg><%= large? ? tag.use("xlink:href": "#large") : tag.use("xlink:href": "#small") %></svg>`,
        `<svg><%= large? ? tag.use(href: "#large") : tag.use(href: "#small") %></svg>`,
        2,
      )
    })

    test("when another rule changes the whitespace of the same tag", () => {
      const linter = new Linter(Herb, [ERBRequireWhitespaceRule, HTMLNoDeprecatedAttributesRule])
      const result = linter.autofix(`<svg><%=tag.use "xlink:href": "#icon"%></svg>`, CONTEXT)

      expect(result.source).toBe(`<svg><%= tag.use href: "#icon" %></svg>`)
      expect(result.unfixed).toHaveLength(0)
    })
  })

  describe("offers no fix", () => {
    test.each([
      [`<td align="center">Price</td>`],
      [`<iframe src="/a" scrolling="auto"></iframe>`],
      [`<a name="top" id="other">Top</a>`],
      [`<a name="top" id="<%= anchor %>">Top</a>`],
      [`<a name="top" <% if anchor? %>id="top"<% end %>>Top</a>`],
      [`<a name="two words">Top</a>`],
      [`<a name="two&#32;words">Top</a>`],
      [`<a name="two&Tab;words">Top</a>`],
      [`<a name="">Top</a>`],
      [`<a name="<%= anchor %>">Top</a>`],
      [`<svg><use <%= attributes %> xlink:href="#icon"></use></svg>`],
      [`<svg><use <%= name %>="#a" xlink:href="#icon"></use></svg>`],
      [`<svg><use xlink:href="#a" <% if icon %>href="#b"<% end %>></use></svg>`],
      [`<svg><use <% if icon %>xlink:href="#a"<% end %> href="#b"></use></svg>`],
      [`<svg><use <%= tag.attributes("xlink:href": "#icon") %>></use></svg>`],
    ])("%s", source => {
      expectNoFix(source)
    })

    test.each([
      [`<svg><%= tag.use href: "#a", "xlink:href": "#b" %></svg>`],
      [`<svg><%= tag.use href: nil, "xlink:href": "#icon" %></svg>`],
      [`<svg><%= tag.use "xlink:href": "#icon", **options %></svg>`],
      [`<%= tag.iframe allowfullscreen: false, mozallowfullscreen: true %>`],
      [`<%= tag.iframe mozallowfullscreen: false %>`],
      [`<%= tag.iframe mozallowfullscreen: fullscreen? %>`],
      [`<%= link_to "Home", root_path, name: anchor %>`],
      [`<%= link_to "Home", root_path, name: "home", id: "home" %>`],
      [`<%= link_to "Home", root_path, name: "home", id: "other" %>`],
      [`<%= link_to "Home", root_path, name: "home", id: anchor %>`],
      [`<svg><%= link_to "Home", root_path, "xlink:href": "/" %></svg>`],
    ])("for the helper options in %s", source => {
      expectNoFix(source)
    })

    test("for both prefixed options of the same helper", () => {
      expectNoFix(`<%= tag.iframe webkitallowfullscreen: true, mozallowfullscreen: true %>`, 2)
    })
  })

  test("fixes the attributes with an exact replacement and leaves the others", () => {
    const result = createLinter().autofix(`<iframe src="/a" align="left" mozallowfullscreen></iframe>`)

    expect(result.source).toBe(`<iframe src="/a" align="left" allowfullscreen></iframe>`)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(1)
  })
})
