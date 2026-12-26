import dedent from "dedent"

import { beforeAll, describe, expect, test } from "vitest"
import { Herb } from "@herb-tools/node-wasm"

import { Linter } from "../src/linter.js"
import { rules } from "../src/rules.js"

const LINTED_RULES = [
  "a11y-no-autofocus-attribute",
  "erb-no-silent-statement",
  "erb-prefer-explicit-conditionals",
  "herb-disable-comment-unnecessary",
  "html-no-title-attribute",
]

function lint(source: string, ignoreDisableComments = false) {
  const linter = new Linter(Herb, rules.filter(rule => LINTED_RULES.includes(rule.ruleName)))

  return linter.lint(source, { ignoreDisableComments })
}

function reported(source: string): string[] {
  return lint(source).offenses.map(({ rule, location }) => `${rule}:${location.start.line}`)
}

describe("herb:disable comments around multi-line tags", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test.each([
    ["behind an ERB tag", '<%= text_field_tag :q, nil,\n  class: "a",\n  autofocus: true\n%> <%# herb:disable a11y-no-autofocus-attribute %>'],
    ["in front of an ERB tag", '<%# herb:disable a11y-no-autofocus-attribute %><%= text_field_tag :q, nil,\n  class: "a",\n  autofocus: true\n%>'],
    ["behind a silent ERB tag", "<%\n  posts.touch(1)\n%> <%# herb:disable erb-no-silent-statement %>"],
    ["behind an inline conditional", "<%= link_to 'a',\n  b if c\n%> <%# herb:disable erb-prefer-explicit-conditionals %>"],
    ["that trims the line break", "<%\n  posts.touch(1)\n%> <%# herb:disable erb-no-silent-statement -%>"],
    ["that trims the line break without a space", "<%\n  posts.touch(1)\n%> <%# herb:disable erb-no-silent-statement-%>"],
    ["with every rule disabled", "<%\n  posts.touch(1)\n%> <%# herb:disable all %>"],
    ["on the first line of an open tag", '<div <%# herb:disable html-no-title-attribute %>\n  class="a"\n  title="b"\n>Text</div>'],
    ["on the last line of an open tag", '<div\n  class="a"\n  title="b"\n>Text</div> <%# herb:disable html-no-title-attribute %>'],
    ["on the line of the attribute", '<div\n  title="b" <%# herb:disable html-no-title-attribute %>\n  class="a"\n>Text</div>'],
    ["on an open tag around the ERB tag", '<div\n  class="a"\n  <%\n    posts.touch(1)\n  %>\n> <%# herb:disable erb-no-silent-statement %>\n</div>'],
    ["behind another comment", "<%\n  posts.touch(1)\n%> <%# explanation %> <%# herb:disable erb-no-silent-statement %>"],
    ["behind another comment on a single line", "<% posts.touch(1) %> <%# explanation %> <%# herb:disable erb-no-silent-statement %>"],
    ["behind an ERB tag with carriage returns", "<%\r  posts.touch(1)\r%> <%# herb:disable erb-no-silent-statement %>"],
  ])("a comment %s disables the offense and is necessary", (_description, source) => {
    expect(reported(source)).toEqual([])
    expect(lint(source).ignored).toBe(1)
  })

  test("a comment covers every offense of the rule in the tag", () => {
    const source = '<div\n  title="a"\n  data-a="b"\n  title="c"\n> <%# herb:disable html-no-title-attribute %>\n</div>'

    expect(reported(source)).toEqual([])
  })

  test("a comment on an open tag doesn't cover the content of the element", () => {
    const source = dedent`
      <div <%# herb:disable html-no-title-attribute %>
        title="a"
      >
        <p title="b">Text</p>
      </div>
    `

    expect(reported(source)).toEqual(["html-no-title-attribute:4"])
  })

  test("a comment on another line inside the open tag doesn't cover the offense", () => {
    const source = dedent`
      <div
        class="a" <%# herb:disable html-no-title-attribute %>
        title="b"
      >Text</div>
    `

    expect(reported(source)).toEqual(["html-no-title-attribute:3", "herb-disable-comment-unnecessary:2"])
  })

  test("a comment behind a tag doesn't cover a neighboring tag", () => {
    const source = dedent`
      <%
        posts.touch(1)
      %>
      <%
        posts.touch(2)
      %> <%# herb:disable erb-no-silent-statement %>
    `

    expect(reported(source)).toEqual(["erb-no-silent-statement:2"])
  })

  test("a comment for another rule doesn't cover the offense", () => {
    const source = "<%\n  posts.touch(1)\n%> <%# herb:disable html-no-title-attribute %>"

    expect(reported(source)).toEqual(["erb-no-silent-statement:2", "herb-disable-comment-unnecessary:3"])
  })

  test("a second comment around the same tag is unnecessary", () => {
    const source = "<%# herb:disable erb-no-silent-statement %><%\n  posts.touch(1)\n%> <%# herb:disable erb-no-silent-statement %>"

    expect(reported(source)).toEqual(["herb-disable-comment-unnecessary:1"])
  })

  test("ignoring disable comments still reports the offense", () => {
    const { offenses, wouldBeIgnored } = lint("<%\n  posts.touch(1)\n%> <%# herb:disable erb-no-silent-statement %>", true)

    expect(offenses.map(offense => offense.rule)).toEqual(["erb-no-silent-statement", "herb-disable-comment-unnecessary"])
    expect(wouldBeIgnored).toBe(1)
  })
})
