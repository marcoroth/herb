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

describe("Empty inline elements glued to their neighbours", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80
    })
  })

  test.each([".", ",", "%"])("keeps %s attached to the element before it (issue #3288)", (punctuation) => {
    expectFormatted(
      `<p>We sent a login link to <strong data-login-target="email"></strong>${punctuation} It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <strong data-login-target="email"></strong>${punctuation} It can take a minute to arrive,
          please check your inbox.
        </p>
      `
    )
  })

  test("keeps the text after the element attached", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email"></b>text and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"></b>text and more. It can take a minute to arrive, please check
          your inbox.
        </p>
      `
    )
  })

  test("keeps the text on both sides of the element attached", () => {
    expectFormatted(
      `<p>We sent a login link to (<b id="email"></b>) and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to (<b id="email"></b>) and more. It can take a minute to
          arrive, please check your inbox.
        </p>
      `
    )
  })

  test("breaks after the element when only the text before it is glued", () => {
    expectFormatted(
      `<p>We sent a login link to user@<b id="domain"></b> and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to user@<b id="domain"></b>
          and more. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("breaks on both sides of the element when the source has whitespace there", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email"></b> and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"></b>
          and more. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps two adjacent elements together within text", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="user"></b><i id="domain"></i>, ok. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="user"></b><i id="domain"></i>, ok. It can take a minute to arrive,
          please check your inbox.
        </p>
      `
    )
  })

  test("breaks between two elements that are separated by whitespace", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="user"></b> <i id="domain"></i>, ok. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="user"></b>
          <i id="domain"></i>, ok. It can take a minute to arrive, please check your
          inbox.
        </p>
      `
    )
  })

  test("keeps the text after a void element attached", () => {
    expectFormatted(
      `<p>We sent a login link to <img src="a.png"><b id="email"></b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to <img src="a.png"><b id="email"></b>. It can take a
          minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test.each([" ", "\n"])("keeps the text after an element holding only whitespace attached (%j)", (whitespace) => {
    expectFormatted(
      `<p>We sent a login link to <b id="email">${whitespace}</b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"></b>. It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps whitespace inside an element that separates two words", () => {
    expectFormatted(
      `<p>We sent a login link to user<b id="email"> </b>domain. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to user<b id="email"> </b>domain. It can take a minute to
          arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps an ERB output tag after the element attached", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email"></b><%= domain %>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"></b><%= domain %>. It can take a minute to arrive, please check
          your inbox.
        </p>
      `
    )
  })

  test("keeps an ERB output tag before the element attached", () => {
    expectFormatted(
      `<p>We sent a login link to <%= user %><b id="email"></b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to <%= user %><b id="email"></b>. It can take a minute to
          arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps ERB control flow after the element attached", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email"></b><% if domain %>, yes<% end %> and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"></b><% if domain %>, yes<% end %> and more. It can take a minute
          to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps nested empty elements and the text after them attached", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email"><i id="domain"></i></b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email"><i id="domain"></i></b>. It can take a minute to arrive, please
          check your inbox.
        </p>
      `
    )
  })

  test("keeps an empty element nested next to text attached", () => {
    expectFormatted(
      `<p>We sent a login link to <b id="email">user@<i id="domain"></i></b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to
          <b id="email">user@<i id="domain"></i></b>. It can take a minute to arrive,
          please check your inbox.
        </p>
      `
    )
  })

  test("keeps nested void elements without a closing tag", () => {
    expectFormatted(
      `<p>We sent a login link to user@<b id="email">example<br><img src="a.png"></b>. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          We sent a login link to user@<b id="email">example<br><img src="a.png"></b>.
          It can take a minute to arrive, please check your inbox.
        </p>
      `
    )
  })

  test("leaves short content on one line", () => {
    expectFormatted(`<p><b></b>, short.</p>`, `<p><b></b>, short.</p>`)
  })
})

describe("Adjacent inline runs glued to text", () => {
  test.each([
    ["empty elements", `<b id="user"></b><i id="domain"></i>`],
    ["elements with text", `<b id="user">a</b><i id="host">b</i>`],
    ["ERB output tags", `<%= user.name %><%= user.domain %>`],
  ])("keeps the text after %s attached", (_name, run) => {
    expectFormatted(
      `<p>${run}, and more. It can take a while to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          ${run}, and more. It can take a while to arrive,
          please check your inbox.
        </p>
      `
    )

    expectFormatted(
      `<p>${run}text and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          ${run}text and more. It can take a minute to
          arrive, please check your inbox.
        </p>
      `
    )
  })

  test("keeps the text before a later run attached", () => {
    expectFormatted(
      `<p><b>a</b><i>b</i> user@<b>c</b><i>d</i> and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>
          user@<b>c</b><i>d</i> and more. It can take a minute to arrive, please check
          your inbox.
        </p>
      `
    )
  })

  test("keeps an element after glued punctuation attached", () => {
    expectFormatted(
      `<p><b>a</b><i>b</i>. (<a href="/c">c</a>) and more. It can take a minute to arrive, please check your inbox.</p>`,
      dedent`
        <p>
          <b>a</b><i>b</i>. (<a href="/c">c</a>) and more. It can take a minute to
          arrive, please check your inbox.
        </p>
      `
    )
  })
})
