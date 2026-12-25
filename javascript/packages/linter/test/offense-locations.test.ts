import dedent from "dedent"

import { beforeAll, describe, expect, test } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../src/linter.js"
import { rules } from "../src/rules.js"
import { ERBNoInterpolatedClassNamesRule } from "../src/rules/erb-no-interpolated-class-names.js"
import { HerbStateValidActionsRule } from "../src/rules/herb-state-valid-actions.js"

import type { Location } from "@herb-tools/core"

function textAt(source: string, { start, end }: Location): string {
  const lines = source.split(/\r\n|\n|\r/).slice(start.line - 1, end.line).map(line => Array.from(line))

  lines[lines.length - 1] = lines[lines.length - 1].slice(0, end.column)
  lines[0] = lines[0].slice(start.column)

  return lines.map(line => line.join("")).join("\n")
}

function highlights(ruleName: string, source: string): string[] {
  const linter = new Linter(Herb, rules.filter(rule => rule.ruleName === ruleName))
  const { offenses } = linter.lint(source, { fileName: "app/views/posts/_post.html.erb", framework: "actionview" })

  return offenses.filter(offense => offense.rule === ruleName).map(offense => textAt(source, offense.location))
}

const CASES: [ruleName: string, source: string, expected: string[]][] = [
  ["html-details-has-summary", "<details open>\n  <p>Text</p>\n</details>", ["details"]],
  ["html-iframe-has-title", '<iframe src="/map"></iframe>', ["iframe"]],
  ["html-iframe-has-title", '<iframe\n  src="/map"\n  title=""\n></iframe>', ['""']],
  ["html-no-empty-headings", '<h1 class="title">\n\n</h1>', ["h1"]],
  ["html-input-require-autocomplete", '<input\n  type="email"\n  name="email"\n>', ["input"]],
  ["html-body-only-elements", "<head>\n  <div>\n    Text\n  </div>\n</head>", ["div"]],
  ["html-require-closing-tags", "<ul>\n  <li>One\n  <li>Two\n</ul>", ["li", "li"]],
  ["a11y-nested-interactive-elements", '<a href="/">\n  <button>\n    Go\n  </button>\n</a>', ["button"]],

  ["a11y-avoid-generic-link-text", '<a href="/posts" class="link">\n  Read more\n</a>', ["Read more"]],
  ["a11y-avoid-generic-link-text", '<a href="/posts">Read <b>more</b></a>', ["Read <b>more"]],
  ["a11y-avoid-generic-link-text", '<a href="/posts" aria-label="Posts">Read more</a>', ['"Posts"']],
  ["a11y-avoid-generic-link-text", '<%= link_to "Read more", posts_path %>', ["link_to"]],

  ["html-no-nested-links", '<a href="/">\n  <%= link_to "/posts" do %>\n    Posts\n  <% end %>\n</a>', ["link_to"]],
  ["html-no-nested-forms", '<form>\n  <%= form_with url: "/" do |f| %>\n    x\n  <% end %>\n</form>', ["form_with"]],
  ["html-no-nested-forms", '<form>\n  <%= button_to "Delete", "/" %>\n</form>', ["button_to"]],

  ["html-no-title-attribute", '<button\n  type="button"\n  title="Save"\n>Save</button>', ["title"]],
  ["a11y-no-autofocus-attribute", '<input\n  type="text"\n  autofocus\n>', ["autofocus"]],
  ["a11y-no-autofocus-attribute", '<%= f.text_field :name,\n      class: "é 😀", autofocus: true %>', ["autofocus"]],
  ["a11y-no-autofocus-attribute", "\r<%= f.text_field :name, autofocus: true %>", ["autofocus"]],
  ["a11y-disabled-attribute", '<div class="card" disabled>Text</div>', ["disabled"]],
  ["a11y-no-accesskey-attribute", '<button accesskey="s">Save</button>', ["accesskey"]],
  ["html-avoid-both-disabled-and-aria-disabled", '<button disabled aria-disabled="true">Save</button>', ["aria-disabled"]],
  ["html-no-aria-hidden-on-body", '<body class="app" aria-hidden="true"></body>', ["aria-hidden"]],
  ["html-no-aria-hidden-on-focusable", '<button class="icon" aria-hidden="true">Save</button>', ["aria-hidden"]],
  ["a11y-no-visually-hidden-interactive-elements", '<button class="btn sr-only small">Save</button>', ["sr-only"]],

  ["html-no-style-attributes", '<div style="color: red">Text</div>', ["style"]],
  ["html-no-event-handler-attributes", '<div onclick="open()">Text</div>', ["onclick"]],
  ["html-aria-attribute-must-be-valid", '<div aria-foo="bar">Text</div>', ["aria-foo"]],
  ["a11y-no-aria-unsupported-elements", '<script aria-hidden="true"></script>', ["aria-hidden"]],
  ["a11y-no-aria-label-misuse", '<div aria-label="Card">Text</div>', ["aria-label"]],
  ["a11y-no-aria-label-misuse", '<p aria-label="Intro">Text</p>', ["aria-label"]],
  ["a11y-no-aria-label-misuse", '<h1 role="none" aria-label="Title">Text</h1>', ["aria-label"]],
  ["a11y-no-aria-label-misuse", '<wbr aria-label="Break">', ["aria-label"]],

  ["html-no-duplicate-ids", '<p id="one">x</p>\n<p class="y" id="one">y</p>', ['"one"']],
  ["html-no-positive-tab-index", '<div tabindex="3">Text</div>', ['"3"']],
  ["html-allowed-script-type", '<script type="text/foo"></script>', ['"text/foo"']],
  ["html-allowed-script-type", "<script type></script>", ["type"]],
  ["a11y-no-redundant-image-alt", '<img src="/a.png" alt="image of a cat">', ['"image of a cat"']],
  ["html-aria-level-must-be-valid", '<div role="heading" aria-level="9">Text</div>', ['"9"']],
  ["html-aria-label-is-well-formatted", '<button aria-label="save post">Save</button>', ['"save post"']],
  ["html-aria-role-must-be-valid", '<div role="button foo  bar">Text</div>', ["foo", "bar"]],
  ["html-aria-role-must-be-valid", '<div role="foo foo">Text</div>', ["foo", "foo"]],
  ["html-aria-role-must-be-valid", '<div title="😀" role="\n  button\n  foo\n">Text</div>', ["foo"]],
  ["html-aria-role-must-be-valid", '<div role="f&#111;o">Text</div>', ["f&#111;o"]],
  ["html-aria-role-must-be-valid", '<div role="a&#32;b">Text</div>', ['"a&#32;b"', '"a&#32;b"']],
  ["html-aria-role-must-be-valid", '<%= tag.div role: "button foo" %>', ["foo"]],
  ["html-aria-role-must-be-valid", '<div role="button&#32;foo\n foo">Text</div>', ['"button&#32;foo\n foo"', '"button&#32;foo\n foo"']],
  ["html-aria-role-must-be-valid", '<div role="button\r foo">Text</div>', ["foo"]],
  ["html-aria-role-must-be-valid", '<div role="button\r\n foo">Text</div>', ["foo"]],
  ["html-no-abstract-roles", '<div role="button widget">Text</div>', ["widget"]],

  ["erb-no-conditional-html-element", "<% if a %>\n  <div>\n<% end %>\nText\n<% if a %>\n  </div>\n<% end %>", ["<% if a %>"]],
  ["erb-no-conditional-open-tag", '<% if a %>\n  <div>\n<% else %>\n  <div class="b">\n<% end %>\n</div>', ["<% if a %>"]],
  ["erb-no-statement-in-script", "<script>\n  <% if a %>\n    b()\n  <% end %>\n</script>", ["<% if a %>"]],
  ["actionview-prefer-collection-render", '<% @posts.each do |post| %>\n  <%= render "post", post: post %>\n<% end %>', ["each"]],

  ["actionview-no-silent-render", '<%\n  render "post"\n%>', ["<%"]],
  ["actionview-no-silent-helper", '<%- link_to "Home", "/" %>', ["<%-"]],
  ["erb-comment-syntax", "<%  # note %>", ["<%  #"]],
  ["erb-no-raw-output-in-attribute-value", '<div class="<%== a %>">Text</div>', ["<%=="]],
  ["erb-no-javascript-tag-helper", "<%= javascript_tag do %>\n  a()\n<% end %>", ["javascript_tag"]],
  ["erb-no-silent-statement", "<%\n  posts.touch(1)\n%>", ["<%"]],
  ["erb-no-interpolated-class-names", '<div class="a b-<%= c %> d <%= e %>-f">Text</div>', ["b-<%= c %>", "<%= e %>-f"]],
  ["erb-no-silent-statement", "<%\r  posts.touch(1)\r%>", ["<%"]],
  ["erb-no-interpolated-class-names", '<div class="b-<%= c %> b-<%= c %>">Text</div>', ["b-<%= c %>", "b-<%= c %>"]],
  ["erb-no-instance-variables-in-partials", "<% @posts = [\n  1,\n] %>\n<% @a ||= 1 %>\n<% @b += 1 %>\n<%= @c %>", ["@posts", "@a", "@b", "@c"]],

  ["erb-prefer-explicit-conditionals", '<%= "yes" if admin? %>', ["if"]],
  ["erb-prefer-explicit-conditionals", '😀 <%= "é" unless admin? %>', ["unless"]],
  ["erb-prefer-explicit-conditionals", '<%= a if b %>\n<%= (c if d) unless e %>', ["if", "unless"]],
  ["erb-prefer-explicit-conditionals", "<%= link_to 'a',\n  b if c %>", ["<%="]],
  ["erb-no-silent-statement", "<% foo.bar(1) %>\n<%\n  foo.bar(2)\n%>", ["foo.bar(1)", "<%"]],

  ["html-aria-role-must-be-valid", '<%= tag.div role: "button foo\\n bar\n baz" %>', ['"button foo\\n bar\n baz"', '"button foo\\n bar\n baz"', '"button foo\\n bar\n baz"']],
  ["html-aria-role-must-be-valid", '<%= tag.div role: "button é 😀\n foo" %>', ["é", "😀", "foo"]],
  ["html-no-abstract-roles", '<%= tag.div role: "button\\twidget\n bar" %>', ['"button\\twidget\n bar"']],
  ["a11y-no-visually-hidden-interactive-elements", '<%= tag.button "Save", class: "btn\\tsr-only\n small" %>', ['"btn\\tsr-only\n small"']],
]

