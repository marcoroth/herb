import { describe, test } from "vitest"
import { HTMLAriaLabelIsWellFormattedRule } from "../../src/rules/html-aria-label-is-well-formatted.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAriaLabelIsWellFormattedRule)

describe("html-aria-label-is-well-formatted", () => {
  test("passes for properly formatted aria-label", () => {
    assertNoOffenses(`<button aria-label="Close dialog">X</button>`)
  })

  test("passes for aria-label with proper sentence case", () => {
    assertNoOffenses(`<input aria-label="Search products" type="search">`)
  })

  test("passes for a lowercase word", () => {
    assertNoOffenses(`<button aria-label="optional">?</button>`)
  })

  test("passes for a lowercase word with accented letters", () => {
    assertNoOffenses(`<button aria-label="café">X</button>`)
    assertNoOffenses(`<button aria-label="größer">X</button>`)
  })

  test("passes for a lowercase word written with character references", () => {
    assertNoOffenses(`<button aria-label="caf&eacute;">X</button>`)
    assertNoOffenses(`<button aria-label="opti&#111;nal">X</button>`)
  })

  test("passes for a lowercase word with trailing whitespace", () => {
    assertNoOffenses(`<button aria-label="optional ">X</button>`)
  })

  test.fails("passes for a mixed-case brand name", () => {
    assertNoOffenses(`<button aria-label="iPhone">X</button>`)
  })

  test("fails for aria-label starting with lowercase", () => {
    expectOffense("The `aria-label` attribute value text should be formatted like visual text. Use sentence case (capitalize the first letter).")
    assertOffenses(`<button aria-label="close dialog">X</button>`)
  })

  test("fails for aria-label with line breaks", () => {
    expectOffense("The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.")
    assertOffenses(`<button aria-label="Close\ndialog">X</button>`)
  })

  test("fails for aria-label with carriage return", () => {
    expectOffense("The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.")
    assertOffenses(`<button aria-label="Close\rdialog">X</button>`)
  })

  test("fails for aria-label with HTML entity line breaks", () => {
    expectOffense("The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.")
    assertOffenses(`<button aria-label="Close&#10;dialog">X</button>`)
  })

  test("fails for aria-label with a named character reference line break", () => {
    expectOffense("The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.")
    assertOffenses(`<button aria-label="Close&NewLine;dialog">X</button>`)
  })

  test("fails for aria-label with a zero-padded character reference line break", () => {
    expectOffense("The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.")
    assertOffenses(`<button aria-label="Close&#010;dialog">X</button>`)
  })

  test("fails for a lowercase aria-label with leading whitespace", () => {
    expectOffense("The `aria-label` attribute value text should be formatted like visual text. Use sentence case (capitalize the first letter).")
    assertOffenses(`<button aria-label=" close dialog">X</button>`)
  })

  test("fails for snake_case aria-label", () => {
    expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")
    assertOffenses(`<button aria-label="close_dialog">X</button>`)
  })

  test("fails for kebab-case aria-label", () => {
    expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")
    assertOffenses(`<button aria-label="close-dialog">X</button>`)
  })

  test("fails for camelCase aria-label", () => {
    expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")
    assertOffenses(`<button aria-label="closeDialog">X</button>`)
  })

  test("passes for aria-label with spaces and proper formatting", () => {
    assertNoOffenses(`<button aria-label="Close the dialog">X</button>`)
  })

  test("passes for aria-label with numbers", () => {
    assertNoOffenses(`<button aria-label="Page 2 of 10">2</button>`)
  })

  test("ignores other attributes", () => {
    assertNoOffenses(`<button aria-labelledby="close_dialog_label">X</button>`)
  })

  test("handles multiple elements", () => {
    expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")
    assertOffenses(`
      <button aria-label="Close dialog">X</button>
      <input aria-label="search_field" type="text">
    `)
  })

  test("passes for aria-label with ERB content", () => {
    assertNoOffenses(`<button aria-label="<%= action_label %>">Action</button>`)
  })

  test("passes for mixed case attribute name", () => {
    assertNoOffenses(`<button ARIA-LABEL="Close dialog">X</button>`)
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with a well-formatted aria-label", () => {
      assertNoOffenses('<%= tag.div aria: { label: "Close dialog" } %>')
    })

    test("fails for tag.div with an ID-like aria-label", () => {
      expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")

      assertOffenses('<%= tag.div aria: { label: "close_button_label" } %>')
    })

    test("fails for content_tag with an ID-like aria-label", () => {
      expectOffense("The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.")

      assertOffenses('<%= content_tag :div, "content", aria: { label: "close_button_label" } %>')
    })

    test("passes for a character reference, which ActionView escapes to literal text", () => {
      assertNoOffenses('<%= tag.div aria: { label: "Close&#10;dialog" } %>')
    })

    test("passes for a dynamic aria-label, which can't be resolved statically", () => {
      assertNoOffenses('<%= tag.div aria: { label: label_text } %>')
    })

    test("passes for an interpolated aria-label", () => {
      assertNoOffenses('<%= tag.div aria: { label: "Close #{name}" } %>')
    })

    test("passes for a nil aria-label, which ActionView omits entirely", () => {
      assertNoOffenses('<%= tag.div aria: { label: nil } %>')
    })
  })
})
