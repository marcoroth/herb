import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoWildcardStrictLocalsRule } from "../../src/rules/actionview-no-wildcard-strict-locals.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ActionViewNoWildcardStrictLocalsRule)

const MESSAGE = "This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose."

describe("actionview-no-wildcard-strict-locals", () => {
  test("flags an anonymous keyword rest as the only parameter", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags an anonymous keyword rest next to named locals", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags an anonymous keyword rest next to required locals", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (title:, footer: nil, **) %>

      <h1><%= title %></h1>
      <footer><%= footer %></footer>
    `)
  })

  test("reports the offense on the keyword rest itself", () => {
    expectWarning(MESSAGE, [1, 25])

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
    `)
  })

  test("flags a declaration written without a space after the hash", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%#locals: (**) %>

      <p>Static</p>
    `)
  })

  test("does not flag a named keyword rest", () => {
    expectNoOffenses(dedent`
      <%# locals: (**options) %>

      <%= tag.div(**options) %>
    `)
  })

  test("does not flag a named keyword rest next to named locals", () => {
    expectNoOffenses(dedent`
      <%# locals: (title:, **options) %>

      <%= tag.h1(title, **options) %>
    `)
  })

  test("does not flag a declaration with only named locals", () => {
    expectNoOffenses(dedent`
      <%# locals: (title:, footer: nil) %>

      <h1><%= title %></h1>
    `)
  })

  test("does not flag an empty declaration", () => {
    expectNoOffenses(dedent`
      <%# locals: () %>

      <footer>Static content</footer>
    `)
  })

  test("does not flag a template without a declaration", () => {
    expectNoOffenses(dedent`
      <h1><%= title %></h1>
    `)
  })

  test("does not flag a partial that forwards local_assigns", () => {
    expectNoOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <h1><%= title %></h1>
      <%= render "shared/meta", **local_assigns.except(:title) %>
    `)
  })

  test("does not flag a partial that splats local_assigns", () => {
    expectNoOffenses(dedent`
      <%# locals: (**) %>

      <%= render "shared/meta", **local_assigns %>
    `)
  })

  test("does not flag a partial that forwards local_assigns next to a single lookup", () => {
    expectNoOffenses(dedent`
      <%# locals: (**) %>

      <h1><%= local_assigns[:title] %></h1>
      <%= render "shared/meta", **local_assigns %>
    `)
  })

  test("does not flag a lookup that passes local_assigns as an argument", () => {
    expectNoOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.fetch(:options, local_assigns) %>
    `)
  })

  test("flags a partial that reads a single local with []", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <% if local_assigns[:title] %>
        <h1><%= local_assigns[:title] %></h1>
      <% end %>
    `)
  })

  test("flags a partial that reads a single local with fetch and a default", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= tag.div(data: local_assigns.fetch(:data, {})) %>
    `)
  })

  test("flags a partial that checks for a single local with key?", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (title: nil, **) %>

      <% if local_assigns.key?(:preview) %>
        <h1><%= title %></h1>
      <% end %>
    `)
  })

  test("flags a partial that digs into a single local", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.dig(:settings, :theme) %>
    `)
  })

  test("does not flag a dig that passes local_assigns as an argument", () => {
    expectNoOffenses(dedent`
      <%# locals: (**) %>

      <%= local_assigns.dig(:settings, local_assigns) %>
    `)
  })

  test("does not flag a partial that reads local_assigns in a silent tag", () => {
    expectNoOffenses(dedent`
      <%# locals: (**) %>

      <% options = local_assigns %>
      <%= tag.div(**options) %>
    `)
  })

  test("still flags when local_assigns only appears in an ERB comment", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%# TODO: use local_assigns here %>
      <p>Static</p>
    `)
  })

  test("still flags when local_assigns only appears in HTML text", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <p>local_assigns</p>
    `)
  })

  test("still flags when local_assigns is called on a receiver", () => {
    expectWarning(MESSAGE)

    assertOffenses(dedent`
      <%# locals: (**) %>

      <%= helper.local_assigns %>
    `)
  })
})
