import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import {
  DEPRECATED_SVG_ELEMENTS,
  SVGNoDeprecatedTagsRule,
} from "../../src/rules/svg-no-deprecated-tags.js"
import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import {
  renderedFrom,
  renderedFromNowhere,
} from "../helpers/partial-caller-context.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(
  SVGNoDeprecatedTagsRule,
)

const PARTIAL = "app/views/shared/_icon.html.erb"

describe("svg-no-deprecated-tags", () => {
  test("passes for supported SVG elements", () => {
    assertNoOffenses(`
      <svg>
        <text x="0" y="20">Hello, SVG</text>
        <use href="#glyph" />
        <path d="M 0 0 L 10 10" />
      </svg>
    `)
  })

  test("reports every element removed from SVG 2", () => {
    for (const tagName of DEPRECATED_SVG_ELEMENTS) {
      expectOffense(`SVG element \`<${tagName}>\` is deprecated and no longer supported in modern browsers.`)
    }

    assertOffenses(`
      <svg>
        ${DEPRECATED_SVG_ELEMENTS.map((tagName) => `<${tagName} />`).join("\n")}
      </svg>
    `)
  })

  test("matches deprecated element names case-insensitively", () => {
    expectOffense("SVG element `<GLYPHREF>` is deprecated and no longer supported in modern browsers.")
    expectOffense("SVG element `<ALTGLYPH>` is deprecated and no longer supported in modern browsers.")

    assertOffenses(`
      <svg>
        <GLYPHREF />
        <ALTGLYPH />
      </svg>
    `)
  })

  test("ignores matching element names outside SVG", () => {
    assertNoOffenses(`
      <div>
        <glyphRef />
        <altGlyph />
      </div>
    `)
  })

  test("reports deprecated tag helpers inside SVG", () => {
    expectOffense("SVG element `<glyphRef>` is deprecated and no longer supported in modern browsers.")
    expectOffense("SVG element `<altGlyph>` is deprecated and no longer supported in modern browsers.")

    assertOffenses(`
      <svg>
        <%= tag.glyphRef xlink_href: "#glyph" %>
        <%= content_tag :altGlyph, "Fallback" %>
      </svg>
    `)
  })

  describe("with the raw linter", () => {
    beforeAll(async () => {
      await Herb.load()
    })

    test("marks offenses as deprecated", () => {
      const linter = new Linter(Herb, [SVGNoDeprecatedTagsRule])
      const result = linter.lint("<svg><glyphRef /></svg>")

      expect(result.offenses).toHaveLength(1)
      expect(result.offenses[0].tags).toEqual(["deprecated"])
      expect(result.offenses[0].severity).toBe("error")
    })
  })

  describe("across call sites", () => {
    test("reports deprecated tags when every call site renders the file inside an svg", () => {
      expectOffense("SVG element `<glyphRef>` is deprecated and no longer supported in modern browsers.")

      assertOffenses(
        `<glyphRef />`,
        renderedFrom(PARTIAL, ["html", "body", "svg"]),
      )
    })

    test("stays quiet when only some call sites supply an svg", () => {
      assertNoOffenses(
        `<glyphRef />`,
        renderedFrom(PARTIAL, ["html", "body", "svg"], ["html", "body", "div"]),
      )
    })

    test("stays quiet when nothing renders the file", () => {
      assertNoOffenses(`<glyphRef />`, renderedFromNowhere(PARTIAL))
    })
  })
})
