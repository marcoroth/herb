import dedent from "dedent"
import { beforeAll, describe, expect, test } from "vitest"

import { MATHML_ELEMENTS } from "@herb-tools/core"
import { Herb } from "@herb-tools/node-wasm"

import { MathMLNoDeprecatedTagsRule, DEPRECATED_MATHML_ELEMENT_REPLACEMENTS } from "../../src/rules/mathml-no-deprecated-tags.js"
import { HTMLNoObsoleteTagsRule } from "../../src/rules/html-no-obsolete-tags.js"
import { SVGNoDeprecatedTagsRule } from "../../src/rules/svg-no-deprecated-tags.js"
import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(MathMLNoDeprecatedTagsRule)

const PARTIAL = "app/views/shared/_formula.html.erb"
const MFENCED_MESSAGE = "MathML element `<mfenced>` is deprecated. Use `<mrow>` with an `<mo>` for each fence and separator instead."

describe("mathml-no-deprecated-tags", () => {
  test("passes for supported MathML elements", () => {
    expectNoOffenses(dedent`
      <math>
        <mrow>
          <mo>(</mo>
          <mi>x</mi>
          <mo>,</mo>
          <mfrac><mn>1</mn><mn>2</mn></mfrac>
          <mo>)</mo>
        </mrow>
      </math>
    `)
  })

  test("passes for an empty math element", () => {
    expectNoOffenses(`<math></math>`)
  })

  test("reports maction", () => {
    expectError("MathML element `<maction>` is deprecated. Use JavaScript to make the formula interactive instead.", [2, 3])

    assertOffenses(dedent`
      <math>
        <maction actiontype="toggle"><mi>x</mi><mi>y</mi></maction>
      </math>
    `)
  })

  test("reports malignmark", () => {
    expectError("MathML element `<malignmark>` is deprecated. Align the content with the columns of an `<mtable>` instead.")

    assertOffenses(`<math><mi><malignmark></malignmark>x</mi></math>`)
  })

  test("reports mfenced", () => {
    expectError(MFENCED_MESSAGE, [2, 3])

    assertOffenses(dedent`
      <math>
        <mfenced><mi>x</mi><mi>y</mi></mfenced>
      </math>
    `)
  })

  test("reports mglyph", () => {
    expectError("MathML element `<mglyph>` is deprecated. Use an `<img>` inside `<mtext>` instead.")

    assertOffenses(`<math><mi><mglyph src="symbol.png" alt="symbol"></mglyph></mi></math>`)
  })

  test("reports mlabeledtr", () => {
    expectError("MathML element `<mlabeledtr>` is deprecated. Use `<mtr>` with the label in its own `<mtd>` instead.")

    assertOffenses(dedent`
      <math>
        <mtable>
          <mlabeledtr><mtd><mtext>(1)</mtext></mtd><mtd><mi>x</mi></mtd></mlabeledtr>
        </mtable>
      </math>
    `)
  })

  test("reports none", () => {
    expectError("MathML element `<none>` is deprecated. Use an empty `<mrow>` instead.")

    assertOffenses(`<math><mmultiscripts><mi>X</mi><mi>a</mi><none></none></mmultiscripts></math>`)
  })

  test("reports self-closing elements", () => {
    expectError("MathML element `<none>` is deprecated. Use an empty `<mrow>` instead.")

    assertOffenses(`<math><mmultiscripts><mi>X</mi><mi>a</mi><none /></mmultiscripts></math>`)
  })

  test("reports nested deprecated elements", () => {
    expectError(MFENCED_MESSAGE, [2, 3])
    expectError(MFENCED_MESSAGE, [3, 5])

    assertOffenses(dedent`
      <math>
        <mfenced>
          <mfenced><mi>x</mi></mfenced>
        </mfenced>
      </math>
    `)
  })

  test("matches element names case-insensitively", () => {
    expectError("MathML element `<MFENCED>` is deprecated. Use `<mrow>` with an `<mo>` for each fence and separator instead.")

    assertOffenses(`<MATH><MFENCED><mi>x</mi></MFENCED></MATH>`)
  })

  test("ignores matching element names outside math", () => {
    expectNoOffenses(dedent`
      <math><mi>x</mi></math>

      <div>
        <mfenced></mfenced>
        <none></none>
      </div>
    `)
  })

  test("ignores deprecated element names in comments and text", () => {
    expectNoOffenses(dedent`
      <math>
        <!-- <mfenced></mfenced> -->
        <%# <mfenced></mfenced> %>
        <mtext>mfenced</mtext>
      </math>
    `)
  })

  test("reports elements inside ERB control flow", () => {
    expectError(MFENCED_MESSAGE, [3, 5])
    expectError("MathML element `<none>` is deprecated. Use an empty `<mrow>` instead.", [5, 5])

    assertOffenses(dedent`
      <math>
        <% if fenced? %>
          <mfenced><mi><%= variable %></mi></mfenced>
        <% else %>
          <none></none>
        <% end %>
      </math>
    `)
  })

  test("reports tag helpers inside math", () => {
    expectError(MFENCED_MESSAGE)
    expectError("MathML element `<none>` is deprecated. Use an empty `<mrow>` instead.")

    assertOffenses(dedent`
      <math>
        <%= tag.mfenced "x" %>
        <%= content_tag :none, "" %>
      </math>
    `)
  })

  test("reports elements inside a math tag helper", () => {
    expectError(MFENCED_MESSAGE)

    assertOffenses(dedent`
      <%= tag.math do %>
        <mfenced><mi>x</mi></mfenced>
      <% end %>
    `)
  })

  describe("replacements", () => {
    test("names a replacement for exactly the deprecated MathML elements", () => {
      const deprecated = MATHML_ELEMENTS.filter(element => element.isDeprecated).map(element => element.name)

      expect(Object.keys(DEPRECATED_MATHML_ELEMENT_REPLACEMENTS).sort()).toEqual(deprecated.sort())
    })
  })

  describe("with the raw linter", () => {
    beforeAll(async () => {
      await Herb.load()
    })

    test("marks offenses as deprecated", () => {
      const linter = new Linter(Herb, [MathMLNoDeprecatedTagsRule])
      const result = linter.lint("<math><mfenced></mfenced></math>")

      expect(result.offenses.map(offense => offense.tags)).toEqual([["deprecated"]])
    })

    test("is the only deprecated tag rule that reports MathML elements", () => {
      const linter = new Linter(Herb, [HTMLNoObsoleteTagsRule, MathMLNoDeprecatedTagsRule, SVGNoDeprecatedTagsRule])
      const result = linter.lint("<math><mfenced></mfenced></math>")

      expect(result.offenses.map(offense => offense.rule)).toEqual(["mathml-no-deprecated-tags"])
    })
  })

  describe("across call sites", () => {
    test("reports deprecated tags when every call site renders the file inside math", () => {
      expectError(MFENCED_MESSAGE)

      assertOffenses(`<mfenced></mfenced>`, renderedFrom(PARTIAL, ["html", "body", "math"]))
    })

    test("reports deprecated tags inside a block that only names a parameter like a detached helper", () => {
      expectError(MFENCED_MESSAGE)

      assertOffenses(`<% tap do |capture| %><mfenced></mfenced><% end %>`, renderedFrom(PARTIAL, ["html", "body", "math"]))
    })

    test("stays quiet when only some call sites supply math", () => {
      expectNoOffenses(`<mfenced></mfenced>`, renderedFrom(PARTIAL, ["html", "body", "math"], ["html", "body", "div"]))
    })

    test("stays quiet when nothing renders the file", () => {
      expectNoOffenses(`<mfenced></mfenced>`, renderedFromNowhere(PARTIAL))
    })
  })
})
