import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoWildcardStrictLocalsRule } from "../../src/rules/actionview-no-wildcard-strict-locals.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoWildcardStrictLocalsRule)

describe("actionview-no-wildcard-strict-locals", () => {
  test("flags an anonymous keyword rest as the only parameter", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags an anonymous keyword rest next to named locals", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags an anonymous keyword rest next to required locals", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (title:, footer: nil, **) %>

      <h1><%= title %></h1>
      <footer><%= footer %></footer>
    `)
  })

  test("reports the offense on the keyword rest itself", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.", [1, 25])

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags a declaration written without a space after the hash", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%#locals: (**) %>

      <p>Static</p>
    `)
  })

  test("does not flag a named keyword rest", () => {
    assertNoOffenses(dedent`
      <%# locals: (**options) %>

      <%= tag.div(**options) %>
    `)
  })

  test("does not flag a named keyword rest next to named locals", () => {
    assertNoOffenses(dedent`
      <%# locals: (title:, **options) %>

      <%= tag.h1(title, **options) %>
    `)
  })

  test("does not flag a declaration with only named locals", () => {
    assertNoOffenses(dedent`
      <%# locals: (title:, footer: nil) %>

      <h1><%= title %></h1>
    `)
  })

  test("does not flag an empty declaration", () => {
    assertNoOffenses(dedent`
      <%# locals: () %>

      <footer>Static content</footer>
    `)
  })

  test("does not flag a template without a declaration", () => {
    assertNoOffenses(dedent`
      <h1><%= title %></h1>
    `)
  })

  test("does not flag a partial that forwards local_assigns", () => {
    assertNoOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
      <%= render "shared/meta", **local_assigns.except(:title) %>
    `)
  })

  test("does not flag a partial that splats local_assigns", () => {
    assertNoOffenses(dedent`
      <%# locals: (**) %>

      <%= render "shared/meta", **local_assigns %>
    `)
  })

  test("does not flag a partial that forwards local_assigns next to a single lookup", () => {
    assertNoOffenses(dedent`
      <%# locals: (**) %>

      <h1><%= local_assigns[:title] %></h1>
      <%= render "shared/meta", **local_assigns %>
    `)
  })

  test("does not flag a lookup that passes local_assigns as an argument", () => {
    assertNoOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.fetch(:options, local_assigns) %>
    `)
  })

  test("flags a partial that reads a single local with []", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <% if local_assigns[:title] %>
        <h1><%= local_assigns[:title] %></h1>
      <% end %>
    `)
  })

  test("flags a partial that reads a single local with fetch and a default", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= tag.div(data: local_assigns.fetch(:data, {})) %>
    `)
  })

  test("flags a partial that checks for a single local with key?", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <% if local_assigns.key?(:preview) %>
        <h1><%= title %></h1>
      <% end %>
    `)
  })

  test("flags a partial that digs into a single local", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.dig(:settings, :theme) %>
    `)
  })

  test("does not flag a dig that passes local_assigns as an argument", () => {
    assertNoOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.dig(:settings, local_assigns) %>
    `)
  })

  test("does not flag a partial that reads local_assigns in a silent tag", () => {
    assertNoOffenses(dedent`
      <%# locals: (**) %>

      <% options = local_assigns %>
      <%= tag.div(**options) %>
    `)
  })

  test("still flags when local_assigns only appears in an ERB comment", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%# TODO: use local_assigns here %>
      <p>Static</p>
    `)
  })

  test("still flags when local_assigns only appears in HTML text", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <p>local_assigns</p>
    `)
  })

  test("still flags when local_assigns is called on a receiver", () => {
    expectOffense("This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.")

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= helper.local_assigns %>
    `)
  })
})
