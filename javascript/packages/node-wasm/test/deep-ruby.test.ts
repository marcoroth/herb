import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "../src"

const words = (count: number) => Array(count).fill("x").join(" ")

describe("@herb-tools/node-wasm - deeply nested Ruby", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("parses a long command call chain in an ERB tag", () => {
    const result = Herb.parse(`<% ${words(200)} %>`)

    expect(result.recursiveErrors()).toHaveLength(0)
  })

  test("parses a long command call chain in an ERB tag with Prism nodes", () => {
    const result = Herb.parse(`<% ${words(200)} %>`, { prism_nodes: true, prism_program: true })

    expect(result.recursiveErrors()).toHaveLength(0)
  })

  test("reports a stack error for a command call chain past the stack budget", () => {
    const result = Herb.parse(`<% ${words(500)} %>`)
    const messages = result.recursiveErrors().map(error => error.message)

    expect(messages[0]).toBe("stack_exhausted: stack level too deep")
  })

  test("reports a stack error for deeply nested parentheses", () => {
    const result = Herb.parse(`<%= ${"(".repeat(10000)}x${")".repeat(10000)} %>`)
    const messages = result.recursiveErrors().map(error => error.message)

    expect(messages[0]).toBe("stack_exhausted: stack level too deep")
  })

  test("parses a long ERB comment of words", () => {
    const result = Herb.parse(`<%# ${words(500)} %>`)

    expect(result.recursiveErrors()).toHaveLength(0)
  })

  test("keeps parsing after a stack error", () => {
    const deep = Herb.parse(`<% ${words(5000)} %>`)

    expect(deep.recursiveErrors()[0].message).toBe("stack_exhausted: stack level too deep")

    const result = Herb.parse(`<div><%= user.name %></div>`)

    expect(result.recursiveErrors()).toHaveLength(0)
    expect(result.value.inspect().trim()).toMatchSnapshot()
  })
})