describe("offense locations", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test.each(CASES)("%s highlights %j", (ruleName, source, expected) => {
    expect(highlights(ruleName, source)).toEqual(expected)
  })

  test("a comment in front of a multi-line silent tag disables erb-no-silent-statement", () => {
    expect(highlights("erb-no-silent-statement", "<%# herb:disable erb-no-silent-statement %><%\n  foo.bar(1)\n%>")).toEqual([])
  })

  test("erb-no-inline-case-conditions highlights the tag holding the case", () => {
    const linter = new Linter(Herb, rules.filter(rule => rule.ruleName === "erb-no-inline-case-conditions"))
    const source = "<% case a when 1 %>\n  One\n<% when 2 %>\n  Two\n<% end %>"
    const { offenses } = linter.lint(source)

    expect(offenses.filter(offense => offense.rule === "erb-no-inline-case-conditions").map(offense => textAt(source, offense.location))).toEqual(["<% case a when 1 %>"])
  })

  test("herb-slots-valid-components highlights the tag name, attribute, or value at fault", () => {
    const source = dedent`
      <%# herb:slots client %>
      <Unknown>
        Text
      </Unknown>
      <Fragment foo="bar">
        <Fallback a="b">One</Fallback>
        <Fallback>Two</Fallback>
      </Fragment>
    `

    expect(highlights("herb-slots-valid-components", source)).toEqual(["Unknown", "foo", "Fallback", "a"])
  })

  test("herb-state-valid-actions highlights the clause, event, assignment, or state at fault", () => {
    const source = dedent`
      <%# herb:state (open: false, count: 0) %>
      <button data-herb-toggle="click->open focus->missing">x</button>
      <button data-herb-toggle="click->open blur->count">x</button>
      <button data-herb-set="open=true count=many">x</button>
      <button data-herb-set="open=true,count=1">x</button>
      <button data-herb-increment="count" data-herb-by="two">x</button>
    `

    expect(highlights("herb-state-valid-actions", source)).toEqual(["missing", "count", "count=many", "open=true,count=1", '"two"'])
  })

  test("herb-state-valid-actions highlights an assignment that repeats its event", () => {
    const source = dedent`
      <%# herb:state (open: false) %>
      <button data-herb-set="click->click">x</button>
    `

    const linter = new Linter(Herb, [HerbStateValidActionsRule])
    const [offense] = linter.lint(source).offenses

    expect(offense.location.start).toMatchObject({ line: 2, column: 30 })
    expect(offense.location.end).toMatchObject({ line: 2, column: 35 })
  })

  test("erb-no-interpolated-class-names highlights the whole value when a conditional was rewritten", () => {
    const source = `<div class="<%= 'a' if active? %> foo-<%= bar %>">Text</div>`
    const result = Herb.parse(source, { transform_conditionals: true })
    const offenses = new ERBNoInterpolatedClassNamesRule().check(result)

    expect(offenses.map(offense => textAt(source, offense.location))).toEqual([`<%= 'a' if active? %> foo-<%= bar %>`])
  })

  test("herb-state-valid-bindings highlights the output that binds the state", () => {
    const source = dedent`
      <%# herb:state (open: false) %>
      <textarea class="wide"><%= open %></textarea>
      <input type="text" value="<%= open %>">
      <select value="<%= open %>"></select>
    `

    expect(highlights("herb-state-valid-bindings", source)).toEqual(["<%= open %>", "<%= open %>", "value"])
  })

  test("herb-state-valid-reads highlights the output that reads the state", () => {
    const source = dedent`
      <%# herb:state (open: false) %>
      <div class="<%= base %> <%= open %>">Text</div>
    `

    expect(highlights("herb-state-valid-reads", source)).toEqual(["<%= open %>"])
  })
})
