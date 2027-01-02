import { describe, test, expect, beforeAll, vi } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { ParseCache } from "../src/parse-cache.js"
import { Linter } from "../src/linter.js"
import { ERBNoSleepRule, ERBNoUnusedLiteralsRule, HTMLNoSelfClosingRule, HTMLTagNameLowercaseRule } from "../src/rules/index.js"
import { isWhitespaceNode } from "@herb-tools/core"
import type { HTMLElementNode } from "@herb-tools/core"

describe("ParseCache", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("returns a ParseResult", () => {
    const cache = new ParseCache(Herb)
    const result = cache.get("<div></div>")

    expect(result).toBeDefined()
    expect(result.value).toBeDefined()
  })

  test("returns the same result for the same source", () => {
    const cache = new ParseCache(Herb)
    const result1 = cache.get("<div></div>")
    const result2 = cache.get("<div></div>")

    expect(result1).toBe(result2)
  })

  test("returns different results for different sources", () => {
    const cache = new ParseCache(Herb)
    const result1 = cache.get("<div></div>")
    const result2 = cache.get("<span></span>")

    expect(result1).not.toBe(result2)
  })

  test("returns different results for different parser options", () => {
    const cache = new ParseCache(Herb)
    const result1 = cache.get("<div></div>")
    const result2 = cache.get("<div></div>", { strict: false })

    expect(result1).not.toBe(result2)
  })

  test("returns the same result for equivalent parser options", () => {
    const cache = new ParseCache(Herb)
    const result1 = cache.get("<div></div>", { strict: false })
    const result2 = cache.get("<div></div>", { strict: false })

    expect(result1).toBe(result2)
  })

  test("clear() removes all cached results", () => {
    const cache = new ParseCache(Herb)
    const result1 = cache.get("<div></div>")

    cache.clear()

    const result2 = cache.get("<div></div>")

    expect(result1).not.toBe(result2)
  })

  describe("resolveOptions", () => {
    test("returns default options when no overrides given", () => {
      const cache = new ParseCache(Herb)
      const options = cache.resolveOptions({})

      expect(options).toEqual({
        track_whitespace: true,
        track_locations: true,
        analyze: true,
        prism_nodes: false,
        prism_nodes_deep: false,
        prism_program: false,
        render_nodes: false,
        strict: true,
        strict_locals: false,
        herb_directives: false,
        iteration_nodes: false,
        action_view_helpers: false,
        dot_notation_tags: false,
        transform_conditionals: false,
        validate_attributes: false,
        html: true,
        erb_openers: [],
        ruby_version: "4.0",
        timeout: 1000,
        max_errors: 25,
      })
    })

    test("uses the erb openers the config asks for", () => {
      const cache = new ParseCache(Herb, { erb_openers: ["graphql"] })
      const options = cache.resolveOptions({})

      expect(options.erb_openers).toEqual(["graphql"])
    })

    test("lets a caller override the erb openers from the config", () => {
      const cache = new ParseCache(Herb, { erb_openers: ["graphql"] })
      const options = cache.resolveOptions({ erb_openers: ["herb"] })

      expect(options.erb_openers).toEqual(["herb"])
    })

    test("parses a configured opener as a tag whose body is not Ruby", () => {
      const cache = new ParseCache(Herb, { erb_openers: ["graphql"] })
      const source = "<%graphql query Products($first: Int!) { products(first: $first) { id } } %>"

      expect(cache.get(source).recursiveErrors()).toEqual([])
      expect(new ParseCache(Herb).get(source).recursiveErrors().length).toBeGreaterThan(0)
    })

    test("allows overriding strict mode", () => {
      const cache = new ParseCache(Herb)
      const options = cache.resolveOptions({ strict: false })

      expect(options).toEqual({
        track_whitespace: true,
        track_locations: true,
        analyze: true,
        prism_nodes: false,
        prism_nodes_deep: false,
        prism_program: false,
        render_nodes: false,
        strict: false,
        strict_locals: false,
        herb_directives: false,
        iteration_nodes: false,
        action_view_helpers: false,
        dot_notation_tags: false,
        transform_conditionals: false,
        validate_attributes: false,
        html: true,
        erb_openers: [],
        ruby_version: "4.0",
        timeout: 1000,
        max_errors: 25,
      })
    })

    test("allows overriding track_whitespace", () => {
      const cache = new ParseCache(Herb)
      const options = cache.resolveOptions({ track_whitespace: false })

      expect(options).toEqual({
        track_whitespace: false,
        track_locations: true,
        analyze: true,
        prism_nodes: false,
        prism_nodes_deep: false,
        prism_program: false,
        render_nodes: false,
        strict: true,
        strict_locals: false,
        herb_directives: false,
        iteration_nodes: false,
        action_view_helpers: false,
        dot_notation_tags: false,
        transform_conditionals: false,
        validate_attributes: false,
        html: true,
        erb_openers: [],
        ruby_version: "4.0",
        timeout: 1000,
        max_errors: 25,
      })
    })

    test("allows overriding multiple options", () => {
      const cache = new ParseCache(Herb)
      const options = cache.resolveOptions({ strict: false, analyze: false })

      expect(options).toEqual({
        track_whitespace: true,
        track_locations: true,
        analyze: false,
        prism_nodes: false,
        prism_nodes_deep: false,
        prism_program: false,
        render_nodes: false,
        strict: false,
        strict_locals: false,
        herb_directives: false,
        iteration_nodes: false,
        action_view_helpers: false,
        dot_notation_tags: false,
        transform_conditionals: false,
        validate_attributes: false,
        html: true,
        erb_openers: [],
        ruby_version: "4.0",
        timeout: 1000,
        max_errors: 25,
      })
    })
  })

  describe("share", () => {
    test("widens options that only differ in prism_nodes and prism_program", () => {
      const cache = new ParseCache(Herb)
      const shared = cache.share([{}, { prism_nodes: true }, { prism_program: true }])

      expect(shared.map(options => [options.prism_nodes, options.prism_program])).toEqual([
        [true, true],
        [true, true],
        [true, true],
      ])

      expect(cache.get("<%= user.name %>", shared[0])).toBe(cache.get("<%= user.name %>", shared[2]))
    })

    test("keeps options that change the tree apart", () => {
      const cache = new ParseCache(Herb)
      const shared = cache.share([{ prism_nodes: true }, { strict_locals: true }, { strict_locals: true, prism_program: true }])

      expect(shared.map(options => [options.strict_locals, options.prism_nodes, options.prism_program])).toEqual([
        [false, true, false],
        [true, false, true],
        [true, false, true],
      ])
    })

    test("leaves options alone when nothing asks for Prism nodes", () => {
      const cache = new ParseCache(Herb)

      expect(cache.share([{}, { strict: false }])).toEqual([cache.resolveOptions({}), cache.resolveOptions({ strict: false })])
    })
  })

  test("parses with track_whitespace enabled by default", () => {
    const cache = new ParseCache(Herb)
    const result = cache.get("<div></div >")
    const children = result.value.children

    expect(children.length).toBeGreaterThan(0)

    const div = children[0] as HTMLElementNode

    expect(div).toBeDefined()
    expect(div.close_tag).toBeDefined()
    expect(div.close_tag?.childNodes()).toHaveLength(1)
    expect(isWhitespaceNode(div.close_tag?.compactChildNodes()[0])).toBeTruthy()
  })

  describe("lifetime within a Linter", () => {
    const first = "<SPAN>first</SPAN>"
    const second = "<SPAN>second</SPAN>"

    const cacheOf = (linter: Linter) => (linter as any).parseCache as ParseCache

    test("doesn't retain the previous source after another lint()", () => {
      const linter = new Linter(Herb)
      const cache = cacheOf(linter)

      linter.lint(first)

      const cachedFirst = cache.get(first)

      linter.lint(second)

      expect(cache.get(first)).not.toBe(cachedFirst)
    })

    test("doesn't retain the previous source after another autofix()", () => {
      const linter = new Linter(Herb)
      const cache = cacheOf(linter)

      linter.autofix(first)

      const cachedFirst = cache.get(first)

      linter.autofix(second)

      expect(cache.get(first)).not.toBe(cachedFirst)
    })

    test("doesn't serve the mutated AST of a previous autofix() to lint()", () => {
      const source = `<div class='foo'   id=''>\n<img src="logo.png">\n</div>\n`
      const linter = new Linter(Herb)

      const before = linter.lint(source).offenses.map(offense => offense.rule)

      linter.autofix(source)

      expect(linter.lint(source).offenses.map(offense => offense.rule)).toEqual(before)
    })

    test("doesn't serve the mutated AST of a previous autofix() to another autofix()", () => {
      const source = `<div class='foo'   id=''>\n<img src="logo.png">\n</div>\n`
      const linter = new Linter(Herb)

      const first = linter.autofix(source)
      const second = linter.autofix(source)

      expect(second.source).toBe(first.source)
      expect(second.fixed.map(offense => offense.rule)).toEqual(first.fixed.map(offense => offense.rule))
    })

    test("parses once for rules that only differ in prism_nodes and prism_program", () => {
      const linter = new Linter(Herb, [ERBNoSleepRule, ERBNoUnusedLiteralsRule, HTMLNoSelfClosingRule, HTMLTagNameLowercaseRule])
      const parseSpy = vi.spyOn(Herb, "parse")

      try {
        linter.lint("<div><%= user.name %></div>", { framework: "ruby" })

        expect(parseSpy.mock.calls.map(([, options]) => [options?.prism_nodes, options?.prism_program, options?.action_view_helpers])).toEqual([
          [true, true, false],
        ])
      } finally {
        parseSpy.mockRestore()
      }
    })

    test("still reuses parse results across rules within a single lint()", () => {
      const linter = new Linter(Herb)
      const parseSpy = vi.spyOn(Herb, "parse")

      try {
        linter.lint("<div>hello</div>")

        expect(parseSpy.mock.calls.length).toBeGreaterThan(0)
        expect(parseSpy.mock.calls.length).toBeLessThan(linter.getRuleCount())
      } finally {
        parseSpy.mockRestore()
      }
    })
  })
})
