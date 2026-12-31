import dedent from "dedent"
import { describe, test } from "vitest"
import { HTMLTagNameLowercaseRule } from "../../src/rules/html-tag-name-lowercase.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLTagNameLowercaseRule)

const PARTIAL = "app/views/shared/_icon.html.erb"

describe("html-tag-name-lowercase", () => {
  test("passes for lowercase tag names", () => {
    assertNoOffenses('<div class="container"><span>Hello</span></div>')
  })

  test("fails for uppercase tag names", () => {
    expectOffense('Opening tag name `<DIV>` should be lowercase. Use `<div>` instead.')
    expectOffense('Opening tag name `<SPAN>` should be lowercase. Use `<span>` instead.')
    expectOffense('Closing tag name `</SPAN>` should be lowercase. Use `</span>` instead.')
    expectOffense('Closing tag name `</DIV>` should be lowercase. Use `</div>` instead.')

    assertOffenses('<DIV class="container"><SPAN>Hello</SPAN></DIV>')
  })

  test("fails for mixed case tag names", () => {
    expectOffense('Opening tag name `<Div>` should be lowercase. Use `<div>` instead.')
    expectOffense('Opening tag name `<Span>` should be lowercase. Use `<span>` instead.')
    expectOffense('Closing tag name `</Span>` should be lowercase. Use `</span>` instead.')
    expectOffense('Closing tag name `</Div>` should be lowercase. Use `</div>` instead.')

    assertOffenses('<Div class="container"><Span>Hello</Span></Div>')
  })

  test("passes for component tags, which are not HTML elements", () => {
    assertNoOffenses("<Fragment><span>content</span><Fallback><div>skeleton</div></Fallback></Fragment>")
    assertNoOffenses("<MyWidget></MyWidget>")
  })

  test("passes for the built-in components the engine compiles away", () => {
    assertNoOffenses("<Async><p>content</p><Fallback><p>skeleton</p></Fallback></Async>")
    assertNoOffenses("<Lazy><p>content</p><Fallback><p>skeleton</p></Fallback></Lazy>")
  })

  test("handles self-closing tags", () => {
    expectOffense('Opening tag name `<IMG>` should be lowercase. Use `<img>` instead.')

    assertOffenses('<IMG src="photo.jpg" />')
  })

  test("passes for valid self-closing tags", () => {
    assertNoOffenses('<img src="photo.jpg" />')
  })

  test("handles ERB templates", () => {
    assertNoOffenses('<div class="container"><%= content_tag(:DIV, "Hello world!") %></div>')
  })

  test("handles common HTML5 elements", () => {
    assertNoOffenses(dedent`
      <article>
        <header><h1>Title</h1></header>
        <section>
          <p>Content</p>
          <aside>Sidebar</aside>
        </section>
        <footer>Footer</footer>
      </article>
    `)
  })

  test("fails for uppercase HTML5 elements", () => {
    expectOffense('Opening tag name `<ARTICLE>` should be lowercase. Use `<article>` instead.')
    expectOffense('Opening tag name `<HEADER>` should be lowercase. Use `<header>` instead.')
    expectOffense('Opening tag name `<H1>` should be lowercase. Use `<h1>` instead.')
    expectOffense('Closing tag name `</H1>` should be lowercase. Use `</h1>` instead.')
    expectOffense('Closing tag name `</HEADER>` should be lowercase. Use `</header>` instead.')
    expectOffense('Opening tag name `<SECTION>` should be lowercase. Use `<section>` instead.')
    expectOffense('Opening tag name `<P>` should be lowercase. Use `<p>` instead.')
    expectOffense('Closing tag name `</P>` should be lowercase. Use `</p>` instead.')
    expectOffense('Opening tag name `<ASIDE>` should be lowercase. Use `<aside>` instead.')
    expectOffense('Closing tag name `</ASIDE>` should be lowercase. Use `</aside>` instead.')
    expectOffense('Closing tag name `</SECTION>` should be lowercase. Use `</section>` instead.')
    expectOffense('Opening tag name `<FOOTER>` should be lowercase. Use `<footer>` instead.')
    expectOffense('Closing tag name `</FOOTER>` should be lowercase. Use `</footer>` instead.')
    expectOffense('Closing tag name `</ARTICLE>` should be lowercase. Use `</article>` instead.')

    assertOffenses(dedent`
      <ARTICLE>
        <HEADER><H1>Title</H1></HEADER>
        <SECTION>
          <P>Content</P>
          <ASIDE>Sidebar</ASIDE>
        </SECTION>
        <FOOTER>Footer</FOOTER>
      </ARTICLE>
    `)
  })

  test("handles empty tags", () => {
    assertNoOffenses('<div></div>')
  })

  test("handles nested ERB within HTML", () => {
    assertNoOffenses(dedent`
      <div class="<%= user.active? ? 'active' : 'inactive' %>">
        <h1><%= user.name %></h1>
        <% if user.admin? %>
          <span class="admin-badge">Admin</span>
        <% end %>
      </div>
    `)
  })

  test("ignores SVG child elements (handled by svg-tag-name-capitalization rule)", () => {
    assertNoOffenses(`
      <svg>
        <linearGradient id="grad1">
          <stop offset="0%" />
        </linearGradient>
        <LINEARGRADIENT id="grad2">
          <stop offset="100%" />
        </LINEARGRADIENT>
        <lineargradient id="grad3">
          <stop offset="50%" />
        </lineargradient>
      </svg>
    `)
  })

  test("still checks SVG tag itself for lowercase", () => {
    expectOffense('Opening tag name `<SVG>` should be lowercase. Use `<svg>` instead.')
    expectOffense('Closing tag name `</SVG>` should be lowercase. Use `</svg>` instead.')

    assertOffenses(`
      <SVG>
        <linearGradient id="grad1">
          <stop offset="0%" />
        </linearGradient>
      </SVG>
    `)
  })

  test("is disabled when XMLDeclarationNode is present", () => {
    assertNoOffenses(dedent`
      <?xml version="1.0" encoding="UTF-8"?>
      <ROOT>
        <ELEMENT>Content</ELEMENT>
      </ROOT>
    `)
  })

  test("still works normally without XMLDeclarationNode", () => {
    expectOffense('Opening tag name `<ROOT>` should be lowercase. Use `<root>` instead.')
    expectOffense('Opening tag name `<ELEMENT>` should be lowercase. Use `<element>` instead.')
    expectOffense('Closing tag name `</ELEMENT>` should be lowercase. Use `</element>` instead.')
    expectOffense('Closing tag name `</ROOT>` should be lowercase. Use `</root>` instead.')

    assertOffenses(dedent`
      <ROOT>
        <ELEMENT>Content</ELEMENT>
      </ROOT>
    `)
  })

  test("is disabled with complex XML document", () => {
    assertNoOffenses(dedent`
      <?xml version="1.0" encoding="UTF-8"?>
      <CATALOG>
        <BOOK id="1">
          <TITLE>XML Guide</TITLE>
          <AUTHOR>John Doe</AUTHOR>
          <PRICE>29.99</PRICE>
        </BOOK>
        <BOOK id="2">
          <TITLE>HTML Basics</TITLE>
          <AUTHOR>Jane Smith</AUTHOR>
          <PRICE>19.99</PRICE>
        </BOOK>
      </CATALOG>
    `)
  })

  test("still works normally for regular .erb files", () => {
    expectOffense('Opening tag name `<DIV>` should be lowercase. Use `<div>` instead.')
    expectOffense('Opening tag name `<SECTION>` should be lowercase. Use `<section>` instead.')
    expectOffense('Closing tag name `</SECTION>` should be lowercase. Use `</section>` instead.')
    expectOffense('Closing tag name `</DIV>` should be lowercase. Use `</div>` instead.')

    assertOffenses(dedent`
      <DIV>
        <%= render 'shared/header' %>
        <SECTION>Content</SECTION>
      </DIV>
    `)
  })

  test("is disabled for .xml.erb files", () => {
    assertNoOffenses(dedent`
      <CONFIGURATION>
        <%= render 'shared/settings' %>
        <DATABASE>
          <HOST><%= db_host %></HOST>
          <PORT><%= db_port %></PORT>
        </DATABASE>
      </CONFIGURATION>
    `, { fileName: "config.xml.erb" })
  })

  test("handles .xml.erb files without XMLDeclarationNode", () => {
    assertNoOffenses(dedent`
      <FEED>
        <% items.each do |item| %>
          <ITEM>
            <TITLE><%= item.title %></TITLE>
            <DESCRIPTION><%= item.description %></DESCRIPTION>
          </ITEM>
        <% end %>
      </FEED>
    `, { fileName: "feed.xml.erb" })
  })

  test("is disabled for .xml files", () => {
    assertNoOffenses(dedent`
      <CONFIGURATION>
        <DATABASE>
          <HOST>localhost</HOST>
          <PORT>5432</PORT>
        </DATABASE>
      </CONFIGURATION>
    `, { fileName: "config.xml" })
  })

  describe("across call sites", () => {
    test("leaves SVG casing alone when every call site renders the file inside an svg", () => {
      assertNoOffenses(`<linearGradient id="g"></linearGradient>`, renderedFrom(PARTIAL, ["html", "body", "svg"]))
    })

    test("leaves SVG casing alone when only some call sites supply an svg", () => {
      assertNoOffenses(`<linearGradient id="g"></linearGradient>`, renderedFrom(PARTIAL, ["html", "body", "svg"], ["html", "body", "div"]))
    })

    test("still lowercases when no call site renders the file inside an svg", () => {
      expectOffense("Opening tag name `<DIV>` should be lowercase. Use `<div>` instead.")
      expectOffense("Closing tag name `</DIV>` should be lowercase. Use `</div>` instead.")

      assertOffenses(`<DIV></DIV>`, renderedFrom(PARTIAL, ["html", "body", "section"]))
    })

    test("still lowercases when nothing renders the file", () => {
      expectOffense("Opening tag name `<DIV>` should be lowercase. Use `<div>` instead.")
      expectOffense("Closing tag name `</DIV>` should be lowercase. Use `</div>` instead.")

      assertOffenses(`<DIV></DIV>`, renderedFromNowhere(PARTIAL))
    })

    test("leaves SVG casing alone when nothing renders the file", () => {
      assertNoOffenses(`<linearGradient id="g"></linearGradient>`, renderedFromNowhere(PARTIAL))
    })

    test("leaves SVG casing alone without a render graph", () => {
      assertNoOffenses(`<linearGradient id="g"></linearGradient>`, { fileName: PARTIAL })
    })

    test("still lowercases HTML tag names without a render graph", () => {
      expectOffense("Opening tag name `<DIV>` should be lowercase. Use `<div>` instead.")
      expectOffense("Closing tag name `</DIV>` should be lowercase. Use `</div>` instead.")

      assertOffenses(`<DIV></DIV>`, { fileName: PARTIAL })
    })
  })
})
