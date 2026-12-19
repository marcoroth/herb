import { describe, test, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { RubyHelperOptionNode, RubyHelperOptionsNode } from "@herb-tools/core"

import { expectNodeToPrint, location } from "../helpers/printer-test-helpers.js"

describe("RubyHelperOptionsNode Printing", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("prints the options as written", () => {
    const node = RubyHelperOptionsNode.build({
      location,
      content: 'rel: "external", **options',
      options: [
        RubyHelperOptionNode.build({ location, role: "keyword", key: "rel", key_type: "symbol", value: '"external"' }),
        RubyHelperOptionNode.build({ location, role: "splat", key: "", key_type: "", value: "options" }),
      ],
    })

    expectNodeToPrint(node, 'rel: "external", **options')
  })

  test("prints a hash argument with its braces", () => {
    const node = RubyHelperOptionsNode.build({
      location,
      content: "{ **options }",
      options: [RubyHelperOptionNode.build({ location, role: "splat", key: "", key_type: "", value: "options" })],
    })

    expectNodeToPrint(node, "{ **options }")
  })
})
