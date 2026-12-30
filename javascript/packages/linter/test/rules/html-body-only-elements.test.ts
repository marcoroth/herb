import dedent from "dedent"

import { describe, test } from "vitest"
import { RenderGraph } from "@herb-tools/analysis"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { HTMLBodyOnlyElementsRule } from "../../src/rules/html-body-only-elements.js"
import { LAYOUT, renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLBodyOnlyElementsRule)

describe("html-body-only-elements", () => {
  test("passes when elements are inside body", () => {
    assertNoOffenses(dedent`
      <html>
        <head>
          <title>Test</title>
        </head>
        <body>
          <header>
            <h1>Welcome</h1>
            <nav>
              <ul>
                <li>Home</li>
              </ul>
            </nav>
          </header>
          <main>
            <article>
              <section>
                <p>Content</p>
                <table>
                  <tr><td>Data</td></tr>
                </table>
              </section>
            </article>
            <aside>
              <form>
                <input type="text">
              </form>
            </aside>
          </main>
          <footer>
            <h2>Footer</h2>
          </footer>
        </body>
      </html>
    `)
  })

  test("fails when header is in head", () => {
    expectOffense("Element `<header>` must be placed inside the `<body>` tag.")

    assertOffenses(dedent`
      <html>
        <head>
          <header>This should not be here</header>
        </head>
        <body>
        </body>
      </html>
    `)
  })

  test("fails when heading is in head", () => {
    expectOffense("Element `<h1>` must be placed inside the `<body>` tag.")

    assertOffenses(dedent`
      <html>
        <head>
          <h1>Wrong place</h1>
        </head>
        <body>
        </body>
      </html>
    `)
  })

  test("fails when multiple elements are in head", () => {
    expectOffense("Element `<nav>` must be placed inside the `<body>` tag.")
    expectOffense("Element `<p>` must be placed inside the `<body>` tag.")
    expectOffense("Element `<form>` must be placed inside the `<body>` tag.")

    assertOffenses(dedent`
      <html>
        <head>
          <nav>Navigation</nav>
          <p>Paragraph</p>
          <form>Form</form>
        </head>
        <body>
        </body>
      </html>
    `)
  })

  test("passes with valid ERB content in body", () => {
    assertNoOffenses(dedent`
      <html>
        <body>
          <% if user_signed_in? %>
            <header>
              <h1><%= @title %></h1>
            </header>
          <% end %>
        </body>
      </html>
    `)
  })

  describe("tests all body-only elements", () => {
    const bodyOnlyElements = [
      "header", "main", "nav", "section", "footer", "article", "aside", "form",
      "h1", "h2", "h3", "h4", "h5", "h6", "p", "ul", "table"
    ]

    bodyOnlyElements.forEach(element => {
      test(`tests ${element} body-only elements`, () => {
        expectOffense(`Element \`<${element}>\` must be placed inside the \`<body>\` tag.`)

        assertOffenses(dedent`
          <html>
            <head>
              <${element}>Content</${element}>
            </head>
            <body>
            </body>
          </html>
        `)
      })
    })
  })

  test("passes for allowed elements in head", () => {
    assertNoOffenses(dedent`
      <html>
        <head>
          <title>Page Title</title>
          <meta charset="utf-8">
          <link rel="stylesheet" href="style.css">
          <script src="script.js"></script>
          <style>body { margin: 0; }</style>
        </head>
        <body>
          <h1>Content</h1>
        </body>
      </html>
    `)
  })

  describe("across call sites", () => {
    const partial = "app/views/shared/_widget.html.erb"

    test("passes when the only call site renders the partial into the body", () => {
      assertNoOffenses(`<div>Widget</div>`, renderedFrom(partial, ["html", "body"]))
    })

    test("fails when the only call site renders the partial into the head", () => {
      expectOffense("Element `<div>` must be placed inside the `<body>` tag.")

      assertOffenses(`<div>Widget</div>`, renderedFrom(partial, ["html", "head"]))
    })

    test("fails when only some call sites render the partial into the head", () => {
      expectOffense("Element `<div>` must be placed inside the `<body>` tag. At least one call site renders this file inside the `<head>`.")

      assertOffenses(`<div>Widget</div>`, renderedFrom(partial, ["html", "head"], ["html", "body"]))
    })

    test("passes when nothing renders the partial", () => {
      assertNoOffenses(`<div>Widget</div>`, renderedFromNowhere(partial))
    })

    test("passes when the chain never reaches a document root", () => {
      assertNoOffenses(`<div>Widget</div>`, {
        fileName: partial,
        partialCallers: new RenderGraph(
          new Map([[partial, [{ caller: "app/views/posts/index.html.erb", locals: [], ancestors: ["span"] }]]]),
          new Map(),
          new Set(),
          new Map(),
          new Set(),
        ),
      })
    })

    test("still trusts the local stack over the call sites for a whole document", () => {
      expectOffense("Element `<div>` must be placed inside the `<body>` tag.")

      assertOffenses(dedent`
        <html>
          <head>
            <div>Widget</div>
          </head>
        </html>
      `, renderedFromNowhere(LAYOUT))
    })
  })
})
