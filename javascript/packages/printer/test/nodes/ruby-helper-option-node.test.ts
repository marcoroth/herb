import { describe, test, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { RubyHelperOptionNode } from "@herb-tools/core"

import { expectNodeToPrint, location } from "../helpers/printer-test-helpers.js"

describe("RubyHelperOptionNode Printing", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("can print a symbol keyword", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "keyword",
      key: "id",
      key_type: "symbol",
      value: "name"
    })

    expectNodeToPrint(node, "id: name")
  })

  test("can print a string keyword", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "keyword",
      key: "data-controller",
      key_type: "string",
      value: '"list"'
    })

    expectNodeToPrint(node, "'data-controller' => \"list\"")
  })

  test("quotes a symbol key that is not a Ruby label", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "keyword",
      key: "data-foo",
      key_type: "symbol",
      value: '"x"'
    })

    expectNodeToPrint(node, "'data-foo': \"x\"")
  })

  test("keeps a predicate symbol key bare", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "keyword",
      key: "open?",
      key_type: "symbol",
      value: "true"
    })

    expectNodeToPrint(node, "open?: true")
  })

  test("does not interpolate a key that looks like interpolation", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "keyword",
      key: "#{name}'s",
      key_type: "string",
      value: "1"
    })

    expectNodeToPrint(node, "'#{name}\\'s' => 1")
  })

  test("can print a splat", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "splat",
      key: "",
      key_type: "",
      value: "options"
    })

    expectNodeToPrint(node, "**options")
  })

  test("can print an implicit attribute", () => {
    const node = RubyHelperOptionNode.build({
      location,
      role: "implicit",
      key: "href",
      key_type: "string",
      value: "url_for(post)"
    })

    expectNodeToPrint(node, "url_for(post)")
  })
})
