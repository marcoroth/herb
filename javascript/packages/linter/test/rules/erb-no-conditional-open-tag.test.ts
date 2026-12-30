import { describe, test } from "vitest"
import dedent from "dedent";

import { ERBNoConditionalOpenTagRule } from "../../src/rules/erb-no-conditional-open-tag.js";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoConditionalOpenTagRule)

describe("erb-no-conditional-open-tag", () => {
  test("allows conditional attributes directly", () => {
    const html = dedent`
      <div class="<%= @condition ? 'a' : 'b' %>">
        Content
      </div>
    `

    assertNoOffenses(html)
  })

  test("allows content_tag with conditional options", () => {
    const html = dedent`
      <%= content_tag :div, class: (@condition ? 'a' : 'b') do %>
        Content
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("allows class_names helper", () => {
    const html = dedent`
      <div class="<%= class_names('base', 'a': @condition, 'b': !@condition) %>">
        Content
      </div>
    `

    assertNoOffenses(html)
  })

  test("allows complete separate elements in each branch", () => {
    const html = dedent`
      <% if @condition %>
        <div class="a" data-foo="bar">Content</div>
      <% else %>
        <div class="b" data-baz="qux">Content</div>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("allows void elements in conditionals", () => {
    const html = dedent`
      <% if @large %>
        <img src="photo.jpg" width="800" height="600">
      <% else %>
        <img src="photo.jpg" width="400" height="300">
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("allows normal if statements wrapping complete elements", () => {
    const html = dedent`
      <% if true %>
        <div>Text</div>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("allows regular HTML elements", () => {
    const html = dedent`
      <div class="container">
        <p>Content</p>
      </div>
    `

    assertNoOffenses(html)
  })

  test("reports conditional open tag with if/else varying class", () => {
    const html = dedent`
      <% if @condition %>
        <div class="a">
      <% else %>
        <div class="b">
      <% end %>
        Content
      </div>
    `

    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<div>` element.")
    assertOffenses(html)
  })

  test("reports conditional open tag with button", () => {
    const html = dedent`
      <% if @with_icon %>
        <button class="btn btn-icon" aria-label="Action">
      <% else %>
        <button class="btn">
      <% end %>
        Click me
      </button>
    `

    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<button>` element.")
    assertOffenses(html)
  })

  test("reports conditional open tag with if/elsif/else", () => {
    const html = dedent`
      <% if @style == "a" %>
        <div class="a">
      <% elsif @style == "b" %>
        <div class="b">
      <% else %>
        <div class="c">
      <% end %>
        Content
      </div>
    `

    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<div>` element.")
    assertOffenses(html)
  })

  test("reports conditional open tag with unless", () => {
    const html = dedent`
      <% unless @plain %>
        <div class="fancy">
      <% else %>
        <div class="plain">
      <% end %>
        Content
      </div>
    `

    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<div>` element.")
    assertOffenses(html)
  })

  test("reports multiple conditional open tags", () => {
    const html = dedent`
      <% if @first %>
        <div class="a">
      <% else %>
        <div class="b">
      <% end %>
        Content
      </div>
      <% if @second %>
        <span class="x">
      <% else %>
        <span class="y">
      <% end %>
        More content
      </span>
    `

    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<div>` element.")
    expectOffense("Avoid using ERB conditionals to split the open and closing tag of `<span>` element.")
    assertOffenses(html)
  })
})
