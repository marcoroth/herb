import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"

import dedent from "dedent"

let formatter: Formatter

function expectFormatted(source: string, expected: string) {
  expect(Herb.parse(source).recursiveErrors()).toEqual([])
  expect(formatter.format(source)).toBe(expected)
  expect(formatter.format(expected)).toBe(expected)
}

beforeAll(async () => {
  await Herb.load()

  formatter = new Formatter(Herb, {
    indentWidth: 2,
    maxLineLength: 80
  })
})

describe("Whitespace after adjacent inline runs", () => {
  test.each([".", "!", "?", ":", ";", "%", ","])("keeps the whitespace before %s", (punctuation) => {
    expectFormatted(
      `<p><b>a</b><i>b</i> ${punctuation} we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          ${punctuation} we sent something. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test.each([
    ["ERB output tags", "<%= a %><%= b %>"],
    ["empty elements", "<b></b><i></i>"],
  ])("keeps the whitespace between %s and punctuation", (_name, run) => {
    expectFormatted(
      `<p>${run} : we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          ${run}
          : we sent something. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps the whitespace before punctuation after a later run", () => {
    expectFormatted(
      `<p><b>a</b><i>b</i> foo <a>c</a><b>d</b> ; we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          foo
          <a>c</a><b>d</b>
          ; we sent something. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("does not split a word that starts with punctuation", () => {
    expectFormatted(
      `<p><b>a</b><i>b</i> .com we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          .com we sent something. It can take a minute to arrive, please check your
          inbox.
        </p>
      `
    )
  })

  test.each([
    ["elements", "<b>a</b><i>b</i>"],
    ["ERB output tags", "<%= a %><%= b %>"],
  ])("keeps the whitespace between %s and an ERB output tag", (_name, run) => {
    expectFormatted(
      `<p>${run} <%= name %> we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          ${run}
          <%= name %> we sent something. It can take a minute to arrive, please check
          your inbox.
        </p>
      `
    )
  })

  test("keeps punctuation attached to an ERB output tag after whitespace", () => {
    expectFormatted(
      `<p><b>a</b><i>b</i> <%= x %>. we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          <%= x %>. we sent something. It can take a minute to arrive, please check your
          inbox.
        </p>
      `
    )
  })
})

describe("Adjacent inline runs with a multiline ERB comment", () => {
  test("keeps glued punctuation attached", () => {
    expectFormatted(
      `<p><b>a</b><%# x\ny %><i>b</i>. we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>. we sent something. It can take a minute to arrive, please
          check your inbox.
          <%#
            x
            y
          %>
        </p>
      `
    )
  })

  test.each([
    ["an element", "<u>c</u>"],
    ["an ERB output tag", "<%= c %>"],
  ])("keeps %s after the text that precedes it", (_name, later) => {
    expectFormatted(
      `<p><b>a</b><%# x\ny %><i>b</i> hello ${later} we sent something. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          <%#
            x
            y
          %>
          hello ${later} we sent something. It can take a minute to arrive, please check
          your inbox.
        </p>
      `
    )
  })
})
