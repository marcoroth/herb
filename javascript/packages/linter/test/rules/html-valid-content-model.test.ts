import dedent from "dedent"

import { describe, expect, test, vi } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { HTMLElementNode } from "@herb-tools/core"

import { HTMLValidContentModelRule } from "../../src/rules/html-valid-content-model.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(
  HTMLValidContentModelRule,
)

describe("html-valid-content-model", () => {
  test("passes for phrasing elements containing other phrasing elements", () => {
    expectNoOffenses(`<span>Hello <strong>World</strong></span>`)
  })

  test("passes for flow elements containing flow elements", () => {
    expectNoOffenses(`<div><p>Paragraph inside div (valid)</p></div>`)
  })

  test("fails for div inside span", () => {
    expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    assertOffenses(`<span><div>Invalid flow content inside span</div></span>`)
  })

  test("fails for paragraph inside span", () => {
    expectError("Element `<p>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<p>` to a `<span>`.")
    assertOffenses(`<span><p>Paragraph inside span (invalid)</p></span>`)
  })

  test("fails for multiple flow elements inside phrasing", () => {
    expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    expectError("Element `<p>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<p>` to a `<span>`.")
    assertOffenses(`<span><div>First</div><p>Second</p></span>`)
  })

  test("fails for flow inside anchor tag with span parent", () => {
    expectError("Element `<div>` cannot be placed inside element `<a>`. Here, `<a>` allows the same content as `<span>`, which only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    assertOffenses(`<span><a href="#"><div>Link with div</div></a></span>`)
  })

  test("passes for flow inside anchor tag with div parent", () => {
    expectNoOffenses(`<div><a href="#"><div>Link with div</div></a></div>`)
  })

  test("passes for flow inside anchor tag with no parent", () => {
    expectNoOffenses(`<a href="#"><div>Link with div</div></a>`)
  })

  test("fails for heading inside strong", () => {
    expectError("Element `<h1>` cannot be placed inside element `<strong>`. `<strong>` only allows phrasing content.")
    assertOffenses(`<strong><h1>Heading in strong</h1></strong>`)
  })

  test("fails for section inside em", () => {
    expectError("Element `<section>` cannot be placed inside element `<em>`. `<em>` only allows phrasing content.")
    assertOffenses(`<em><section>Section in em</section></em>`)
  })

  test("passes for nested phrasing elements", () => {
    expectNoOffenses(
      `<span><a href="#"><em><strong>Valid nesting</strong></em></a></span>`,
    )
  })

  test("fails for deeply nested flow in inline", () => {
    expectError("Element `<div>` cannot be placed inside element `<strong>`. `<strong>` only allows phrasing content. Change the inner `<div>` to a `<span>`.")
    assertOffenses(
      `<span><em><strong><div>Deeply nested div</div></strong></em></span>`,
    )
  })

  test("passes for phrasing elements with text and phrasing children", () => {
    expectNoOffenses(`<span>Text before <code>code</code> text after</span>`)
  })

  test("passes for list inside flow element", () => {
    expectNoOffenses(`<div><ul><li>Item</li></ul></div>`)
  })

  test("fails for list inside phrasing element", () => {
    expectError("Element `<ul>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
    assertOffenses(`<span><ul><li>Item</li></ul></span>`)
  })

  test("fails for details, dialog, menu and search inside phrasing element", () => {
    expectError("Element `<details>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
    expectError("Element `<dialog>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
    expectError("Element `<menu>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
    expectError("Element `<search>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
    assertOffenses(`<span><details></details><dialog></dialog><menu></menu><search></search></span>`)
  })

  test("fails for list items directly inside phrasing element", () => {
    expectError("Element `<li>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content.")
    assertOffenses(`<span><li>Item</li></span>`)
  })

  test("handles ERB templates correctly", () => {
    expectNoOffenses(`<span><%= render partial: "some/partial" %></span>`)
  })

  test("fails for form inside button", () => {
    expectError("Element `<form>` cannot be placed inside element `<button>`. `<button>` only allows phrasing content.")
    assertOffenses(`<button><form action="/submit">Submit</form></button>`)
  })

  test("fails for table inside label", () => {
    expectError("Element `<table>` cannot be placed inside element `<label>`. `<label>` only allows phrasing content.")
    assertOffenses(`<label><table><tr><td>Cell</td></tr></table></label>`)
  })

  test("passes for custom elements inside phrasing elements", () => {
    expectNoOffenses(`<span><my-component>Custom content</my-component></span>`)
  })

  test("passes for flow elements inside custom elements", () => {
    expectNoOffenses(
      `<my-inline-component><div>Flow inside custom</div></my-inline-component>`,
    )
  })

  test("passes for custom elements with various naming patterns inside phrasing", () => {
    expectNoOffenses(`
      <span>
        <x-button>Click me</x-button>
        <app-icon></app-icon>
        <my-very-long-component-name>Content</my-very-long-component-name>
      </span>
    `)
  })

  test("still fails for standard flow elements after custom elements", () => {
    expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    assertOffenses(
      `<span><my-component>Custom</my-component><div>Flow div</div></span>`,
    )
  })

  test("passes for nested custom elements inside phrasing", () => {
    expectNoOffenses(
      `<span><outer-component><inner-component><div>Content</div></inner-component></outer-component></span>`,
    )
  })

  test("passes for single-word custom elements inside phrasing", () => {
    expectNoOffenses(
      `<span><customtag><div>Flow inside unknown element</div></customtag></span>`,
    )
  })

  test("passes for unknown elements inside phrasing but allows content inside unknown elements", () => {
    expectNoOffenses(
      `<span><unknownelement><randomtag><div>Flow content</div></randomtag></unknownelement></span>`,
    )
  })

  test("passes for custom elements at top level", () => {
    expectNoOffenses(
      `<my-component><div>Flow inside custom</div></my-component>`,
    )
  })

  test("fails for phrasing element containg erb node containing flow node", () => {
    expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    assertOffenses(`<span><% if true %><div>Not allowed</div><% end %></span>`)
  })

  test("passes for dt and dd elements inside div with dl parent", () => {
    expectNoOffenses(`<dl><div><dt>dt</dt><dd>dd</dd></div></dl>`)
  })

  test("fails for p element inside div with dl parent", () => {
    expectError("Element `<p>` cannot be placed inside element `<div>`. Inside `<dl>`, `<div>` only allows `<dt>`, `<dd>` and script-supporting content. Put the `<p>` inside a `<dt>` or a `<dd>`.")
    assertOffenses(`<dl><div><p>invalid</p></div></dl>`)
  })

  test("passes for span element inside div with option ancestor", () => {
    expectNoOffenses(
      `<select><option><div><span>valid</span></div></option></select>`,
    )
  })

  test("fails for p element inside div with option ancestor", () => {
    expectError("Element `<p>` cannot be placed inside element `<div>`. Here, `<div>` allows the same content as `<option>`, which only allows `<div>` and phrasing content. Change the inner `<p>` to a `<span>`.")
    assertOffenses(`<select><option><div><p>valid</p></div></option></select>`)
  })

  test("passes for div element inside div with optgroup ancestor", () => {
    expectNoOffenses(
      `<select><optgroup><div><div><option>invalid</option></div></div></optgroup></select>`,
    )
  })

  test("fails for span element inside div with optgroup ancestor", () => {
    expectError("Element `<span>` cannot be placed inside element `<div>`. Here, `<div>` allows the same content as `<optgroup>`, which only allows `<legend>`, `<option>`, `<noscript>`, `<div>` and script-supporting content.")
    assertOffenses(
      `<select><optgroup><div><span>invalid</span></div></optgroup></select>`,
    )
  })

  test("passes for div element inside div with select ancestor", () => {
    expectNoOffenses(
      `<select><div><div><option>invalid</option></div></div></select>`,
    )
  })

  test("fails for span element inside div with select ancestor", () => {
    expectError("Element `<span>` cannot be placed inside element `<div>`. Here, `<div>` allows the same content as `<select>`, which only allows `<button>`, `<option>`, `<optgroup>`, `<hr>`, `<noscript>`, `<div>` and script-supporting content.")
    assertOffenses(`<select><div><span>invalid</span></div></select>`)
  })

  test("passes for span element inside button (#186)", () => {
    expectNoOffenses(
      `<button><span>Button Text</span></button>`,
    )
  })

  test("fails for h1 element inside button (#186)", () => {
    expectError("Element `<h1>` cannot be placed inside element `<button>`. `<button>` only allows phrasing content. To keep the heading, put the `<button>` inside the `<h1>`.")
    assertOffenses(`<button><h1>Some Text</h1></button>`)
  })

  test("passes for custom element inside button (#260)", () => {
    expectNoOffenses(
      `<button><my-icon-component name="herb"></my-icon-component></button>`,
    )
  })

  test("passes for svg element inside button (#291)", () => {
    expectNoOffenses(`
      <div class="absolute left-full top-0 flex w-16 justify-center pt-5">
        <button type="button" class="-m-2.5 p-2.5">
          <span class="sr-only">Close sidebar</span>
          <svg class="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    `)
  })

  test("passes for div element inside tag.div block", () => {
    expectNoOffenses(`<%= tag.div do %><div>inside tag.p</div><% end %>`)
  })

  test("fails for div element inside tag.p block", () => {
    expectError("Element `<div>` cannot be placed inside element `<p>`. `<p>` only allows phrasing content. Browsers close the `<p>` when the `<div>` starts. Change the outer `<p>` to a `<div>`, or the inner `<div>` to a `<span>`.")
    assertOffenses(`<%= tag.p do %><div>inside tag.p</div><% end %>`)
  })

  test("fails for div element inside nesting tag blocks and elements", () => {
    expectError("Element `<header>` cannot be placed inside element `<p>`. `<p>` only allows phrasing content. Browsers close the `<p>` when the `<header>` starts. Move the `<header>` out of the `<p>`, or change the outer `<p>` to a `<div>`.")
    expectError("Element `<footer>` cannot be placed inside element `<p>`. `<p>` only allows phrasing content. Browsers close the `<p>` when the `<footer>` starts. Move the `<footer>` out of the `<p>`, or change the outer `<p>` to a `<div>`.")
    assertOffenses(`
      <%= tag.section do %>
        <div>
          <%= tag.p do %>
            <header>inside tag.p</header>
            <%= tag.footer %>
          <% end %>
        </div>
      <% end %>
    `)
  })

  test("reports the tag name of the misplaced element", () => {
    expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.", [2, 3])

    assertOffenses(dedent`
      <SPAN>
        <DIV>Invalid</DIV>
      </SPAN>
    `)
  })

  describe("elements that only allow certain children", () => {
    test("passes for the children they allow", () => {
      expectNoOffenses(dedent`
        <ul>
          <% @items.each do |item| %>
            <li><%= item %></li>
          <% end %>
          <template></template>
        </ul>
      `)

      expectNoOffenses(dedent`
        <table>
          <caption>Totals</caption>
          <colgroup><col></colgroup>
          <thead><tr><th>Name</th></tr></thead>
          <tbody><tr><td><div>Value</div></td></tr></tbody>
        </table>
      `)
    })

    test("fails for other children", () => {
      expectError("Element `<div>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<div>` inside an `<li>`.")
      assertOffenses(`<ul><div>Item</div></ul>`)

      expectError("Element `<th>` cannot be placed inside element `<thead>`. `<thead>` only allows `<tr>` and script-supporting content. Add a `<tr>` around the cells of the row.")
      assertOffenses(`<table><thead><th>Name</th></thead></table>`)

      expectError("Element `<span>` cannot be placed inside element `<rp>`. `<rp>` only allows text.")
      assertOffenses(`<ruby>漢<rp><span>(</span></rp><rt>kan</rt></ruby>`)
    })

    test("passes for select, optgroup and option elements (#248, #255, #272)", () => {
      expectNoOffenses(dedent`
        <select>
          <option value="">Select a snippet</option>
          <optgroup label="Debug">
            <% @snippets.each do |snippet| %>
              <option value="<%= snippet.code %>"><%= snippet.name %></option>
            <% end %>
          </optgroup>
        </select>
      `)
    })
  })

  describe("transparent content", () => {
    test("fails for content that an ancestor behind several transparent elements doesn't allow", () => {
      expectError("Element `<div>` cannot be placed inside element `<a>`. Here, `<a>` allows the same content as `<span>`, which only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<span><ins><a href="#"><div>Invalid</div></a></ins></span>`)
    })

    test("passes inside an unknown element", () => {
      expectNoOffenses(`<span><customtag><a href="#"><div>Content</div></a></customtag></span>`)
    })

    test("passes for the children of a media element and its fallback content", () => {
      expectNoOffenses(dedent`
        <div>
          <video>
            <source src="movie.webm">
            <track src="captions.vtt">
            <p>Your browser doesn't support videos. <a href="/movie.mp4">Download it</a></p>
          </video>
        </div>
      `)
    })

    test("fails for fallback content that the parent of a media element doesn't allow", () => {
      expectError("Element `<p>` cannot be placed inside element `<video>`. Here, `<video>` allows the same content as `<span>`, which only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<p>` to a `<span>`.")
      assertOffenses(`<span><video><p>Fallback</p></video></span>`)
    })

    test("reports a misplaced transparent element without its content", () => {
      expectError("Element `<a>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<a>` inside an `<li>`.")
      assertOffenses(`<ul><a href="#"><i></i> <span>Download</span></a></ul>`)
    })
  })

  describe("content that depends on the surrounding elements", () => {
    test("passes for a heading inside a legend in a fieldset", () => {
      expectNoOffenses(`<fieldset><legend><h2>Address</h2></legend></fieldset>`)
    })

    test("fails for a heading inside a legend in an optgroup", () => {
      expectError("Element `<h2>` cannot be placed inside element `<legend>`. Inside `<optgroup>`, `<legend>` only allows phrasing content.")
      assertOffenses(`<select><optgroup><legend><h2>Address</h2></legend></optgroup></select>`)
    })

    test("names the ancestor that the content depends on", () => {
      expectError("Element `<b>` cannot be placed inside element `<option>`. Inside `<datalist>`, `<option>` only allows text.")
      assertOffenses(`<datalist><x-group><option><b>Name</b></option></x-group></datalist>`)
    })
  })

  describe("unknown parents", () => {
    test("passes for elements without a parent", () => {
      expectNoOffenses(`<li>Item</li>`, { fileName: "app/views/items/_item.html.erb" })
      expectNoOffenses(`<tr><td>Cell</td></tr>`, { fileName: "app/views/items/_row.html.erb" })
      expectNoOffenses(`<a href="#"><li>Item</li></a>`, { fileName: "app/views/items/_link.html.erb" })
    })

    test("passes for content that the element allows in some places", () => {
      expectNoOffenses(`<div><dt>Name</dt><dd>Value</dd></div>`, { fileName: "app/views/items/_entry.html.erb" })
      expectNoOffenses(`<div><option>Name</option></div>`, { fileName: "app/views/items/_options.html.erb" })
      expectNoOffenses(`<section><x-list><div><dt>Name</dt></div></x-list></section>`)
    })

    test("fails for content that the element doesn't allow anywhere", () => {
      expectError("Element `<li>` cannot be placed inside element `<div>`. `<div>` only allows flow content.")
      assertOffenses(`<div><li>Item</li></div>`, { fileName: "app/views/items/_item.html.erb" })
    })

    test("fails for content that isn't allowed in a complete document", () => {
      expectError("Element `<dt>` cannot be placed inside element `<div>`. `<div>` only allows flow content.")
      expectError("Element `<option>` cannot be placed inside element `<div>`. `<div>` only allows flow content.")

      assertOffenses(dedent`
        <html>
          <body>
            <div>
              <dt>Name</dt>
              <option>Name</option>
            </div>
          </body>
        </html>
      `)
    })
  })

  describe("content that is forbidden at any depth", () => {
    test("fails for interactive content inside buttons and links", () => {
      expectError("Element `<select>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><span><select></select></span></button>`)

      expectError("Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth. Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button.")
      assertOffenses(`<a href="#"><div><button>Open</button></div></a>`)
    })

    test("fails for elements that are forbidden by name or category", () => {
      expectError("Element `<label>` cannot be placed inside element `<label>`. `<label>` cannot contain `<label>` elements at any depth.")
      assertOffenses(`<label><span><label>Name</label></span></label>`)

      expectError("Element `<header>` cannot be placed inside element `<footer>`. `<footer>` cannot contain `<header>` elements at any depth.")
      assertOffenses(`<footer><section><header>Help</header></section></footer>`)

      expectError("Element `<h2>` cannot be placed inside element `<th>`. `<th>` cannot contain heading content at any depth.")
      assertOffenses(`<table><tr><th><div><h2>Name</h2></div></th></tr></table>`)
    })

    test("names the element when its category depends on attributes", () => {
      expectError("Element `<object>` cannot be placed inside element `<option>`. `<option>` cannot contain `<object>` elements at any depth.")
      assertOffenses(`<html><body><select><option><object data="movie.swf"></object></option></select></body></html>`)
    })

    test("fails for elements that are interactive because of an attribute", () => {
      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses(`<button><a href="/cart">Cart</a></button>`)

      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><input type="text"></button>`)

      expectError("Element `<input>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth.")
      assertOffenses(`<a href="/cart"><input></a>`)

      expectError("Element `<img usemap>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth.")
      assertOffenses(`<a href="/map"><img src="map.png" alt="Map" usemap="#map"></a>`)

      expectError("Element `<video controls>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth.")
      assertOffenses(`<a href="/movie"><video src="movie.mp4" controls></video></a>`)

      expectError("Element `<audio controls>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><audio src="song.mp3" controls></audio></button>`)

      expectError("Element `<a href>` cannot be placed inside element `<option>`. `<option>` cannot contain interactive content at any depth.")
      assertOffenses(`<html><body><select><option><a href="/cart">Cart</a></option></select></body></html>`)
    })

    test("passes for elements that are only interactive with certain attributes", () => {
      expectNoOffenses(`<button><input type="hidden" name="id"></button>`)
      expectNoOffenses(`<button><input type="HIDDEN" name="id"></button>`)
      expectNoOffenses(`<button><a>Placeholder</a></button>`)
      expectNoOffenses(`<a href="#"><img src="photo.jpg" alt="Photo"></a>`)
      expectNoOffenses(`<a href="#"><video src="movie.mp4"></video></a>`)
      expectNoOffenses(`<a href="#"><audio src="song.mp3"></audio></a>`)
    })

    test("fails for elements with a tabindex", () => {
      expectError("Element `<span tabindex>` cannot be placed inside element `<a>`. `<a>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<a href="/cart"><span tabindex="0">Cart</span></a>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<button><b><span tabindex="-1">Save</span></b></button>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<option>`. `<option>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<html><body><select><option><span tabindex="0">One</span></option></select></body></html>`)

      expectError("Element `<x-icon tabindex>` cannot be placed inside element `<a>`. `<a>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<a href="/cart"><x-icon tabindex="0"></x-icon></a>`)

      expectError("Element `<svg tabindex>` cannot be placed inside element `<a>`. `<a>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<a href="/cart"><svg tabindex="0"></svg></a>`)

      expectError("Element `<g tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<button><svg><g tabindex="0"></g></svg></button>`)
    })

    test("reports an interactive element with a tabindex once", () => {
      expectError("Element `<select>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><select tabindex="0"></select></button>`)
    })

    test("passes for a tabindex outside of links and buttons", () => {
      expectNoOffenses(`<div tabindex="0"><span tabindex="-1">Title</span></div>`)
      expectNoOffenses(`<a href="/cart" tabindex="-1">Cart</a>`)
      expectNoOffenses(`<label><span tabindex="0">Name</span></label>`)
    })

    test("passes when the decisive attribute is dynamic or conditional", () => {
      expectNoOffenses(`<button><input type="<%= type %>"></button>`)
      expectNoOffenses(`<button><input <%= attributes %>></button>`)
      expectNoOffenses(`<button><input <%= name %>="hidden"></button>`)
      expectNoOffenses(`<button><input <% if hidden? %>type="hidden"<% end %>></button>`)
      expectNoOffenses(`<button><a <% if url %>href="<%= url %>"<% end %>>Cart</a></button>`)
      expectNoOffenses(`<a href="/cart"><span <% if focusable? %>tabindex="0"<% end %>>Cart</span></a>`)
    })

    test("fails when the attribute is present with a dynamic value", () => {
      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses(`<button><a href="<%= cart_path %>">Cart</a></button>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<a>`. `<a>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<a href="/cart"><span tabindex="<%= index %>">Cart</span></a>`)
    })

    test("checks the attributes of Action View helpers", () => {
      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses(`<button><%= link_to "Cart", cart_path %></button>`)

      expectError("Element `<input>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth.")
      assertOffenses(`<a href="/cart"><%= tag.input type: "checkbox" %></a>`)

      expectError("Element `<video controls>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth.")
      assertOffenses(`<a href="/movie"><%= tag.video controls: true %></a>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<button><%= tag.span "Save", tabindex: 0 %></button>`)
    })

    test("fails when a helper option is an interpolated string", () => {
      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses('<button><%= tag.a "Cart", href: "#{url}" %></button>')

      expectError("Element `<span tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses('<button><%= tag.span "Save", tabindex: "#{index}" %></button>')

      expectError("Element `<img usemap>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses('<button><%= image_tag "map.png", usemap: "#{map}" %></button>')
    })

    test("passes when an interpolated string is only one of the possible values", () => {
      expectNoOffenses('<button><%= tag.a "Cart", href: ("#{url}" if url) %></button>')
      expectNoOffenses('<button><a <%= tag.attributes(href: url) %>>Cart</a></button>')
      expectNoOffenses('<button><%= tag.input type: "#{type}" %></button>')
    })

    test("passes when a later splat could replace the option of a helper", () => {
      expectNoOffenses(`<button><%= tag.input type: "text", **options %></button>`)
      expectNoOffenses(`<button><%= tag.a "Cart", href: "/cart", **options %></button>`)
      expectNoOffenses(`<button><%= tag.span "Save", tabindex: 0, **options %></button>`)
    })

    test("fails when a splat can't replace the option of a helper", () => {
      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><%= tag.input(**options, type: "text") %></button>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<button><%= tag.span "Save", **options, tabindex: 0 %></button>`)

      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses(`<button><%= link_to "Cart", "/cart", **options %></button>`)
    })

    test("fails when a splat only writes attributes with a prefix", () => {
      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><%= tag.input type: "text", data: { **data } %></button>`)

      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><%= tag.input(aria: { **aria }) %></button>`)

      expectError("Element `<a href>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth. Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button.")
      assertOffenses(`<button><%= tag.a "Cart", href: "/cart", data: { **data } %></button>`)

      expectError("Element `<span tabindex>` cannot be placed inside element `<button>`. `<button>` cannot contain elements with a `tabindex` attribute at any depth.")
      assertOffenses(`<button><%= tag.span "Save", tabindex: 0, aria: { **aria } %></button>`)
    })

    test("passes when an earlier attribute could decide the type of an input", () => {
      expectNoOffenses(`<button><input <%= attributes %> type="text"></button>`)
      expectNoOffenses(`<button><input <% if hidden? %>type="hidden"<% end %> type="text"></button>`)
    })

    test.fails("passes when the option name of a helper is dynamic", () => {
      expectNoOffenses(`<button><%= tag.input(name => "hidden") %></button>`)
    })

    test.fails("passes when a helper option interpolates a variable without braces", () => {
      expectNoOffenses('<button><%= tag.input type: "#@type" %></button>')
    })

    test("fails when dynamic attributes can't change the type of an input", () => {
      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><input type="text" <%= attributes %>></button>`)

      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><input <% if locked? %>disabled<% end %>></button>`)

      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><%= tag.input type: "text", disabled: locked? %></button>`)
    })

    test("decodes character references in the type of an input", () => {
      expectNoOffenses(`<button><input type="h&#105;dden"></button>`)

      expectError("Element `<input>` cannot be placed inside element `<button>`. `<button>` cannot contain interactive content at any depth.")
      assertOffenses(`<button><%= tag.input type: "h&#105;dden" %></button>`)
    })

    test("passes when a helper could leave the attribute out", () => {
      expectNoOffenses(`<button><%= tag.a "Cart", href: url %></button>`)
      expectNoOffenses(`<button><%= tag.a "Cart", href: nil %></button>`)
      expectNoOffenses(`<a href="/cart"><%= tag.span "Cart", tabindex: (0 if focusable?) %></a>`)
      expectNoOffenses(`<a href="/movie"><%= tag.video controls: controls? %></a>`)
      expectNoOffenses(`<button><%= tag.input(**options) %></button>`)
      expectNoOffenses(`<button><%= tag.input type: type %></button>`)
      expectNoOffenses(`<button><%= tag.input type: :hidden %></button>`)
    })

    test("checks the content of custom elements", () => {
      expectError("Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth. Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button.")
      assertOffenses(`<a href="#"><x-card><button>Open</button></x-card></a>`)
    })
  })

  describe("elements that aren't restricted", () => {
    test("passes for the content of a template", () => {
      expectNoOffenses(`<ul><template><div>Item</div></template></ul>`)
      expectNoOffenses(`<button><template><button>Close</button></template></button>`)
      expectNoOffenses(`<span><template><tr><td>Cell</td></tr></template></span>`)
    })

    test("passes for obsolete elements and their content", () => {
      expectNoOffenses(`<span><center><div>Centered</div></center></span>`)
      expectNoOffenses(`<ul><dir><li>Item</li></dir></ul>`)
    })

    test("passes for an unknown element with the name of an object property", () => {
      expectNoOffenses(`<span><constructor><div>Content</div></constructor></span>`)
    })
  })

  describe("SVG and MathML", () => {
    test("passes for SVG elements that share a name with an HTML element", () => {
      expectNoOffenses(`<h1><svg><title>Logo</title><a href="#"><text>Home</text></a><style></style></svg></h1>`)
      expectNoOffenses(`<a href="#"><svg><a href="#"><path d="M0 0"></path></a></svg></a>`)
      expectNoOffenses(`<svg><a href="#"><foreignObject><button>Open</button></foreignObject></a></svg>`)
    })

    test("passes for HTML inside an integration point", () => {
      expectNoOffenses(`<button><svg><foreignObject><div>Label</div></foreignObject></svg></button>`)
      expectNoOffenses(`<span><math><mtext><div>Label</div></mtext></math></span>`)
      expectNoOffenses(`<span><math><semantics><annotation-xml encoding="text/html"><div>Label</div></annotation-xml></semantics></math></span>`)
    })

    test("checks the HTML inside an integration point", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<svg><foreignObject><span><div>Label</div></span></foreignObject></svg>`)

      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<math><mtext><span><div>Label</div></span></mtext></math>`)

      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<math><semantics><annotation-xml encoding="application/xhtml+xml"><span><div>Label</div></span></annotation-xml></semantics></math>`)

      expectError("Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth. Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button.")
      assertOffenses(`<a href="#"><svg><foreignObject><button>Open</button></foreignObject></svg></a>`)
    })

    test.each(["desc", "title"])("checks the HTML inside an SVG <%s> element", integrationPoint => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<svg><${integrationPoint}><span><div>Label</div></span></${integrationPoint}></svg>`)
    })

    test("checks the elements after an SVG", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<span><svg><path d="M0 0"></path></svg><div>Label</div></span>`)
    })

    test("fails for an SVG that the parent doesn't allow", () => {
      expectError("Element `<svg>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<svg>` inside an `<li>`.")
      assertOffenses(`<ul><svg><path d="M0 0"></path></svg></ul>`)
    })
  })

  describe("ERB", () => {
    test("checks every branch of a conditional", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.", [2, 5])
      expectError("Element `<p>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<p>` to a `<span>`.", [4, 5])
      expectError("Element `<section>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.", [6, 5])

      assertOffenses(dedent`
        <span><% if admin? %>
            <div>Admin</div>
          <% elsif user? %>
            <p>User</p>
          <% else %>
            <section>Guest</section>
          <% end %>
        </span>
      `)
    })

    test("checks the content of a loop", () => {
      expectError("Element `<div>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<div>` inside an `<li>`.")

      assertOffenses(dedent`
        <ul>
          <% @items.each do |item| %>
            <div><%= item %></div>
          <% end %>
        </ul>
      `)
    })

    test("checks an element with a conditional open tag", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")

      assertOffenses(dedent`
        <% if active? %>
          <span class="active">
        <% else %>
          <span>
        <% end %>
          <div>Invalid</div>
        </span>
      `)
    })

    test("checks a conditional element and its content", () => {
      expectError("Element `<span>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<span>` inside an `<li>`.")
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the inner `<div>` to a `<span>`.")

      assertOffenses(dedent`
        <ul>
          <% if active? %><span><% end %>
            <div>Invalid</div>
          <% if active? %></span><% end %>
        </ul>
      `)
    })

    test("passes for the content of a block that could render a wrapper", () => {
      expectNoOffenses(`<ul><%= render ListComponent.new do %><div>Item</div><% end %></ul>`)
      expectNoOffenses(`<ul><% component.with_item do %><div>Item</div><% end %></ul>`)
      expectNoOffenses(`<div><%= wrap_in_list do %><div><dt>Name</dt></div><% end %></div>`)
      expectNoOffenses(`<html><body><%= styled_select do %><div><option>Name</option></div><% end %></body></html>`)
    })

    test("passes for content that renders somewhere else", () => {
      expectNoOffenses(`<button><% content_for :modal do %><button>Close</button><% end %></button>`)
      expectNoOffenses(`<button><%= content_for :modal do %><button>Close</button><% end %></button>`)
    })

    test("fails for forbidden content inside an output block", () => {
      expectError("Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth. Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button.")
      assertOffenses(`<a href="#"><%= render CardComponent.new do %><button>Open</button><% end %></a>`)
    })

    test("passes for helpers that don't render a child element", () => {
      expectNoOffenses(`<span title="<%= tag.div %>">Text</span>`)
      expectNoOffenses(`<span><!-- <%= tag.div %> --></span>`)
      expectNoOffenses(`<span><%= "tag.div" %></span>`)
      expectNoOffenses(`<script><%= tag.div %></script>`)
    })
  })

  describe("Action View helpers", () => {
    test("fails for elements from helpers", () => {
      expectError("Element `<div>` cannot be placed inside element `<p>`. `<p>` only allows phrasing content. Browsers close the `<p>` when the `<div>` starts. Change the outer `<p>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<p><%= content_tag :div, "Invalid" %></p>`)

      expectError("Element `<div>` cannot be placed inside element `<a>`. Here, `<a>` allows the same content as `<span>`, which only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<span><%= link_to "/" do %><div>Invalid</div><% end %></span>`)

      expectError("Element `<div>` cannot be placed inside element `<p>`. `<p>` only allows phrasing content. Browsers close the `<p>` when the `<div>` starts. Change the outer `<p>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<p><%= tag.div if active? %></p>`)
    })

    test.each([
      ["tag with an argument", `<span><%= tag.div "Invalid" %></span>`],
      ["tag with a block", `<span><%= tag.div do %>Invalid<% end %></span>`],
      ["tag as the parent", `<%= tag.span do %><div>Invalid</div><% end %>`],
      ["tag as the parent and the child", `<%= tag.span do %><%= tag.div "Invalid" %><% end %>`],
      ["content_tag with a string", `<span><%= content_tag "div", "Invalid" %></span>`],
      ["content_tag with an inline block", `<span><%= content_tag(:div) { "Invalid" } %></span>`],
      ["content_tag as the parent", `<%= content_tag :span, class: "badge" do %><div>Invalid</div><% end %>`],
      ["a ternary", `<span><%= active? ? tag.div("Invalid") : tag.b("Valid") %></span>`],
      ["a postfix condition", `<span><%= tag.div("Invalid") if active? %></span>`],
    ])("fails for a <div> inside a <span> from %s", (_name, source) => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(source)
    })

    test("fails for helpers inside elements that only allow certain children", () => {
      expectError("Element `<a>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<a>` inside an `<li>`.")
      assertOffenses(`<ul><%= link_to "Home", "/" %></ul>`)

      expectError("Element `<img>` cannot be placed inside element `<ul>`. `<ul>` only allows `<li>` and script-supporting content. Put the `<img>` inside an `<li>`.")
      assertOffenses(`<ul><%= image_tag "photo.png" %></ul>`)

      expectError("Element `<th>` cannot be placed inside element `<thead>`. `<thead>` only allows `<tr>` and script-supporting content. Add a `<tr>` around the cells of the row.")
      assertOffenses(`<%= tag.table do %><%= tag.thead do %><%= tag.th "Name" %><% end %><% end %>`)
    })

    test("fails for content that link_to forbids at any depth", () => {
      expectError("Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth. Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button.")
      assertOffenses(`<%= link_to "/" do %><span><%= tag.button "Save" %></span><% end %>`)
    })

    test("passes for valid nesting from helpers", () => {
      expectNoOffenses(`<%= tag.ul do %><%= tag.li "Item" %><% end %>`)
      expectNoOffenses(`<%= content_tag :ul do %><% @items.each do |item| %><%= content_tag :li, item.name %><% end %><% end %>`)
      expectNoOffenses(`<div><%= link_to "/" do %><div>Card</div><% end %></div>`)
      expectNoOffenses(`<button><%= image_tag "icon.png" %></button>`)
      expectNoOffenses(`<span><%= tag.br %></span>`)
      expectNoOffenses(`<ul><%= javascript_tag do %>start()<% end %></ul>`)
    })

    test("passes for helpers that render a custom element", () => {
      expectNoOffenses(`<span><%= turbo_frame_tag "card" do %><div>Card</div><% end %></span>`)
      expectNoOffenses(`<span><%= tag.my_card do %><div>Card</div><% end %></span>`)
    })

    test("passes for helpers without a known element", () => {
      expectNoOffenses(`<p><%= form_with url: "/" do |form| %><div>Name</div><% end %></p>`)
      expectNoOffenses(`<%= button_tag do %><h2>Save</h2><% end %>`)
      expectNoOffenses(`<%= label_tag :name do %><div>Name</div><% end %>`)
      expectNoOffenses(`<p><%= button_to "Save", "/" %></p>`)
      expectNoOffenses(`<span><%= content_tag(:b, content_tag(:div, "Nested call")) %></span>`)
    })

    test("checks elements inside the block of a helper without a known element", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      assertOffenses(`<%= form_with url: "/" do |form| %><span><div>Name</div></span><% end %>`)
    })

    test("passes for the content of a helper with a dynamic tag name", () => {
      expectNoOffenses(`<ul><%= content_tag wrapper do %><div>Item</div><% end %></ul>`)
    })
  })

  describe("offenses that other rules report", () => {
    test("leaves nested links to html-no-nested-links", () => {
      expectNoOffenses(`<a href="#"><div><a href="#">Nested</a></div></a>`)
    })

    test("leaves nested forms to html-no-nested-forms", () => {
      expectNoOffenses(`<form><div><form></form></div></form>`)
    })

    test("leaves the placement in the head and the body to html-head-only-elements and html-body-only-elements", () => {
      expectNoOffenses(dedent`
        <html>
          <head>
            <div>Content</div>
          </head>
          <body>
            <span><style></style></span>
            <ul><title>Title</title></ul>
          </body>
        </html>
      `)
    })
  })

  describe("reported cases", () => {
    test("passes for the valid examples (#164)", () => {
      expectNoOffenses(`<span>Hello <strong>World</strong></span>`)
      expectNoOffenses(`<div><p>Paragraph inside div (valid)</p></div>`)
    })

    test("fails for blocks inside a span (#164)", () => {
      expectError("Element `<div>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<div>` to a `<span>`.")
      expectError("Element `<p>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`, or the inner `<p>` to a `<span>`.")
      assertOffenses(dedent`
        <span>
          <div>Invalid block inside span</div>
        </span>

        <span>
          <p>Paragraph inside span (invalid)</p>
        </span>
      `)
    })

    test("passes for an option inside a select (#248)", () => {
      expectNoOffenses(dedent`
        <select>
          <option>Option 1</option>
        </select>
      `)
    })

    test("passes for a button with ERB output and an icon (#248)", () => {
      expectNoOffenses(dedent`
        <button
          data-menu-button
          class="flex items-center w-full"
          aria-label="<%= t('active_admin.toggle_section') %>"
        >
          <%= item.label(self) %>
          <svg class="ms-auto h-5 w-5 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fill-rule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10z" clip-rule="evenodd" />
          </svg>
        </button>
      `)
    })

    test("passes for options next to and inside an optgroup (#255)", () => {
      expectNoOffenses(dedent`
        <select data-action="editor#insertSnippet">
          <option value="">Select a snippet…</option>
          <optgroup label="Debug">
            <option value="console.log('');">Console Log</option>
            <option value="console.error('');">Console Error</option>
            <option value="debugger;">Debugger</option>
          </optgroup>
        </select>
      `)
    })

    test("passes for links around whole sections (#267)", () => {
      expectNoOffenses(dedent`
        <aside class="advertising">
          <h1>Advertising</h1>
          <a href="http://ad.example.com/?adid=1929&amp;pubid=1422">
            <section>
              <h1>Mellblomatic 9000!</h1>
              <p>Turn all your widgets into mellbloms!</p>
              <p>Only $9.99 plus shipping and handling.</p>
            </section>
          </a>
          <a href="http://ad.example.com/?adid=375&amp;pubid=1422">
            <section>
              <h1>The Mellblom Browser</h1>
              <p>Web browsing at the speed of light.</p>
              <p>No other browser goes faster!</p>
            </section>
          </a>
        </aside>
      `)
    })

    test.each(["button", "span", "label", "a"])("passes for an SVG inside <%s> (#267, #291)", (tagName) => {
      expectNoOffenses(`<div><${tagName}><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"></path></svg></${tagName}></div>`)
    })

    test("passes for options inside a loop with other statements (#272)", () => {
      expectNoOffenses(dedent`
        <select id="my_property_combobox_<%=pc.id%>" name="property_combobox-<%=pc.id%>[]">
          <% pc.property_combobox_options.each do |pco| %>
            <% selected = pc.property_list_values.where(user_property_group:).first&.values&.include?(pco.id) %>
            <option value="<%= pco.id %>">
              <%= pco.label %>
            </option>
          <% end %>
        </select>
      `)
    })

    test("passes for the valid examples (#2779)", () => {
      expectNoOffenses(dedent`
        <h1>
          <button type="button">Giving Statements</button>
        </h1>

        <button type="button">
          <span>Search</span>
          <svg aria-hidden="true">…</svg>
        </button>

        <a href="/x"><div>Valid: &lt;a&gt; is transparent inside a flow parent</div></a>
      `)
    })

    test("fails for the invalid examples (#2779)", () => {
      expectError("Element `<h1>` cannot be placed inside element `<button>`. `<button>` only allows phrasing content. To keep the heading, put the `<button>` inside the `<h1>`.")
      expectError("Element `<div>` cannot be placed inside element `<button>`. `<button>` only allows phrasing content. Change the inner `<div>` to a `<span>`.")
      expectError("Element `<h1>` cannot be placed inside element `<span>`. `<span>` only allows phrasing content. Change the outer `<span>` to a `<div>`.")
      assertOffenses(dedent`
        <button type="button">
          <h1 class="text-4xl"><%= title %></h1>
          <svg>…</svg>
        </button>

        <button><div>Block content in a button</div></button>

        <span><h1>Heading inside a span</h1></span>
      `)
    })
  })

  describe("edge cases", () => {
    test("passes for a transparent element inside an unknown element", () => {
      expectNoOffenses(`<span><customtag><a><div>content</div></a></customtag></span>`)
    })

    test("passes for a string that looks like a helper", () => {
      expectNoOffenses(`<span><%= "tag.div" %></span>`)
    })

    test("passes for a helper inside an attribute value", () => {
      expectNoOffenses(`<span title="<%= tag.div %>">text</span>`)
    })

    test("fails for an element inside an element that only allows text", () => {
      expectError("Element `<span>` cannot be placed inside element `<rp>`. `<rp>` only allows text.")
      assertOffenses(`<ruby>漢<rp><span>(</span></rp><rt>kan</rt><rp>)</rp></ruby>`)
    })
  })

  describe("suggestions", () => {
    const disallowed = (child: string, parent: string) => `Element \`<${child}>\` cannot be placed inside element \`<${parent}>\`.`
    const phrasing = (child: string, parent: string) => `${disallowed(child, parent)} \`<${parent}>\` only allows phrasing content.`
    const listItems = (child: string, parent: string) => `${disallowed(child, parent)} \`<${parent}>\` only allows \`<li>\` and script-supporting content.`
    const tableRows = (child: string, parent: string) => `${disallowed(child, parent)} \`<${parent}>\` only allows \`<tr>\` and script-supporting content.`

    const descriptions = (child: string, parent: string) => `${disallowed(child, parent)} \`<${parent}>\` only allows \`<dt>\`, \`<dd>\`, \`<div>\` and script-supporting content.`

    test.each([
      [
        "a block inside a span",
        `<span><div>Title</div></span>`,
        `${phrasing("div", "span")} Change the outer \`<span>\` to a \`<div>\`, or the inner \`<div>\` to a \`<span>\`.`,
        [`<div><div>Title</div></div>`, `<span><span>Title</span></span>`],
      ],
      [
        "a block inside a paragraph",
        `<p><div>Title</div></p>`,
        `${phrasing("div", "p")} Browsers close the \`<p>\` when the \`<div>\` starts. Change the outer \`<p>\` to a \`<div>\`, or the inner \`<div>\` to a \`<span>\`.`,
        [`<div><div>Title</div></div>`, `<p><span>Title</span></p>`],
      ],
      [
        "a list inside a paragraph",
        `<p>Steps<ul><li>One</li></ul></p>`,
        `${phrasing("ul", "p")} Browsers close the \`<p>\` when the \`<ul>\` starts. Move the \`<ul>\` out of the \`<p>\`, or change the outer \`<p>\` to a \`<div>\`.`,
        [`<p>Steps</p><ul><li>One</li></ul>`, `<div>Steps<ul><li>One</li></ul></div>`],
      ],
      [
        "a block inside a span that has to stay a span",
        `<button><span><div>Save</div></span></button>`,
        `${phrasing("div", "span")} Change the inner \`<div>\` to a \`<span>\`.`,
        [`<button><span><span>Save</span></span></button>`],
      ],
      [
        "a block with other blocks inside a label",
        `<label><div><span>Name</span><p>Help</p></div></label>`,
        `${phrasing("div", "label")} Change the inner \`<div>\` and every \`<p>\` inside it to a \`<span>\`.`,
        [`<label><span><span>Name</span><span>Help</span></span></label>`],
      ],
      [
        "a block with a list inside a span",
        `<span><div><ul><li>One</li></ul></div></span>`,
        `${phrasing("div", "span")} Change the outer \`<span>\` to a \`<div>\`.`,
        [`<div><div><ul><li>One</li></ul></div></div>`],
      ],
      [
        "a block inside a link inside a span",
        `<span><a href="/"><div>Title</div></a></span>`,
        `${disallowed("div", "a")} Here, \`<a>\` allows the same content as \`<span>\`, which only allows phrasing content. Change the outer \`<span>\` to a \`<div>\`, or the inner \`<div>\` to a \`<span>\`.`,
        [`<div><a href="/"><div>Title</div></a></div>`, `<span><a href="/"><span>Title</span></a></span>`],
      ],
      [
        "a list inside a heading",
        `<h2>Steps<ul><li>One</li></ul></h2>`,
        `${phrasing("ul", "h2")} Move the \`<ul>\` out of the \`<h2>\`.`,
        [`<h2>Steps</h2><ul><li>One</li></ul>`],
      ],
      [
        "a heading inside a button",
        `<button><h2>Shipping</h2></button>`,
        `${phrasing("h2", "button")} To keep the heading, put the \`<button>\` inside the \`<h2>\`.`,
        [`<h2><button>Shipping</button></h2>`],
      ],
      [
        "a button inside a link",
        `<a href="/cart"><button>Checkout</button></a>`,
        `${disallowed("button", "a")} \`<a>\` cannot contain interactive content at any depth. Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`,
        [`<a href="/cart">Cart</a><button>Checkout</button>`, `<a href="/cart" class="button">Checkout</a>`],
      ],
      [
        "a link inside a button",
        `<button><a href="/cart">Cart</a></button>`,
        `${disallowed("a href", "button")} \`<button>\` cannot contain interactive content at any depth. Move the \`<a>\` out of the \`<button>\`, or remove the \`<button>\` and style the \`<a>\` like a button.`,
        [`<button>Save</button><a href="/cart">Cart</a>`, `<a href="/cart" class="button">Cart</a>`],
      ],
      [
        "an element directly inside a list",
        `<ul><a href="/">Home</a></ul>`,
        `${listItems("a", "ul")} Put the \`<a>\` inside an \`<li>\`.`,
        [`<ul><li><a href="/">Home</a></li></ul>`],
      ],
      [
        "a link around a list item",
        `<ul><a href="/"><li>Home</li></a></ul>`,
        `${listItems("a", "ul")} Put the \`<a>\` inside the \`<li>\` instead of around it.`,
        [`<ul><li><a href="/">Home</a></li></ul>`],
      ],
      [
        "a wrapper around list items",
        `<ul><div><% @items.each do |item| %><li><%= item %></li><% end %></div></ul>`,
        `${listItems("div", "ul")} Remove the inner \`<div>\`, so that each \`<li>\` is directly inside the outer \`<ul>\`.`,
        [`<ul><% @items.each do |item| %><li><%= item %></li><% end %></ul>`],
      ],
      [
        "a wrapper around a nested list",
        `<ul><div><ul><li>Nested</li></ul></div></ul>`,
        `${listItems("div", "ul")} Put the \`<div>\` inside an \`<li>\`.`,
        [`<ul><li><div><ul><li>Nested</li></ul></div></li></ul>`],
      ],
      [
        "a list directly inside a list",
        `<ul><li>One</li><ul><li>Nested</li></ul></ul>`,
        `${listItems("ul", "ul")} Move the nested \`<ul>\` into the \`<li>\` it belongs to.`,
        [`<ul><li>One<ul><li>Nested</li></ul></li></ul>`],
      ],
      [
        "a separator inside a list",
        `<ul><li>One</li><br><li>Two</li></ul>`,
        `${listItems("br", "ul")} Use CSS to separate the items instead of \`<br>\`.`,
        [`<ul><li>One</li><li>Two</li></ul>`],
      ],
      [
        "a heading inside a list",
        `<ul><h2>Steps</h2><li>One</li></ul>`,
        `${listItems("h2", "ul")} Move the \`<h2>\` out of the \`<ul>\`.`,
        [`<h2>Steps</h2><ul><li>One</li></ul>`],
      ],
      [
        "cells without a row",
        `<table><thead><th>Name</th></thead></table>`,
        `${tableRows("th", "thead")} Add a \`<tr>\` around the cells of the row.`,
        [`<table><thead><tr><th>Name</th></tr></thead></table>`],
      ],
      [
        "a column without a group",
        `<table><col></table>`,
        `${disallowed("col", "table")} \`<table>\` only allows \`<caption>\`, \`<colgroup>\`, \`<thead>\`, \`<tbody>\`, \`<tr>\`, \`<tfoot>\` and script-supporting content. Put the \`<col>\` inside a \`<colgroup>\`.`,
        [`<table><colgroup><col></colgroup></table>`],
      ],
      [
        "an element directly inside a description list",
        `<dl><p>Name</p></dl>`,
        `${disallowed("p", "dl")} \`<dl>\` only allows \`<dt>\`, \`<dd>\`, \`<div>\` and script-supporting content. Put the \`<p>\` inside a \`<dt>\` or a \`<dd>\`.`,
        [`<dl><dt><p>Name</p></dt></dl>`, `<dl><dd><p>Name</p></dd></dl>`],
      ],
      [
        "a heading directly inside a description list",
        `<dl><h1>Title</h1></dl>`,
        `${descriptions("h1", "dl")} Put the \`<h1>\` inside a \`<dd>\`.`,
        [`<dl><dd><h1>Title</h1></dd></dl>`],
      ],
      [
        "a wrapper with a heading inside a description list",
        `<dl><section><h1>Title</h1></section></dl>`,
        `${descriptions("section", "dl")} Put the \`<section>\` inside a \`<dd>\`.`,
        [`<dl><dd><section><h1>Title</h1></section></dd></dl>`],
      ],
      [
        "a heading directly inside a table row",
        `<table><tbody><tr><h2>Total</h2></tr></tbody></table>`,
        `${disallowed("h2", "tr")} \`<tr>\` only allows \`<td>\`, \`<th>\` and script-supporting content. Put the \`<h2>\` inside a \`<td>\`.`,
        [`<table><tbody><tr><td><h2>Total</h2></td></tr></tbody></table>`],
      ],
    ])("suggests a valid alternative for %s", (_name, source, message, alternatives) => {
      expectError(message)
      assertOffenses(source)

      alternatives.forEach(alternative => expectNoOffenses(alternative))
    })

    test.each([
      ["removing a wrapper with other content", `<ul><div><li>One</li><p>Help</p></div></ul>`, [listItems("div", "ul")]],
      ["putting a link into one of several elements", `<ul><a href="/"><li>One</li><p>Help</p></a></ul>`, [listItems("a", "ul")]],
      ["putting a link into a row", `<table><tbody><a href="/"><tr><td>One</td></tr></a></tbody></table>`, [tableRows("a", "tbody")]],
      ["adding an item around an element with misplaced content", `<ul><div><td>One</td></div></ul>`, [listItems("div", "ul")]],
      ["swapping a button with a heading that the parent forbids", `<dl><dt><button><h2>Title</h2></button></dt></dl>`, [phrasing("h2", "button")]],
      ["swapping a button with a heading that the parent doesn't allow", `<span><button><h2>Title</h2></button></span>`, [phrasing("h2", "button")]],
      ["moving a heading to a place that forbids it", `<dl><dt><ul><h2>Title</h2></ul></dt></dl>`, [listItems("h2", "ul")]],
      ["moving a heading out of a misplaced list", `<h1><ul><h2>Title</h2></ul></h1>`, [`${phrasing("ul", "h1")} Move the \`<ul>\` out of the \`<h1>\`.`, listItems("h2", "ul")]],
    ])("doesn't suggest %s", (_name, source, messages) => {
      messages.forEach(message => expectError(message))
      assertOffenses(source)
    })

    test("takes the elements around a misplaced element into account", () => {
      expectError(`${listItems("p", "ul")} Remove the inner \`<p>\`, so that each \`<li>\` is directly inside the outer \`<ul>\`.`)
      expectError(`${phrasing("li", "p")} Move the \`<li>\` out of the \`<p>\`.`)
      assertOffenses(`<ul><p><li>One</li></p></ul>`)
    })

    test.each([
      [
        "the element would be misplaced in the changed container",
        `<dl><span><div>Content</div></span></dl>`,
        [`${descriptions("span", "dl")} Remove the inner \`<span>\`, so that each \`<div>\` is directly inside the outer \`<dl>\`.`, `${phrasing("div", "span")} Change the inner \`<div>\` to a \`<span>\`.`],
      ],
      [
        "siblings would be misplaced in the changed container",
        `<dl><span><dt>A</dt><span>B</span><span>C</span></span></dl>`,
        [descriptions("span", "dl"), phrasing("dt", "span")],
      ],
      [
        "only a sibling would be valid in the changed container",
        `<span><li>One</li><dt>Name</dt></span>`,
        [phrasing("li", "span"), `${phrasing("dt", "span")} Change the outer \`<span>\` to a \`<div>\`.`],
      ],
      [
        "the element would still be misplaced outside of the paragraph",
        `<div><p><a href="/"><li><label><label>Name</label></label></li></a></p></div>`,
        [`${disallowed("li", "a")} Here, \`<a>\` allows the same content as \`<p>\`, which only allows phrasing content.`, `${disallowed("label", "a")} \`<a>\` cannot contain interactive content at any depth.`, `${disallowed("label", "label")} \`<label>\` cannot contain \`<label>\` elements at any depth.`],
      ],
    ])("doesn't suggest a change when %s", (_name, source, messages) => {
      messages.forEach(message => expectError(message))
      assertOffenses(source)
    })

    test("checks the content of a container only once for all of its children", () => {
      const countVisits = (childCount: number) => {
        const result = Herb.parse(`<span>${"<div>Item</div>".repeat(childCount)}</span>`)
        const visitElement = vi.spyOn(HTMLElementNode.prototype, "accept")

        new HTMLValidContentModelRule().check(result)

        const visitCount = visitElement.mock.calls.length
        visitElement.mockRestore()

        return visitCount
      }

      expect(countVisits(40) - 1).toBe((countVisits(20) - 1) * 2)
    })

    test("keeps the suggestions inside the block of a component", () => {
      expectError(`${phrasing("div", "span")} Change the outer \`<span>\` to a \`<div>\`, or the inner \`<div>\` to a \`<span>\`.`)
      assertOffenses(`<ul><%= render ListComponent.new do %><span><div>Title</div></span><% end %></ul>`)
    })

    test("only suggests moving a button out of a link when the surrounding element allows it", () => {
      expectError(`${disallowed("button", "a")} \`<a>\` cannot contain interactive content at any depth. Remove the \`<button>\` and style the \`<a>\` like a button.`)
      assertOffenses(`<button><a><span><button>Save</button></span></a></button>`)
    })

    test("doesn't suggest anything when there is no clear alternative", () => {
      expectError(`${tableRows("div", "tbody")}`)
      assertOffenses(`<table><tbody><div>Loading</div></tbody></table>`)

      expectError(`${phrasing("ul", "em")}`)
      assertOffenses(`<em><ul><li>One</li></ul></em>`)

      expectError(`${disallowed("div", "table")} \`<table>\` only allows \`<caption>\`, \`<colgroup>\`, \`<thead>\`, \`<tbody>\`, \`<tr>\`, \`<tfoot>\` and script-supporting content.`)
      assertOffenses(`<table><div>Loading</div></table>`)
    })
  })
})
