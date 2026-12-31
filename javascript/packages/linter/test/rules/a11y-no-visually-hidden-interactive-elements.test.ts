import dedent from "dedent"
import { describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"
import { Linter } from "../../src/linter.js"
import { A11yNoVisuallyHiddenInteractiveElementsRule } from "../../src/rules/a11y-no-visually-hidden-interactive-elements.js"

import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(A11yNoVisuallyHiddenInteractiveElementsRule)

describe("a11y-no-visually-hidden-interactive-elements", () => {
  test("passes for non-interactive element with sr-only", () => {
    assertNoOffenses('<h2 class="sr-only">Account settings</h2>')
  })

  test("passes for non-interactive element with sr-only class among others", () => {
    assertNoOffenses('<span class="sr-only text-bold">Visually hidden text</span>')
  })

  test("passes for interactive element without sr-only", () => {
    assertNoOffenses('<button class="btn">Submit</button>')
  })

  test("passes for interactive element without class attribute", () => {
    assertNoOffenses("<button>Submit</button>")
  })

  test("passes for div with sr-only", () => {
    assertNoOffenses('<div class="sr-only">Hidden content</div>')
  })

  test("passes for p with sr-only", () => {
    assertNoOffenses('<p class="sr-only">Hidden text</p>')
  })

  test("fails for button with sr-only", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="sr-only">Submit</button>')
  })

  test("fails for a with sr-only", () => {
    expectOffense("The keyboard-focusable `<a>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<a class="sr-only" href="/about">About</a>')
  })

  test("passes for a without href with sr-only", () => {
    assertNoOffenses('<a class="sr-only">Placeholder</a>')
  })

  test("fails for a without href made keyboard-focusable by tabindex", () => {
    expectOffense("The keyboard-focusable `<a>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<a class="sr-only" tabindex="0">Custom link</a>')
  })

  test("passes for a link removed from keyboard navigation", () => {
    assertNoOffenses('<a class="sr-only" href="/about" tabindex="-1">About</a>')
  })

  test("fails for summary with sr-only", () => {
    expectOffense("The keyboard-focusable `<summary>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<summary class="sr-only">Details</summary>')
  })

  test("fails for select with sr-only", () => {
    expectOffense("The keyboard-focusable `<select>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<select class="sr-only"><option>A</option></select>')
  })

  test("passes for option with sr-only because options are not independently keyboard-focusable", () => {
    assertNoOffenses('<option class="sr-only">A</option>')
  })

  test("fails for textarea with sr-only", () => {
    expectOffense("The keyboard-focusable `<textarea>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<textarea class="sr-only"></textarea>')
  })

  test("fails for button with sr-only among other classes", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="btn sr-only primary">Submit</button>')
  })

  test("passes for button with sr-only and focus:not-sr-only", () => {
    assertNoOffenses('<button class="sr-only focus:not-sr-only">Skip to content</button>')
  })

  test("passes for a disabled button with sr-only", () => {
    assertNoOffenses('<button class="sr-only" disabled>Unavailable</button>')
  })

  test("passes for a disabled select with sr-only", () => {
    assertNoOffenses('<select class="sr-only" disabled><option>A</option></select>')
  })

  test("passes for a disabled textarea with sr-only", () => {
    assertNoOffenses('<textarea class="sr-only" disabled></textarea>')
  })

  test("fails for an aria-disabled button because it remains keyboard-focusable", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="sr-only" aria-disabled="true">Unavailable</button>')
  })

  test("fails for a custom keyboard-focusable element with sr-only", () => {
    expectOffense("The keyboard-focusable `<div>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<div class="sr-only" tabindex="0">Custom control</div>')
  })

  test("passes for an element removed from keyboard navigation with sr-only", () => {
    assertNoOffenses('<button class="sr-only" tabindex="-1">Programmatically focusable</button>')
  })

  test("passes for a with sr-only and focus-within:not-sr-only", () => {
    assertNoOffenses('<a class="sr-only focus-within:not-sr-only" href="#main">Skip to content</a>')
  })

  test("passes with focus-visible:not-sr-only", () => {
    assertNoOffenses('<button class="sr-only focus-visible:not-sr-only">Submit</button>')
  })

  test("passes with group-focus-within:not-sr-only", () => {
    assertNoOffenses('<button class="sr-only group-focus-within:not-sr-only">Submit</button>')
  })

  test("passes with a responsive focus reveal class", () => {
    assertNoOffenses('<button class="sr-only md:focus:not-sr-only">Submit</button>')
  })

  test("passes with nested responsive and state prefixes", () => {
    assertNoOffenses('<button class="sr-only dark:lg:focus-visible:not-sr-only">Submit</button>')
  })

  test("fails with active:not-sr-only because the element stays hidden on focus", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="sr-only active:not-sr-only">Submit</button>')
  })

  test("fails with hover:not-sr-only because hover does not reveal keyboard focus", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="sr-only hover:not-sr-only">Submit</button>')
  })

  test("matches exact class tokens only", () => {
    assertNoOffenses('<button class="sr-only-label not-sr-only-ish">Submit</button>')
  })

  test("recognizes sr-only separated by tabs and newlines", () => {
    expectOffense("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")

    assertOffenses('<button class="btn\n\tsr-only\tprimary">Submit</button>')
  })

  test("treats class names as case-sensitive", () => {
    assertNoOffenses('<button class="SR-ONLY">Submit</button>')
  })

  test("does not flag input elements", () => {
    assertNoOffenses('<input class="sr-only" type="file" />')
  })

  test("does not flag text, checkbox, or radio inputs", () => {
    assertNoOffenses(dedent`
      <input class="sr-only" type="text">
      <input class="sr-only" type="checkbox">
      <input class="sr-only" type="radio">
    `)
  })

  test("does not flag an input with tabindex", () => {
    assertNoOffenses('<input class="sr-only" tabindex="0">')
  })

  test("does not flag an input with a dynamic type", () => {
    assertNoOffenses('<input class="sr-only" type="<%= input_type %>">')
  })

  test("skips mixed ERB class attributes", () => {
    assertNoOffenses('<button class="sr-only <%= additional_classes %>">Submit</button>')
  })

  describe("inside visually hidden ancestors", () => {
    test("fails for a button inside a visually hidden div", () => {
      expectOffense("The keyboard-focusable `<button>` element is inside a `<div>` hidden by `sr-only`, so sighted keyboard users may think focus was lost. Remove `sr-only` from the ancestor or add `focus-within:not-sr-only` to reveal its contents when they receive focus.")

      assertOffenses('<div class="sr-only"><button>Submit</button></div>')
    })

    test("reports the innermost visually hidden ancestor", () => {
      expectOffense("The keyboard-focusable `<button>` element is inside a `<section>` hidden by `sr-only`, so sighted keyboard users may think focus was lost. Remove `sr-only` from the ancestor or add `focus-within:not-sr-only` to reveal its contents when they receive focus.")

      assertOffenses('<div class="sr-only"><section class="sr-only"><button>Submit</button></section></div>')
    })

    test("passes when focus-within reveals the hidden ancestor", () => {
      assertNoOffenses('<div class="sr-only focus-within:not-sr-only"><button>Submit</button></div>')
    })

    test("passes when a prefixed focus-within variant reveals the hidden ancestor", () => {
      assertNoOffenses('<div class="sr-only md:focus-within:not-sr-only"><button>Submit</button></div>')
    })

    test("fails when focus only reveals the ancestor on its own focus", () => {
      expectOffense("The keyboard-focusable `<button>` element is inside a `<div>` hidden by `sr-only`, so sighted keyboard users may think focus was lost. Remove `sr-only` from the ancestor or add `focus-within:not-sr-only` to reveal its contents when they receive focus.")

      assertOffenses('<div class="sr-only focus:not-sr-only"><button>Submit</button></div>')
    })

    test("still fails when an outer hidden ancestor is not revealed", () => {
      expectOffense("The keyboard-focusable `<button>` element is inside a `<div>` hidden by `sr-only`, so sighted keyboard users may think focus was lost. Remove `sr-only` from the ancestor or add `focus-within:not-sr-only` to reveal its contents when they receive focus.")

      assertOffenses('<div class="sr-only"><section class="sr-only focus-within:not-sr-only"><button>Submit</button></section></div>')
    })

    test("continues to exclude inputs inside a hidden ancestor", () => {
      assertNoOffenses('<div class="sr-only"><input type="text"></div>')
    })
  })

  describe("across call sites", () => {
    const partial = "app/views/shared/_hidden_control.html.erb"

    const config = Config.fromObject({
      linter: {
        rules: {
          "a11y-no-visually-hidden-interactive-elements": { enabled: true },
        },
      },
    })

    function offensesFor(context: ReturnType<typeof renderedFrom>, source = '<button class="sr-only">Submit</button>') {
      const linter = new Linter(
        Herb,
        [A11yNoVisuallyHiddenInteractiveElementsRule],
        config,
      )

      return linter.lint(source, context).offenses
    }

    test("omits the call chain when the element itself establishes the offense", () => {
      const [offense] = offensesFor(
        renderedFrom(partial, ["html", "body", "main"]),
      )

      expect(offense.renderedFrom).toBeUndefined()
      expect(offense.message).toBe("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")
    })

    test("omits the call chain when direct offenses have multiple call sites", () => {
      const [offense] = offensesFor(
        renderedFrom(
          partial,
          ["html", "body", "main"],
          ["html", "body", "aside"],
        ),
      )

      expect(offense.renderedFrom).toBeUndefined()
      expect(offense.message).toBe("The keyboard-focusable `<button>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus.")
    })

    test("omits the call chain when nothing renders the file", () => {
      const [offense] = offensesFor(renderedFromNowhere(partial))

      expect(offense.renderedFrom).toBeUndefined()
    })

    test("omits the external call chain for a whole document", () => {
      const [offense] = offensesFor(
        renderedFrom(partial, ["html", "body", "main"]),
        '<html><body><button class="sr-only">Submit</button></body></html>',
      )

      expect(offense.renderedFrom).toBeUndefined()
    })

    test("omits the surrounding call chain inside content_for", () => {
      const [offense] = offensesFor(
        renderedFrom(partial, ["html", "body", "main"]),
        '<%= content_for :actions do %><button class="sr-only">Submit</button><% end %>',
      )

      expect(offense.renderedFrom).toBeUndefined()
    })

    test("omits the call chain from every direct offense in the partial", () => {
      const offenses = offensesFor(
        renderedFrom(partial, ["html", "body", "main"]),
        '<button class="sr-only">Save</button><a class="sr-only" href="/cancel">Cancel</a>',
      )

      expect(offenses).toHaveLength(2)
      expect(offenses.every((offense) => offense.renderedFrom === undefined)).toBe(true)
    })
  })
})
