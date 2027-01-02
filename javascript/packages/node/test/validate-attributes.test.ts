import { readFileSync } from "fs"
import { resolve } from "path"
import { parse } from "yaml"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb, HerbWarning, InvalidAttributeValueWarning, MisplacedAttributeWarning, UnknownAttributeWarning } from "../src/index.js"

interface Example {
  name: string
  source: string
  action_view_helpers?: boolean
  warnings: Record<string, string | null>[]
}

const examplesPath = resolve(__dirname, "../../../../test/fixtures/validate_attributes.yml")
const { examples } = parse(readFileSync(examplesPath, "utf-8")) as { examples: Example[] }

function serialize(warning: HerbWarning) {
  const { start, end } = warning.location

  return { ...warning.toJSON(), location: `${start.line}:${start.column}-${end.line}:${end.column}` }
}

describe("validate_attributes", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test.each(examples)("$name", ({ source, action_view_helpers = false, warnings }) => {
    const result = Herb.parse(source, { validate_attributes: true, action_view_helpers })

    expect(result.warnings.map(serialize)).toEqual(warnings)
  })

  test("attributes are not checked by default", () => {
    const result = Herb.parse('<input plceholder="Name">')

    expect(result.warnings).toEqual([])
    expect(result.options.validate_attributes).toBe(false)
  })

  test("warnings do not make a parse fail", () => {
    const result = Herb.parse('<input plceholder="Name">', { validate_attributes: true })

    expect(result.successful).toBe(true)
    expect(result.options.validate_attributes).toBe(true)
  })

  test("warnings have a class for each type", () => {
    const { warnings } = Herb.parse('<input plceholder="Name" href="/" type="foo">', { validate_attributes: true })

    expect(warnings.map((warning) => warning.constructor)).toEqual([
      UnknownAttributeWarning,
      MisplacedAttributeWarning,
      InvalidAttributeValueWarning,
    ])
  })
})
