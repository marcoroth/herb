import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { IdentityPrinter } from "@herb-tools/printer"
import { ERBStringToDirectOutputRewriter } from "../src/index.js"

import type { Node } from "@herb-tools/core"

function transform(input: string): string {
  const parseResult = Herb.parse(input, {
    track_whitespace: true,
    prism_nodes: true,
  })

  if (parseResult.failed) {
    throw new Error(
      `Parser errors:\n${parseResult.recursiveErrors().map(e => `  - ${e.message}`).join("\n")}`
    )
  }

  const rewriter = new ERBStringToDirectOutputRewriter()
  const node = rewriter.rewrite(parseResult.value as Node, { baseDir: process.cwd() })

  return IdentityPrinter.print(node)
}

describe("ERBStringToDirectOutputRewriter", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("name and description", () => {
    const rewriter = new ERBStringToDirectOutputRewriter()

    expect(rewriter.name).toBe("erb-string-to-direct-output")
    expect(rewriter.description).toContain("ERB string output")
  })

  describe("string output", () => {
    test("string output becomes text", () => {
      expect(transform('<%= "hello" %>')).toBe("hello")
    })

    test("empty string output becomes nothing", () => {
      expect(transform('<%= "" %>')).toBe("")
    })

    test("raw output tag becomes text", () => {
      expect(transform('<%== "raw" %>')).toBe("raw")
    })

    test("interpolated string splits into text and expressions", () => {
      expect(transform('<%= "hello #{name}" %>')).toBe("hello <%= name %>")
    })

    test("interpolated string with multiple expressions", () => {
      expect(transform('<%= "a #{b} c #{d} e" %>')).toBe("a <%= b %> c <%= d %> e")
    })

    test("string output inside an element", () => {
      expect(transform('<div><%= "text" %></div>')).toBe("<div>text</div>")
    })

    test("string output inside a quoted attribute value", () => {
      expect(transform('<div class="<%= "x" %>"></div>')).toBe('<div class="x"></div>')
    })
  })

  describe("nodes that are left alone", () => {
    test("non-string output is not modified", () => {
      expect(transform("<%= name %>")).toBe("<%= name %>")
    })

    test("silent ERB tags are not modified", () => {
      expect(transform('<% "silent" %>')).toBe('<% "silent" %>')
    })

    test("method call on a string is not modified", () => {
      expect(transform('<%= "hello".upcase %>')).toBe('<%= "hello".upcase %>')
    })
  })

  describe("unquoted attribute values", () => {
    test("unquoted attribute values are not modified", () => {
      const template = '<div id=<%= "#{a}_#{b}" %>>y</div>'

      expect(transform(template)).toBe(template)
    })

    test("unquoted attribute values with a leading literal are not modified", () => {
      const template = '<button data-target=<%= "##{t}" %>>y</button>'

      expect(transform(template)).toBe(template)
    })

    test("quoted attribute values are still modified", () => {
      expect(transform('<div id="<%= "#{a}_#{b}" %>">y</div>')).toBe(
        '<div id="<%= a %>_<%= b %>">y</div>'
      )
    })
  })

  describe("HTML-significant characters in text", () => {
    test("text containing a left angle bracket is not inlined", () => {
      const template = '<p><%= "#{a} <request body> -- #{b}" %></p>'

      expect(transform(template)).toBe(template)
    })

    test("text containing an ampersand is not inlined", () => {
      const template = '<p><%= "a & b" %></p>'

      expect(transform(template)).toBe(template)
    })

    test("text without HTML-significant characters is still inlined", () => {
      expect(transform('<p><%= "plain #{x} text" %></p>')).toBe("<p>plain <%= x %> text</p>")
    })
  })

  describe("adjacent strings", () => {
    test("adjacent string literals are joined", () => {
      expect(transform('<p><%= "hello " "world" %></p>')).toBe("<p>hello world</p>")
    })

    test("an interpolated string after a string literal is kept", () => {
      expect(transform('<p><%= "hello " "world #{name}" %></p>')).toBe("<p>hello world <%= name %></p>")
    })

    test("an interpolated string before a string literal is kept", () => {
      expect(transform('<p><%= "a #{x} " "b" %></p>')).toBe("<p>a <%= x %> b</p>")
    })

    test("strings continued over several lines are kept", () => {
      expect(transform('<p><%= "a " \\\n  "b #{x}" \\\n  " c" %></p>')).toBe("<p>a b <%= x %> c</p>")
    })

    test("embedded variables are kept", () => {
      expect(transform('<p><%= "a #@x b" %></p>')).toBe("<p>a <%= @x %> b</p>")
    })

    test("an interpolation with only a comment is dropped", () => {
      expect(transform('<p><%= "a " "#{# comment\n}" %></p>')).toBe("<p>a </p>")
    })

    test("a comment after an interpolated expression is dropped", () => {
      expect(transform('<p><%= "a " "#{x # comment\n}" %></p>')).toBe("<p>a <%= x %></p>")
    })

    test("HTML-significant characters in a nested part are not inlined", () => {
      const template = '<p><%= "a " "<b> #{x}" %></p>'

      expect(transform(template)).toBe(template)
    })
  })
})
