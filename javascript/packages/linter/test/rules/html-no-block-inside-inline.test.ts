import dedent from "dedent"
import { describe, test } from "vitest"
import { HTMLNoBlockInsideInlineRule } from "../../src/rules/html-no-block-inside-inline.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(HTMLNoBlockInsideInlineRule)

describe("html-no-block-inside-inline", () => {
  test("passes for inline elements containing other inline elements", () => {
    expectNoOffenses(`<span>Hello <strong>World</strong></span>`)
  })

  test("passes for block elements containing block elements", () => {
    expectNoOffenses(`<div><p>Paragraph inside div (valid)</p></div>`)
  })

  test("fails for div inside span", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><div>Invalid block inside span</div></span>`)
  })

  test("fails for paragraph inside span", () => {
    expectError('Block-level element `<p>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><p>Paragraph inside span (invalid)</p></span>`)
  })

  test("fails for multiple block elements inside inline", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    expectError('Block-level element `<p>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><div>First</div><p>Second</p></span>`)
  })

  test("fails for block inside anchor tag", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<a>`.')
    assertOffenses(`<a href="#"><div>Link with div</div></a>`)
  })

  test("fails for heading inside strong", () => {
    expectError('Block-level element `<h1>` cannot be placed inside inline element `<strong>`.')
    assertOffenses(`<strong><h1>Heading in strong</h1></strong>`)
  })

  test("fails for section inside em", () => {
    expectError('Block-level element `<section>` cannot be placed inside inline element `<em>`.')
    assertOffenses(`<em><section>Section in em</section></em>`)
  })

  test("passes for nested inline elements", () => {
    expectNoOffenses(`<span><a href="#"><em><strong>Valid nesting</strong></em></a></span>`)
  })

  test("fails for deeply nested block in inline", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<strong>`.')
    assertOffenses(`<span><em><strong><div>Deeply nested div</div></strong></em></span>`)
  })

  test("passes for inline elements with text and inline children", () => {
    expectNoOffenses(`<span>Text before <code>code</code> text after</span>`)
  })

  test("passes for SVG inside inline elements", () => {
    expectNoOffenses(`
      <button><svg><a><g><path d="M0 0h1v1z"></path></g></a></svg></button>
      <span><svg><circle cx="1" cy="1" r="1"></circle></svg></span>
      <label><svg><title>Icon</title></svg> Label</label>
    `)
  })

  test("still fails for block elements after SVG inside inline elements", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><svg><path></path></svg><div>Invalid block</div></span>`)
  })

  test.each(["foreignObject", "desc", "title"])("resumes HTML checks inside SVG %s integration points", integrationPoint => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<svg><${integrationPoint}><span><div>Invalid block</div></span></${integrationPoint}></svg>`)
  })

  test("passes for MathML inside inline elements", () => {
    expectNoOffenses(`<span><math><mfrac><mi>a</mi><mi>b</mi></mfrac></math></span>`)
  })

  test("passes for an HTML element directly inside of MathML", () => {
    expectNoOffenses(`<math><annotation-xml><span><div>Annotation</div></span></annotation-xml></math>`)
  })

  test("still fails for block elements after MathML inside inline elements", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><math><mi>x</mi></math><div>Invalid block</div></span>`)
  })

  test("resumes HTML checks inside of a MathML text element", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<math><mtext><span><div>Invalid block</div></span></mtext></math>`)
  })

  test("resumes HTML checks inside of an annotation with HTML", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<math><annotation-xml encoding="text/html"><span><div>Invalid block</div></span></annotation-xml></math>`)
  })

  test("resumes HTML checks inside of a conditional annotation with HTML", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(dedent`
      <math>
        <% if wrapped %><annotation-xml encoding="text/html"><% end %>
          <span><div>Invalid block</div></span>
        <% if wrapped %></annotation-xml><% end %>
      </math>
    `)
  })

  test("resumes HTML checks inside of an annotation with HTML that has a conditional open tag", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(dedent`
      <math>
        <% if wide %><annotation-xml encoding="text/html" class="wide"><% else %><annotation-xml encoding="text/html"><% end %>
          <span><div>Invalid block</div></span>
        </annotation-xml>
      </math>
    `)
  })

  test("passes inside of an annotation that only has HTML in one branch of its open tag", () => {
    expectNoOffenses(dedent`
      <math>
        <% if html %><annotation-xml encoding="text/html"><% else %><annotation-xml><% end %>
          <span><div>Annotation</div></span>
        </annotation-xml>
      </math>
    `)
  })

  test("passes for SVG elements inside of a conditional SVG element", () => {
    expectNoOffenses(`<span><% if icon %><svg><% end %><a><path d="M0 0h1v1z"></path></a><% if icon %></svg><% end %></span>`)
  })

  test("passes for SVG elements inside of an SVG element with a conditional open tag", () => {
    expectNoOffenses(`<% if large %><svg class="large"><% else %><svg><% end %><a><path d="M0 0h1v1z"></path></a></svg>`)
  })

  test("still fails for block elements before a conditional SVG open tag inside inline elements", () => {
    expectError('Block-level element `<hr>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><% if divided %><hr><svg><% else %><svg><% end %><path></path></svg></span>`)
  })

  test("passes for SVG elements after a conditional SVG open tag inside inline elements", () => {
    expectNoOffenses(`<span><% if icon %><svg><% if filled? %><path></path><% end %><% else %><svg><% end %><path></path></svg></span>`)
  })

  test("still fails for block elements after a conditional SVG element inside inline elements", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><% if icon %><svg><% end %><path></path><% if icon %></svg><% end %><div>Invalid block</div></span>`)
  })

  test("does not carry an outer inline constraint into SVG integration points", () => {
    expectNoOffenses(`<span><svg><foreignObject><div>Valid HTML inside SVG</div></foreignObject></svg></span>`)
  })

  test("fails for list inside inline element", () => {
    expectError('Block-level element `<ul>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><ul><li>Item</li></ul></span>`)
  })

  test("fails for details, dialog, menu and search inside inline element", () => {
    expectError('Block-level element `<details>` cannot be placed inside inline element `<span>`.')
    expectError('Block-level element `<dialog>` cannot be placed inside inline element `<span>`.')
    expectError('Block-level element `<menu>` cannot be placed inside inline element `<span>`.')
    expectError('Block-level element `<search>` cannot be placed inside inline element `<span>`.')

    assertOffenses(`<span><details></details><dialog></dialog><menu></menu><search></search></span>`)
  })

  test("fails for list items directly inside inline element", () => {
    expectError('Block-level element `<li>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><li>Item</li></span>`)
  })

  test("passes for canvas, noscript and video inside inline element", () => {
    expectNoOffenses(`<span><canvas></canvas><noscript></noscript><video src="/intro.mp4"></video></span>`)
  })

  test("handles ERB templates correctly", () => {
    expectNoOffenses(`<span><%= render partial: "some/partial" %></span>`)
  })

  test("fails for form inside button", () => {
    expectError('Block-level element `<form>` cannot be placed inside inline element `<button>`.')
    assertOffenses(`<button><form action="/submit">Submit</form></button>`)
  })

  test("fails for table inside label", () => {
    expectError('Block-level element `<table>` cannot be placed inside inline element `<label>`.')
    assertOffenses(`<label><table><tr><td>Cell</td></tr></table></label>`)
  })

  test("fails for custom elements inside inline elements", () => {
    expectError('Unknown element `<my-component>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><my-component>Custom content</my-component></span>`)
  })

  test("passes for block elements inside custom elements", () => {
    expectNoOffenses(`<my-inline-component><div>Block inside custom</div></my-inline-component>`)
  })

  test("fails for custom elements with various naming patterns inside inline", () => {
    expectError('Unknown element `<x-button>` cannot be placed inside inline element `<span>`.')
    expectError('Unknown element `<app-icon>` cannot be placed inside inline element `<span>`.')
    expectError('Unknown element `<my-very-long-component-name>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`
      <span>
        <x-button>Click me</x-button>
        <app-icon></app-icon>
        <my-very-long-component-name>Content</my-very-long-component-name>
      </span>
    `)
  })

  test("still fails for standard block elements after custom elements", () => {
    expectError('Unknown element `<my-component>` cannot be placed inside inline element `<span>`.')
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><my-component>Custom</my-component><div>Block div</div></span>`)
  })

  test("fails for nested custom elements inside inline", () => {
    expectError('Unknown element `<outer-component>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><outer-component><inner-component><div>Content</div></inner-component></outer-component></span>`)
  })

  test("fails for single-word custom elements inside inline", () => {
    expectError('Unknown element `<customtag>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><customtag><div>Block inside unknown element</div></customtag></span>`)
  })

  test("fails for unknown elements inside inline but allows content inside unknown elements", () => {
    expectError('Unknown element `<unknownelement>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><unknownelement><randomtag><div>Block content</div></randomtag></unknownelement></span>`)
  })

  test("passes for custom elements at top level", () => {
    expectNoOffenses(`<my-component><div>Block inside custom</div></my-component>`)
  })

  test("fails for inline element containg erb node containing block node", () => {
    expectError('Block-level element `<div>` cannot be placed inside inline element `<span>`.')
    assertOffenses(`<span><% if true %><div>Not allowed</div><% end %></span>`)
  })
})
