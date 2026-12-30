import { describe, test } from "vitest"
import dedent from "dedent"

import { ActionViewNoUnnecessaryHTMLSafeRule } from "../../src/rules/actionview-no-unnecessary-html-safe"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoUnnecessaryHTMLSafeRule)

describe("actionview-no-unnecessary-html-safe", () => {
  test("flags a String literal marked as HTML-safe in attribute position", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `\'style="display: none;"\'`. Write the content directly in the template instead.', { line: 1, column: 9 })

    assertOffenses(`<div <%= 'style="display: none;"'.html_safe %>></div>`)
  })

  test("flags a String literal marked as HTML-safe in content position", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"<strong>Sale</strong>"`. Write the content directly in the template instead.')

    assertOffenses(`<p><%= "<strong>Sale</strong>".html_safe %></p>`)
  })

  test("flags a String literal with an HTML entity", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"&copy; 2026"`. Write the content directly in the template instead.')

    assertOffenses(`<%= "&copy; 2026".html_safe %>`)
  })

  test("flags a single-quoted String literal", () => {
    expectOffense("Avoid calling `.html_safe` on the String literal `'Sale'`. Write the content directly in the template instead.")

    assertOffenses(`<%= 'Sale'.html_safe %>`)
  })

  test("flags a percent-literal String", () => {
    expectOffense("Avoid calling `.html_safe` on the String literal `%q(<b>Sale</b>)`. Write the content directly in the template instead.")

    assertOffenses(`<%= %q(<b>Sale</b>).html_safe %>`)
  })

  test("flags a call with explicit parentheses", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"Sale"`. Write the content directly in the template instead.')

    assertOffenses(`<%= "Sale".html_safe() %>`)
  })

  test("flags a String literal in a raw output tag", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"Sale"`. Write the content directly in the template instead.')

    assertOffenses(`<%== "Sale".html_safe %>`)
  })

  test("flags every occurrence in a template", () => {
    const html = dedent`
      <div <%= 'style="display: none;"'.html_safe %>>
        <p><%= "<strong>Sale</strong>".html_safe %></p>
      </div>
    `

    expectOffense('Avoid calling `.html_safe` on the String literal `\'style="display: none;"\'`. Write the content directly in the template instead.')
    expectOffense('Avoid calling `.html_safe` on the String literal `"<strong>Sale</strong>"`. Write the content directly in the template instead.')

    assertOffenses(html)
  })

  test("passes for `.html_safe` on a dynamic value", () => {
    assertNoOffenses(`<p><%= description.html_safe %></p>`)
  })

  test("passes for `.html_safe` on an interpolated String", () => {
    assertNoOffenses(`<p><%= "<strong>#{name}</strong>".html_safe %></p>`)
  })

  test("passes for `.html_safe` on a String literal with another call in between", () => {
    assertNoOffenses(`<p><%= "Sale".freeze.html_safe %></p>`)
  })

  test("passes when the result of `.html_safe` is used further", () => {
    assertNoOffenses(`<p><%= "Sale".html_safe.strip %></p>`)
  })

  test("passes when the String literal is an argument of a helper", () => {
    assertNoOffenses(`<p><%= link_to "Sale".html_safe, sale_path %></p>`)
  })

  test("passes for a String literal marked as HTML-safe in a silent tag", () => {
    assertNoOffenses(`<% "Sale".html_safe %>`)
  })

  test("passes for `raw` with a String literal", () => {
    assertNoOffenses(`<p><%= raw("<strong>Sale</strong>") %></p>`)
  })

  test("passes for a String literal without `.html_safe`", () => {
    assertNoOffenses(`<p><%= "Sale" %></p>`)
  })

  test("passes for plain HTML", () => {
    assertNoOffenses(`<div style="display: none;"></div>`)
  })

  test("flags a String literal in an unquoted attribute value", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"a b"`. Write the content directly in the template instead.')

    assertOffenses(`<div id=<%= "a b".html_safe %>>y</div>`)
  })

  test("flags a String literal containing the enclosing double quote", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"say \\"hi\\""`. Write the content directly in the template instead.')

    assertOffenses(`<div title="<%= "say \\"hi\\"".html_safe %>">y</div>`)
  })

  test("flags a String literal containing `&` in a quoted attribute value", () => {
    expectOffense('Avoid calling `.html_safe` on the String literal `"a & b"`. Write the content directly in the template instead.')

    assertOffenses(`<div title="<%= "a & b".html_safe %>">y</div>`)
  })
})
