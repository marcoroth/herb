import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { fixabilityFor } from "../../src/fixability.js"
import { TurboPermanentNoMisleadingValueRule } from "../../src/rules/turbo-permanent-no-misleading-value.js"

describe("turbo-permanent-no-misleading-value autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("removes `\"true\"` value", () => {
    const input = '<div id="cart" data-turbo-permanent="true">1 item</div>'
    const expected = '<div id="cart" data-turbo-permanent>1 item</div>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("removes `\"false\"` value", () => {
    const input = '<div id="cart" data-turbo-permanent="false">1 item</div>'
    const expected = '<div id="cart" data-turbo-permanent>1 item</div>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("removes empty string value", () => {
    const input = '<div id="cart" data-turbo-permanent="">1 item</div>'
    const expected = '<div id="cart" data-turbo-permanent>1 item</div>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("removes arbitrary value", () => {
    const input = '<div id="cart" data-turbo-permanent="foo">1 item</div>'
    const expected = '<div id="cart" data-turbo-permanent>1 item</div>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("leaves valueless attribute untouched", () => {
    const input = '<div id="cart" data-turbo-permanent>1 item</div>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
  })

  test("leaves `turbo_permanent: true` on ActionView tag helpers untouched", () => {
    const input = '<%= tag.div id: "cart", data: { turbo_permanent: true } %>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("reports but does not rewrite ActionView tag helpers", () => {
    const input = '<%= tag.div id: "cart", data: { turbo_permanent: false } %>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("reports ActionView tag helper offenses as not autocorrectable", () => {
    const html = '<div id="cart" data-turbo-permanent="false">1 item</div>'
    const helper = '<%= tag.div id: "cart", data: { turbo_permanent: false } %>'

    const linter = new Linter(Herb, [TurboPermanentNoMisleadingValueRule])
    const htmlOffense = linter.autofix(html, { framework: "actionview" }).fixed[0]
    const helperOffense = linter.autofix(helper, { framework: "actionview" }).unfixed[0]

    expect(fixabilityFor(htmlOffense, TurboPermanentNoMisleadingValueRule)).toEqual({ autocorrectable: true, unsafeAutocorrectable: false })
    expect(fixabilityFor(helperOffense, TurboPermanentNoMisleadingValueRule)).toEqual({ autocorrectable: false, unsafeAutocorrectable: false })
  })
})
