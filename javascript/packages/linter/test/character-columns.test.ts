import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../src/linter.js"
import { rules } from "../src/rules.js"

import type { LintContext } from "../src/types.js"

function flaggedText(ruleName: string, source: string, context: Partial<LintContext> = {}): string[] {
  const linter = new Linter(Herb, rules.filter(rule => rule.ruleName === ruleName))
  const lines = source.split("\n")

  return linter.lint(source, context).offenses.map(({ location: { start, end } }) => {
    expect(end.line).toBe(start.line)

    const characters = Array.from(lines[start.line - 1])

    expect(end.column).toBeLessThanOrEqual(characters.length)

    return characters.slice(start.column, end.column).join("")
  })
}

describe("offense columns count characters", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("for a location taken from a node", () => {
    expect(flaggedText("html-tag-name-lowercase", "😀<DIV></DIV>")).toEqual(["DIV", "DIV"])
  })

  test("for a location taken from Prism", () => {
    expect(flaggedText("erb-no-eval", '😀<%= eval("😀") %>')).toEqual(['eval("😀")'])
  })

  test("for a location inside of a text node", () => {
    expect(flaggedText("html-no-unescaped-entities", "<p>😀 a > b</p>")).toEqual([">"])
  })

  test("for a location inside of the content of an ERB tag", () => {
    expect(flaggedText("erb-no-trailing-comment", '<%= "😀" # 😀 comment %>')).toEqual(["# 😀 comment"])
  })

  test("for a location in the source", () => {
    expect(flaggedText("erb-no-trailing-whitespace", "<p>😀</p>  \n")).toEqual(["  "])
  })

  test("for a location that covers the first line", () => {
    expect(flaggedText("erb-strict-locals-required", "<p>😀</p>\n", { fileName: "app/views/posts/_card.html.erb", framework: "actionview" })).toEqual(["<p>😀</p>"])
  })

  test("for a location at the end of the source", () => {
    expect(flaggedText("erb-require-trailing-newline", "<p>😀</p>", { fileName: "index.html.erb" })).toEqual([">"])
  })
})
