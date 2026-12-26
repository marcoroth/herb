import dedent from "dedent"

import { describe, test } from "vitest"

import { ActionViewNoUnnecessaryTagAttributesRule } from "../../src/rules/actionview-no-unnecessary-tag-attributes.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ActionViewNoUnnecessaryTagAttributesRule)

describe("ActionViewNoUnnecessaryTagAttributesRule", () => {
  test("regular HTML input with attributes is allowed", () => {
    expectNoOffenses(dedent`
      <input type="text" aria-label="Search">
    `)
  })

  test("tag helper for input is allowed", () => {
    expectNoOffenses(dedent`
      <%= tag.input type: :text, aria: { label: "Search" } %>
    `)
  })

  test("regular HTML div with attributes is allowed", () => {
    expectNoOffenses(dedent`
      <div id="container" class="wrapper">
        Content
      </div>
    `)
  })

  test("tag helper for div is allowed", () => {
    expectNoOffenses(dedent`
      <%= tag.div id: "container", class: "wrapper" do %>
        Content
      <% end %>
    `)
  })

  test("regular HTML img with attributes is allowed", () => {
    expectNoOffenses(dedent`
      <img src="logo.png" alt="Logo">
    `)
  })

  test("tag helper for img is allowed", () => {
    expectNoOffenses(dedent`
      <%= tag.img src: "logo.png", alt: "Logo" %>
    `)
  })

  test("element with no attributes is allowed", () => {
    expectNoOffenses(dedent`
      <div>Content</div>
    `)
  })

  test("dynamic tag.attributes after an HTML attribute is allowed", () => {
    expectNoOffenses(dedent`
      <button class="primary" <%= tag.attributes(id: @call_to_action_id, aria: { expanded: @expanded }) %>>Get Started!</button>
    `)
  })

  test("dynamic tag.attributes before an HTML attribute is allowed", () => {
    expectNoOffenses(dedent`
      <button <%= tag.attributes(id: @call_to_action_id, aria: { expanded: @expanded }) %> class="primary">Get Started!</button>
    `)
  })

  test("partially static tag.attributes is allowed", () => {
    expectNoOffenses(dedent`
      <button class="primary" <%= tag.attributes(id: "call-to-action", disabled: @disabled) %>>Get Started!</button>
    `)
  })

  test("tag.attributes with interpolated value is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "user-#{id}") %>>Home</a>
    `)
  })

  test("tag.attributes with dynamic nested value is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(data: { controller: "menu", id: @id }) %>>Home</a>
    `)
  })

  test("tag.attributes with splat is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "menu", **options) %>>Home</a>
    `)
  })

  test("tag.attributes with nested splat is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(data: { controller: "menu", **data }) %>>Home</a>
    `)
  })

  test("tag.attributes with dynamic key is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(key => "value") %>>Home</a>
    `)
  })

  test("tag.attributes with shorthand key is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(id:) %>>Home</a>
    `)
  })

  test("tag.attributes with variable instead of a hash is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(options) %>>Home</a>
    `)
  })

  test("tag.attributes with html_safe value is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(title: "Menu".html_safe) %>>Home</a>
    `)
  })

  test("tag.attributes with dynamic token is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(class: ["button", color]) %>>Home</a>
    `)
  })

  test("tag.attributes with conditional classes is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(class: { active: true }) %>>Home</a>
    `)
  })

  test("tag.attributes with nested array is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(data: { items: ["one", "two"] }) %>>Home</a>
    `)
  })

  test("tag.attributes with float value is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(step: 1.50) %>>Home</a>
    `)
  })

  test("tag.attributes with key that Action View rewrites is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes("@click": "open") %>>Home</a>
    `)
  })

  test("tag.attributes with duplicate attributes is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(data: { id: 1 }, "data-id": 2) %>>Home</a>
    `)
  })

  test("tag.attributes with attribute only Action View treats as boolean is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(visible: true) %>>Home</a>
    `)
  })

  test("static tag.attributes with three or more attributes is allowed", () => {
    expectNoOffenses(dedent`
      <div class="menu" <%= tag.attributes(data: { controller: "menu", action: "click->menu#toggle", menu_open_value: false }) %>>Menu</div>
      <a href="/" <%= tag.attributes(id: "home", title: "Home", rel: "me") %>>Home</a>
    `)
  })

  test("static tag.attributes with fewer than three rendered attributes is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `id="home" title="Home"` instead.')

    assertOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "home", title: "Home", rel: nil) %>>Home</a>
    `)
  })

  test("tag.attributes without arguments is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes %>>Home</a>
    `)
  })

  test("attributes call on another receiver is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= user.attributes(id: "menu") %> <%= user.tag.attributes(id: "menu") %>>Home</a>
    `)
  })

  test("tag.attributes followed by another expression is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "menu"); other %>>Home</a>
    `)
  })

  test("conditional tag.attributes expression is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "menu") if active? %>>Home</a>
    `)
  })

  test("silent and commented out tag.attributes is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" <% tag.attributes(id: "menu") %> <%# tag.attributes(id: "menu") %>>Home</a>
    `)
  })

  test("tag.attributes inside an attribute value or name is allowed", () => {
    expectNoOffenses(dedent`
      <a href="/" title="<%= tag.attributes(id: "menu") %>" data-<%= tag.attributes(id: "menu") %>>Home</a>
    `)
  })

  test("tag.attributes outside of an open tag is allowed", () => {
    expectNoOffenses(dedent`
      <p class="code"><%= tag.attributes(id: "menu") %></p>
    `)
  })

  test("static tag.attributes without parentheses next to an HTML attribute is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `aria-label="Learn more about pricing"` instead.')

    assertOffenses(dedent`
      <a href="/pricing" <%= tag.attributes "aria-label": "Learn more about pricing" %>>Learn more</a>
    `)
  })

  test("static tag.attributes before an HTML attribute is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `id="call-to-action" aria-expanded="false"` instead.')

    assertOffenses(dedent`
      <button <%= tag.attributes(id: "call-to-action", disabled: false, aria: { expanded: false }) %> class="primary">Get Started!</button>
    `)
  })

  test("static tag.attributes with a hash literal is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `id="menu" title="home"` instead.')

    assertOffenses(dedent`
      <a href="/" <%= tag.attributes({ "id" => "menu", :title => :home }) %>>Home</a>
    `)
  })

  test("static nested data attributes are not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `data-menu-open-value="true" data-action="click->menu#toggle"` instead.')

    assertOffenses(dedent`
      <div id="menu" <%= tag.attributes(data: { menu_open_value: true, action: "click->menu#toggle", empty: nil }) %>>Menu</div>
    `)
  })

  test("static token lists are not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `class="button primary" rel="noopener noreferrer"` instead.')

    assertOffenses(dedent`
      <a href="/" <%= tag.attributes(class: %w[button primary], rel: ["noopener", :noreferrer]) %>>Home</a>
    `)
  })

  test("static boolean attributes are not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `required tabindex="-1"` instead.')

    assertOffenses(dedent`
      <input type="text" <%= tag.attributes(required: true, readonly: nil, tabindex: -1) %>>
    `)
  })

  test("static values are escaped in the suggestion", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `title="Say &quot;hi&quot; to &lt;b> &amp; &lt;i>" alt="Don\'t"` instead.')

    assertOffenses(dedent`
      <a href="/" <%= tag.attributes(title: 'Say "hi" to <b> & <i>', alt: "Don't") %>>Home</a>
    `)
  })

  test("static tag.attributes that renders nothing is not allowed", () => {
    expectWarning("Avoid using `tag.attributes` with only static values. Remove it, since none of its attributes are rendered.")

    assertOffenses(dedent`
      <input type="text" <%= tag.attributes(disabled: false, title: nil) %>>
    `)
  })

  test("static tag.attributes inside control flow is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `aria-current="page"` instead.')
    expectWarning('Avoid using `tag.attributes` with only static values. Use `tabindex="0"` instead.')

    assertOffenses(dedent`
      <a href="/" <% if active? %><%= tag.attributes("aria-current": "page") %><% else %><%= tag.attributes(tabindex: 0) %><% end %>>Home</a>
    `)
  })

  test("each static tag.attributes in a tag is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `id="menu"` instead.')
    expectWarning('Avoid using `tag.attributes` with only static values. Use `rel="me"` instead.')

    assertOffenses(dedent`
      <a href="/" <%= tag.attributes(id: "menu") %> <%= tag.attributes(title: @title) %> <%= tag.attributes(rel: "me") %>>Home</a>
    `)
  })

  test("static tag.attributes after multibyte characters is not allowed", () => {
    expectWarning('Avoid using `tag.attributes` with only static values. Use `title="Zürich 🎉"` instead.')

    assertOffenses(dedent`
      <p>🎉 Grüezi</p><a href="/" <%= tag.attributes(title: "Zürich 🎉") %>>Home</a>
    `)
  })

  test("input with only tag.attributes is not allowed", () => {
    expectWarning("Avoid using `tag.attributes` to set all attributes on `<input>`. Use `tag.input` or add the attributes directly to the `<input>` tag instead.")

    assertOffenses(dedent`
      <input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>
    `)
  })

  test("div with only tag.attributes is not allowed", () => {
    expectWarning("Avoid using `tag.attributes` to set all attributes on `<div>`. Use `tag.div` or add the attributes directly to the `<div>` tag instead.")

    assertOffenses(dedent`
      <div <%= tag.attributes(id: "container", class: "wrapper") %>>
        Content
      </div>
    `)
  })

  test("img with only tag.attributes is not allowed", () => {
    expectWarning("Avoid using `tag.attributes` to set all attributes on `<img>`. Use `tag.img` or add the attributes directly to the `<img>` tag instead.")

    assertOffenses(dedent`
      <img <%= tag.attributes(src: "logo.png", alt: "Logo") %>>
    `)
  })

  test("custom element with only tag.attributes suggests the underscored tag helper", () => {
    expectWarning("Avoid using `tag.attributes` to set all attributes on `<turbo-frame>`. Use `tag.turbo_frame` or add the attributes directly to the `<turbo-frame>` tag instead.")

    assertOffenses(dedent`
      <turbo-frame <%= tag.attributes(id: @id) %>>Menu</turbo-frame>
    `)
  })

  test("multiple dynamic tag.attributes calls next to an HTML attribute are not allowed", () => {
    expectWarning("Avoid using multiple `tag.attributes` calls on `<div>`. Combine them into a single `tag.attributes` call instead.")

    assertOffenses(dedent`
      <div class="menu" <%= tag.attributes(id: @id) %> <%= tag.attributes(title: @title) %>>Menu</div>
    `)
  })

  test("three tag.attributes calls in the same tag are reported once", () => {
    expectWarning("Avoid using multiple `tag.attributes` calls on `<div>`. Combine them into a single `tag.attributes` call instead.")

    assertOffenses(dedent`
      <div <%= tag.attributes(id: @id) %> class="menu" <%= tag.attributes(@options) %> <%= tag.attributes(title: @title) %>>Menu</div>
    `)
  })

  test("multiple conditional tag.attributes calls are allowed", () => {
    expectNoOffenses(dedent`
      <div class="menu" <%= tag.attributes(id: @id) if @id %> <%= tag.attributes(title: @title) if @title %>>Menu</div>
    `)
  })

  test("tag.attributes calls in different branches are allowed", () => {
    expectNoOffenses(dedent`
      <div class="menu" <%= tag.attributes(id: @id) %> <% if @title %><%= tag.attributes(title: @title) %><% end %>>Menu</div>
    `)
  })

  test("tag.attributes calls on different tags are allowed", () => {
    expectNoOffenses(dedent`
      <div class="menu" <%= tag.attributes(id: @id) %>><p class="item" <%= tag.attributes(id: @item) %>>Menu</p></div>
    `)
  })

  test("attributes called on another tag object are allowed", () => {
    expectNoOffenses(dedent`
      <div <%= user.tag.attributes(id: @id) %>>Menu</div>
    `)
  })

  test("static tag.attributes with repeated keys is allowed", () => {
    expectNoOffenses(dedent`
      <input type="text" <%= tag.attributes(disabled: true, disabled: false) %>>
    `)
  })

  test("does not suggest a tag helper for elements named like an inherited method", () => {
    expectWarning("Avoid using `tag.attributes` to set all attributes on `<display>`. Add the attributes directly to the `<display>` tag instead.")

    assertOffenses(`<display <%= tag.attributes(id: @id) %>>Menu</display>`, { framework: "actionview" })
  })
})
