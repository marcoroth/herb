import { describe, test, expect, beforeAll } from "vitest"
import dedent from "dedent"

import { Herb } from "@herb-tools/node-wasm"

import { Formatter } from "../src/formatter.js"
import { ClassicEngine, DocIREngine, DEFAULT_ENGINE, resolveEngine, availableEngines } from "../src/engines/index.js"

import type { FormatterEngine, FormatterEngineContext, FormatterEngineResult } from "../src/engine.js"

describe("@herb-tools/formatter - engines", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("defaults to the classic engine", () => {
    expect(DEFAULT_ENGINE).toBe("classic")
    expect(resolveEngine().name).toBe("classic")
    expect(resolveEngine().experimental).toBe(false)
  })

  test("resolves every registered engine by name", () => {
    expect(availableEngines()).toEqual(["classic", "doc-ir"])
    expect(resolveEngine("classic")).toBeInstanceOf(ClassicEngine)
    expect(resolveEngine("doc-ir")).toBeInstanceOf(DocIREngine)
  })

  test("marks the Doc-IR engine experimental", () => {
    expect(resolveEngine("doc-ir").experimental).toBe(true)
  })

  test("falls back to the default engine for an unknown name", () => {
    expect(resolveEngine("nonsense" as never).name).toBe(DEFAULT_ENGINE)
  })

  test("both engines satisfy the engine contract", () => {
    for (const engine of [new ClassicEngine(), new DocIREngine()] satisfies FormatterEngine[]) {
      expect(typeof engine.name).toBe("string")
      expect(typeof engine.experimental).toBe("boolean")
      expect(typeof engine.print).toBe("function")
    }
  })

  test("a custom engine can replace the implementation", () => {
    class UppercaseEngine implements FormatterEngine {
      readonly name = "uppercase"
      readonly experimental = true

      print({ source }: FormatterEngineContext): FormatterEngineResult {
        return { output: source.toUpperCase() }
      }
    }

    const engine = new UppercaseEngine()
    const result = engine.print({ node: Herb.parse("<div>hi</div>").value, source: "<div>hi</div>", options: { indentWidth: 2, indentStyle: "space", maxLineLength: 80, printer: "classic", preRewriters: [], postRewriters: [] }, herb: Herb })

    expect(result.output).toBe("<DIV>HI</DIV>")
  })

  test("the engine choice reaches Formatter.format", () => {
    const formatter = new Formatter(Herb)
    const source = dedent`
      <div class="wrapper">
        <%= tag.span do %>stays on one line<% end %>
      </div>
    ` + "\n"

    expect(formatter.format(source, { printer: "classic" })).toContain("<%= tag.span do %>\n")
    expect(formatter.format(source, { printer: "doc-ir" })).toContain("<%= tag.span do %>stays on one line<% end %>")
  })
})
