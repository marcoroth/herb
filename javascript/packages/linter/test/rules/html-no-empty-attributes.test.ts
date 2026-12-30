import dedent from "dedent"
import { describe, test } from "vitest"
import { HTMLNoEmptyAttributesRule } from "../../src/rules/html-no-empty-attributes.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoEmptyAttributesRule)

describe("html-no-empty-attributes", () => {
  test("passes for attributes with meaningful values", () => {
    assertNoOffenses(`<div id="header" class="container" name="main"></div>`)
  })

  test("fails for empty id attribute", () => {
    expectOffense('Attribute `id` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div id=""></div>`)
  })

  test("fails for empty class attribute", () => {
    expectOffense('Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div class=""></div>`)
  })

  test("fails for empty name attribute", () => {
    expectOffense('Attribute `name` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<input name="">`)
  })

  test("fails for empty for attribute", () => {
    expectOffense('Attribute `for` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<label for="">Label</label>`)
  })

  test("fails for empty src attribute", () => {
    expectOffense('Attribute `src` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<img src="" alt="Image">`)
  })

  test("fails for empty href attribute", () => {
    expectOffense('Attribute `href` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<a href="">Link</a>`)
  })

  test("fails for empty title attribute", () => {
    expectOffense('Attribute `title` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<a href="https://example.com" title="">Link</a>`)
  })

  test("fails for empty data attribute", () => {
    expectOffense('Attribute `data` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div data=""></div>`)
  })

  test("fails for data-* attributes with empty values", () => {
    expectOffense('Data attribute `data-value` should not have an empty value. Either provide a meaningful value or use `data-value` instead of `data-value=""`.')
    expectOffense('Data attribute `data-config` should not have an empty value. Either provide a meaningful value or use `data-config` instead of `data-config=""`.')
    assertOffenses(`<div data-value="" data-config=""></div>`)
  })

  test("fails for aria-* attributes with empty values", () => {
    expectOffense('Attribute `aria-label` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    expectOffense('Attribute `aria-describedby` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<button aria-label="" aria-describedby="">Button</button>`)
  })

  test("fails for role attribute with empty value", () => {
    expectOffense('Attribute `role` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div role=""></div>`)
  })

  test("fails for multiple empty attributes", () => {
    expectOffense('Attribute `id` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    expectOffense('Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    expectOffense('Data attribute `data-test` should not have an empty value. Either provide a meaningful value or use `data-test` instead of `data-test=""`.')
    assertOffenses(`<div id="" class="" data-test=""></div>`)
  })

  test("fails for whitespace-only values", () => {
    expectOffense('Attribute `id` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    expectOffense('Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div id="   " class=""></div>`)
  })

  test("passes for attributes with ERB output", () => {
    assertNoOffenses(`<div id="<%= element_id %>" class="<%= css_classes %>"></div>`)
  })

  test("passes for mixed static and ERB content", () => {
    assertNoOffenses(`<div class="base <%= additional_classes %>"></div>`)
  })

  test("fails for dynamic data-* attribute name with empty value", () => {
    expectOffense('Data attribute `data-<%= key %>` should not have an empty value. Either provide a meaningful value or use `data-<%= key %>` instead of `data-<%= key %>=""`.')
    assertOffenses(`<div data-<%= key %>=""></div>`)
  })

  test("fails for dynamic data-* composite name with empty value", () => {
    expectOffense('Data attribute `data-<%= key %>-id` should not have an empty value. Either provide a meaningful value or use `data-<%= key %>-id` instead of `data-<%= key %>-id=""`.')
    assertOffenses(`<div data-<%= key %>-id=""></div>`)
  })

  test("fails for dynamic data-* attribute name with whitespace-only value", () => {
    expectOffense('Data attribute `data-<%= key %>` should not have an empty value. Either provide a meaningful value or use `data-<%= key %>` instead of `data-<%= key %>="   "`.')
    assertOffenses(`<div data-<%= key %>="   "></div>`)
  })

  test("fails for dynamic aria-* attribute name with empty value", () => {
    expectOffense('Attribute `aria-<%= prop %>` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<button aria-<%= prop %>=""></button>`)
  })

  test("passes for dynamic attribute name with ERB value", () => {
    assertNoOffenses(`<div data-<%= key %>="<%= value %>"></div>`)
  })

  test("fails for attribute with ERB that doesn't output anything", () => {
    expectOffense('Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.')
    assertOffenses(`<div class="<% value %>"></div>`)
  })

  test("passes for attribute with static value and ERB that doesn't output anything", () => {
    assertNoOffenses(`<div class="something.<% value %>"></div>`)
  })

  test("passes for data-* attributes without explicit values", () => {
    assertNoOffenses(`<div data-test data-value data-config></div>`)
  })

  test("fails for data-* attributes with explicit empty string values", () => {
    expectOffense('Data attribute `data-test` should not have an empty value. Either provide a meaningful value or use `data-test` instead of `data-test=""`.')
    expectOffense('Data attribute `data-value` should not have an empty value. Either provide a meaningful value or use `data-value` instead of `data-value=""`.')
    assertOffenses(`<div data-test="" data-value=""></div>`)
  })

  test("mixed data attributes: passes for implicit values, fails for explicit empty values", () => {
    expectOffense('Data attribute `data-config` should not have an empty value. Either provide a meaningful value or use `data-config` instead of `data-config=""`.')
    assertOffenses(`<div data-test data-config="" data-value></div>`)
  })

  test("passes for data-turbo-permanent without value", () => {
    assertNoOffenses(`<div data-turbo-permanent>Content</div>`)
  })

  test("fails for data-turbo-permanent with explicit empty value", () => {
    expectOffense('Data attribute `data-turbo-permanent` should not have an empty value. Either provide a meaningful value or use `data-turbo-permanent` instead of `data-turbo-permanent=""`.')
    assertOffenses(`<div data-turbo-permanent="">Content</div>`)
  })

  test("passes for class with ERB control flow containing static text", () => {
    assertNoOffenses(dedent`
      <h1 class="<% if valid? %> valid <% else %> error <% end %>">
         Content
      </h1>
    `)
  })

  test("passes for class with ERB control flow containing output tags", () => {
    assertNoOffenses(dedent`
      <h1 class="<% if valid? %> <%= valid %> <% else %> <%= error %> <% end %>">
         Content
      </h1>
    `)
  })

  test("fails for class with ERB control flow containing only non-output tags", () => {
    expectOffense('Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.')

    assertOffenses(dedent`
      <h1 class="<% if valid? %> <% no_op %> <% else %> <% no_op %> <% end %>">
         Content
      </h1>
    `)
  })

  test("passes for attribute containing an escaped ERB tag", () => {
    assertNoOffenses(dedent`
      <div class="<%%= form_class %>">Content</div>
    `)
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with a non-empty attribute", () => {
      assertNoOffenses('<%= tag.div class: "container" %>')
    })

    test("fails for tag.div with an empty attribute", () => {
      expectOffense("Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.")

      assertOffenses('<%= tag.div class: "" %>')
    })

    test("passes for an empty data attribute, which can't be written without a value", () => {
      assertNoOffenses('<%= tag.div data: { foo: "" } %>')
    })

    test("passes for an empty data attribute written as a dasherized string key", () => {
      assertNoOffenses('<%= tag.div "data-foo": "" %>')
    })

    test("fails for an empty aria attribute, which has no valueless form in HTML either", () => {
      expectOffense("Attribute `aria-label` must not be empty. Either provide a meaningful value or remove the attribute entirely.")

      assertOffenses('<%= tag.div aria: { label: "" } %>')
    })

    test("fails for content_tag with an empty attribute", () => {
      expectOffense("Attribute `class` must not be empty. Either provide a meaningful value or remove the attribute entirely.")

      assertOffenses('<%= content_tag :div, "content", class: "" %>')
    })

    test("passes for a dynamic value, which must not be read as an empty one", () => {
      assertNoOffenses('<%= tag.div class: value %>')
    })

    test("passes for an interpolated value", () => {
      assertNoOffenses('<%= tag.div class: "btn-#{kind}" %>')
    })

    test("passes for a nil value, which ActionView omits entirely", () => {
      assertNoOffenses('<%= tag.div class: nil %>')
    })

    test("passes for a nil data value, which ActionView omits entirely", () => {
      assertNoOffenses('<%= tag.div data: { foo: nil } %>')
    })
  })
})
