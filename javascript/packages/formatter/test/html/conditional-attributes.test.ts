import { describe, it, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src/formatter"
import dedent from "dedent"

describe("conditional attributes", () => {
  let formatter: Formatter

  beforeAll(async () => {
    await Herb.load()
    formatter = new Formatter(Herb)
  })

  it("should preserve conditional ERB in class attributes with string interpolation", () => {
    const source = dedent`
      <%= form.label "file_#{id}", class: "btn #{"disabled" if disabled} flex-grow", style: "font-size: 0.875rem;" do %>
        Upload
      <% end %>
    `

    const expected = dedent`
      <%= form.label "file_#{id}", class: "btn #{"disabled" if disabled} flex-grow", style: "font-size: 0.875rem;" do %>
        Upload
      <% end %>
    `

    expect(formatter.format(source)).toBe(expected)
  })

  it("should preserve conditional ERB in class attributes", () => {
    const source = dedent`
      <button class="btn <%= "active" if is_active %> primary">Click me</button>
    `

    const expected = dedent`
      <button class="btn <%= "active" if is_active %> primary">Click me</button>
    `

    expect(formatter.format(source)).toBe(expected)
  })

  it("should preserve conditional ERB with local_assigns", () => {
    const source = dedent`
      <%= link_to path, class: "btn #{"disabled" if local_assigns[:disabled]} bg-primary", data: { behavior: "modal" } do %>
        Select
      <% end %>
    `

    const expected = dedent`
      <%= link_to path, class: "btn #{"disabled" if local_assigns[:disabled]} bg-primary", data: { behavior: "modal" } do %>
        Select
      <% end %>
    `

    expect(formatter.format(source)).toBe(expected)
  })

  it("should preserve inline conditional ERB in div class", () => {
    const source = dedent`
      <div class="container <%= "hidden" if should_hide %> flex">
        Content here
      </div>
    `

    const expected = dedent`
      <div class="container <%= "hidden" if should_hide %> flex">
        Content here
      </div>
    `

    expect(formatter.format(source)).toBe(expected)
  })

  it("should preserve conditional ERB blocks wrapping attributes", () => {
    const source = dedent`
      <dialog
        class="relative z-30"
        aria-describedby="<%= stimulus_identifier %>-body"
        <% if title %>
        aria-labelledby="<%= stimulus_identifier %>-title"
        <% end %>
        aria-modal="true"
        data-controller="<%= stimulus_identifier %>"
      >
        test
      </dialog>
    `

    const expected = dedent`
      <dialog
        class="relative z-30"
        aria-describedby="<%= stimulus_identifier %>-body"
        <% if title %>
          aria-labelledby="<%= stimulus_identifier %>-title"
        <% end %>
        aria-modal="true"
        data-controller="<%= stimulus_identifier %>"
      >
        test
      </dialog>
    `

    expect(formatter.format(source)).toBe(expected)
  })

  it("counts attributes inside compact trimmed blocks when wrapping a tag", () => {
    const source = `<div class="container" <%- if enabled -%>data-description="a long conditional attribute value"<%- end -%>></div>`

    const expected = dedent`
      <div
        class="container"
        <%- if enabled -%>data-description="a long conditional attribute value"<%- end -%>
      ></div>
    `

    expect(formatter.format(source)).toBe(expected)
    expect(formatter.format(expected)).toBe(expected)
  })

  it.each([
    [
      `<% if a %>disabled<% else %>data-value="1"<% end %>`,
      `<% if a %> disabled <% else %> data-value="1" <% end %>`,
    ],
    [
      `<% if a %>disabled<% elsif b %>hidden<% end %>`,
      `<% if a %> disabled <% elsif b %> hidden <% end %>`,
    ],
    [
      `<% unless a %>disabled<% else %>hidden<% end %>`,
      `<% unless a %> disabled <% else %> hidden <% end %>`,
    ],
    [
      `<% case a %><% when 1 %>disabled<% else %>hidden<% end %>`,
      `<% case a %><% when 1 %> disabled <% else %> hidden <% end %>`,
    ],
    [
      `<% case a %><% in 1 %>disabled<% in 2 %>hidden<% end %>`,
      `<% case a %><% in 1 %> disabled <% in 2 %> hidden <% end %>`,
    ],
    [
      `<% unless a %>disabled <% unless b %>hidden<% end %><% end %>`,
      `<% unless a %> disabled <% unless b %> hidden <% end %> <% end %>`,
    ],
  ])(
    "adds spaces around attributes in every branch: %s",
    (source, expected) => {
      expect(formatter.format(`<input ${source}>`)).toBe(`<input ${expected}>`)
      expect(formatter.format(`<input ${expected}>`)).toBe(
        `<input ${expected}>`,
      )
    },
  )

  it.each([
    `<input <% if a %> disabled <%= attributes %> <% end %>>`,
    `<input <% unless a %> disabled <%# comment %> <% end %>>`,
  ])("keeps an attribute apart from the ERB tag after it: %s", (source) => {
    expect(formatter.format(source)).toBe(source)
  })

  it("keeps an attribute apart from the ERB tag after it when the tag wraps", () => {
    const source = dedent`
      <input
        class="container"
        data-description="a long attribute value that makes the tag wrap"
        <% if a %>
          disabled <%= attributes %>
        <% end %>
      >
    `

    expect(formatter.format(source)).toBe(source)
  })

  it("doesn't add spaces inside attribute values", () => {
    const source = `<input id="a-<% unless a %>b<% else %>c<% end %>">`

    expect(formatter.format(source)).toBe(source)
  })

  it("doesn't put the space on its own line when the tag wraps next to text", () => {
    const source = dedent`
      Text
      <i class="icon icon-check icon-large" id="terms-check" data-state="1" <% unless a %>hidden<% end %>></i>
    `

    expect(formatter.format(source)).not.toMatch(/^ +$/m)
  })

  it.each([
    `item<% unless a %>s<%= x %>t<% end %>.`,
    `item<% unless a %>s<td>x</td>t<% end %>.`,
  ])("keeps a branch without attributes as it is: %s", (source) => {
    expect(formatter.format(source)).toBe(source)
  })
})
