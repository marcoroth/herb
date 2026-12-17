import { describe, test, expect, beforeAll } from "vitest"
import dedent from "dedent"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { ERBNoUnsafeScriptInterpolationRule } from "../../src/rules/erb-no-unsafe-script-interpolation.js"

describe("erb-no-unsafe-script-interpolation autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("outputs to_json raw in Action View", () => {
    const input = dedent`
      <script>
        i18n.defaultLocale = <%= I18n.default_locale.to_json %>;
        i18n.locale = <%= I18n.locale.to_json %>;
      </script>
    `

    const expected = dedent`
      <script>
        i18n.defaultLocale = <%== I18n.default_locale.to_json %>;
        i18n.locale = <%== I18n.locale.to_json %>;
      </script>
    `

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("outputs json_escape raw in Hanami", () => {
    const input = `<script>var data = <%= json_escape(data.to_json) %>;</script>`
    const expected = `<script>var data = <%== json_escape(data.to_json) %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "hanami" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("outputs script-safe to_json with <%= in Erubi", () => {
    const input = `<script>var data = <%== data.to_json(script_safe: true) %>;</script>`
    const expected = `<script>var data = <%= data.to_json(script_safe: true) %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "ruby", templateEngine: "erubi" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("leaves unserialized output for a manual fix", () => {
    const input = `<script>var name = "<%= user.name %>";</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("leaves raw to_json without script_safe for a manual fix in Hanami", () => {
    const input = `<script>var data = <%== data.to_json %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "hanami" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("leaves json_escape on a value that is not JSON for a manual fix", () => {
    const input = `<script>var data = <%= json_escape(user.name) %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("leaves to_json inside JavaScript string literals for a manual fix", () => {
    const input = dedent`
      <script>
        var single = '<%= user.name.to_json %>';
        var double = "<%= user.name.to_json %>";
        var template = \`Hello <%= user.name.to_json %>\`;
        var escaped = 'it\'s <%= user.name.to_json %>';
        var data = <%= user.data.to_json %>;
      </script>
    `

    const expected = dedent`
      <script>
        var single = '<%= user.name.to_json %>';
        var double = "<%= user.name.to_json %>";
        var template = \`Hello <%= user.name.to_json %>\`;
        var escaped = 'it\'s <%= user.name.to_json %>';
        var data = <%== user.data.to_json %>;
      </script>
    `

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(4)
  })

  test("ignores quotes in JavaScript comments", () => {
    const input = dedent`
      <script>
        // don't break the locale
        /* it's "quoted" */
        i18n.locale = <%= I18n.locale.to_json %>;
      </script>
    `

    const expected = dedent`
      <script>
        // don't break the locale
        /* it's "quoted" */
        i18n.locale = <%== I18n.locale.to_json %>;
      </script>
    `

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("leaves to_json without script_safe for a manual fix in Hanami", () => {
    const input = `<script>var data = <%= data.to_json %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "hanami" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("keeps <%== on to_json without script_safe in Erubi", () => {
    const input = `<script>var data = <%== data.to_json %>;</script>`

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "ruby", templateEngine: "erubi" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("leaves to_json inside JavaScript comments for a manual fix", () => {
    const input = dedent`
      <script>
        /* <%= user.name.to_json %> */
        // <%= user.name.to_json %>
        var data = <%= user.data.to_json %>;
      </script>
    `

    const expected = dedent`
      <script>
        /* <%= user.name.to_json %> */
        // <%= user.name.to_json %>
        var data = <%== user.data.to_json %>;
      </script>
    `

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(2)
  })

  test("leaves to_json that turns off ActiveSupport escaping for a manual fix", () => {
    const input = dedent`
      <script>
        var a = <%= user.name.to_json(escape: false) %>;
        var b = <%= user.name.to_json(escape_html_entities: false) %>;
        var c = <%= user.name.to_json(escape_html_entities: escape?) %>;
        var d = <%= json_escape(user.name.to_json(escape: false)) %>;
        var e = <%= user.name.to_json(escape_html_entities: true) %>;
      </script>
    `

    const expected = dedent`
      <script>
        var a = <%= user.name.to_json(escape: false) %>;
        var b = <%= user.name.to_json(escape_html_entities: false) %>;
        var c = <%= user.name.to_json(escape_html_entities: escape?) %>;
        var d = <%== json_escape(user.name.to_json(escape: false)) %>;
        var e = <%== user.name.to_json(escape_html_entities: true) %>;
      </script>
    `

    const linter = new Linter(Herb, [ERBNoUnsafeScriptInterpolationRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(3)
  })
})
