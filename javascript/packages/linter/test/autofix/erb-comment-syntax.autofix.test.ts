import { describe, test, expect, beforeAll } from "vitest"
import dedent from "dedent"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { ERBCommentSyntax } from "../../src/rules/erb-comment-syntax.js"

describe("erb-comment-syntax autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("fixes <% # comment %>", () => {
    const input = '<% # bad comment %>'
    const expected = '<%# bad comment %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes <%= # comment %>", () => {
    const input = '<%= # bad comment %>'
    const expected = '<%# bad comment %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes multiple bad comments in one file", () => {
    const input = dedent`
      <% # first bad comment %>
      <%= # second bad comment %>
    `

    const expected = dedent`
      <%# first bad comment %>
      <%# second bad comment %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes herb:disable with incorrect syntax", () => {
    const input = '<DIV></DIV><% # herb:disable html-tag-name-lowercase %>'
    const expected = '<DIV></DIV><%# herb:disable html-tag-name-lowercase %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes herb:disable all with incorrect syntax", () => {
    const input = '<DIV></DIV><% # herb:disable all %>'
    const expected = '<DIV></DIV><%# herb:disable all %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes herb:disable with extra whitespace", () => {
    const input = '<DIV></DIV><%  #  herb:disable html-tag-name-lowercase %>'
    const expected = '<DIV></DIV><%#  herb:disable html-tag-name-lowercase %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("preserves already correct ERB comment syntax", () => {
    const input = '<%# good comment %>'
    const expected = '<%# good comment %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("preserves multi-line ERB with comment on new line", () => {
    const input = dedent`
      <%
        # good comment
      %>
    `

    const expected = dedent`
      <%
        # good comment
      %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits code following the comment into its own tag", () => {
    const input = dedent`
      <% # set up the name
        name = user.name %>
      <p><%= name %></p>
    `

    const expected = dedent`
      <%# set up the name %>
      <% name = user.name %>
      <p><%= name %></p>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits code following the comment with CRLF line endings", () => {
    const input = "<% # set up the name\r\n  name = user.name %>\r\n<p><%= name %></p>"
    const expected = "<%# set up the name %>\r\n<% name = user.name %>\r\n<p><%= name %></p>"

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits an output tag with code following the comment", () => {
    const input = dedent`
      <%= # the user's name
        user.name %>
    `

    const expected = dedent`
      <%# the user's name %>
      <%= user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes a multi-line tag with only whitespace after the comment", () => {
    const input = "<% # bad comment\n  \n%>"
    const expected = "<%# bad comment\n  \n%>"

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes single-line tags and splits multi-line tags with code in the same file", () => {
    const input = dedent`
      <% # bad comment %>
      <% # set up the name
        name = user.name %>
      <%= # another bad comment %>
    `

    const expected = dedent`
      <%# bad comment %>
      <%# set up the name %>
      <% name = user.name %>
      <%# another bad comment %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(3)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes in complex template", () => {
    const input = dedent`
      <div>
        <% # bad comment %>
        <%= user.name %>
        <% # another bad comment %>
      </div>
    `

    const expected = dedent`
      <div>
        <%# bad comment %>
        <%= user.name %>
        <%# another bad comment %>
      </div>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes <%== # comment %>", () => {
    const input = '<%== # escaped output comment %>'
    const expected = '<%# escaped output comment %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes <%=   # with multiple spaces %>", () => {
    const input = '<%=   # comment with multiple spaces %>'
    const expected = '<%# comment with multiple spaces %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes <%-  # trim tag %>", () => {
    const input = '<%-  # trim tag comment %>'
    const expected = '<%# trim tag comment %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes <%    # with many spaces %>", () => {
    const input = '<%    # comment with many spaces %>'
    const expected = '<%# comment with many spaces %>'

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes all variations in one file", () => {
    const input = dedent`
      <% # regular %>
      <%= # output %>
      <%== # escaped output %>
      <%=   # multiple spaces %>
      <%-  # trim %>
      <%    # many spaces %>
    `

    const expected = dedent`
      <%# regular %>
      <%# output %>
      <%# escaped output %>
      <%# multiple spaces %>
      <%# trim %>
      <%# many spaces %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(6)
    expect(result.unfixed).toHaveLength(0)
  })

  test("keeps the comment rewrite when every following line is a comment", () => {
    const input = dedent`
      <% # first comment
        # second comment
      %>
    `

    const expected = dedent`
      <%# first comment
        # second comment
      %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits an escaped output tag with code following the comment", () => {
    const input = dedent`
      <%== # show the raw name
        user.name %>
    `

    const expected = dedent`
      <%# show the raw name %>
      <%== user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits an indented tag and indents the code to the original column", () => {
    const input = dedent`
      <div>
        <% # set up the name
          name = user.name
          title = user.title
        %>
        <%= name %>
      </div>
    `

    const expected = dedent`
      <div>
        <%# set up the name %>
        <% name = user.name
          title = user.title
        %>
        <%= name %>
      </div>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("splits a tag whose code starts after a blank line", () => {
    const input = "<% # set up the name\n\n  name = user.name %>\n"
    const expected = "<%# set up the name %>\n<%\n  name = user.name %>\n"

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not fix a tag with code that shares its line with other content", () => {
    const input = dedent`
      <p>Hi <% # set up the name
        name = user.name %><%= name %></p>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not fix a tag with code that is followed by content on its closing line", () => {
    const input = dedent`
      <% # set up the name
        name = user.name %><p><%= name %></p>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not fix a tag with code and a trim opening", () => {
    const input = dedent`
      <%- # set up the name
        name = user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not fix a tag with code and a trim closing", () => {
    const input = dedent`
      <% # set up the name
        name = user.name -%>
      <%= # show the name
        name =%>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(2)
  })

  test("does not fix a tag with a comment line mixed into the code", () => {
    const input = dedent`
      <% # set up the name
        name = user.name
        # and the title
        title = user.title
      %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not fix a tag with code that starts with a =begin block comment", () => {
    const input = dedent`
      <% # set up the name
      =begin
      notes
      =end
        name = user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not fix a tag with code that follows a herb:disable comment", () => {
    const input = dedent`
      <% # herb:disable erb-no-output-control-flow
        name = user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("splits a strict locals declaration followed by code", () => {
    const input = dedent`
      <% # locals: (user:)
        name = user.name %>
    `

    const expected = dedent`
      <%# locals: (user:) %>
      <% name = user.name %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not fix a tag with code that starts with __END__", () => {
    const input = dedent`
      <% # set up the name
      __END__
      ignored %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not touch escaped ERB tags", () => {
    const input = dedent`
      <%% # shown as text %>
      <%% # shown as text
        x = 1 %>
    `

    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test.each([
    ["text", "a <% # comment %> b", "a <%# comment %> b"],
    ["an element", "<p><% # comment %></p>", "<p><%# comment %></p>"],
    ["another ERB tag", "<% # comment %><% first\n second %>", "<%# comment %><% first\n second %>"],
    ["text after a multi-line comment", "a <% # one\n # two %> b", "a <%# one\n # two %> b"],
    ["a herb:disable comment", "<% # herb:disable all %><DIV></DIV>", "<%# herb:disable all %><DIV></DIV>"],
    ["trailing whitespace at the end of the file", "a <% # one\n # two %>  ", "a <%# one\n # two %>  "],
  ])("only fixes a comment followed by %s with unsafe fixes enabled", (_name, input, expected) => {
    const linter = new Linter(Herb, [ERBCommentSyntax])
    const safe = linter.autofix(input)

    expect(safe.source).toBe(input)
    expect(safe.fixed).toHaveLength(0)
    expect(safe.unfixed).toHaveLength(1)

    const unsafe = linter.autofix(input, undefined, undefined, { includeUnsafe: true })

    expect(unsafe.source).toBe(expected)
    expect(unsafe.fixed).toHaveLength(1)
    expect(unsafe.unfixed).toHaveLength(0)
  })

  test.each([
    ["nothing follows on its line", "a <% # comment %>\nb", "a <%# comment %>\nb"],
    ["only whitespace follows on its line", "<% # comment %>  \r\nb", "<%# comment %>  \r\nb"],
    ["the closing tag is on its own line", "a <% # comment\n%> b", "a <%# comment\n%> b"],
    ["an output tag has content after its closing tag", "a <%= # comment\n%> b", "a <%# comment\n%> b"],
    ["an output tag ends the file", "<%= # comment\n%>", "<%# comment\n%>"],
  ])("fixes a comment without unsafe fixes when %s", (_name, input, expected) => {
    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test.each([
    ["<%=", "<%= # comment\n%>\nb"],
    ["<%==", "<%== # comment\n%>\nb"],
  ])("only fixes a multi-line %s comment followed by a newline with unsafe fixes enabled", (_name, input) => {
    const linter = new Linter(Herb, [ERBCommentSyntax])
    const safe = linter.autofix(input)

    expect(safe.source).toBe(input)
    expect(safe.fixed).toHaveLength(0)
    expect(safe.unfixed).toHaveLength(1)

    const unsafe = linter.autofix(input, undefined, undefined, { includeUnsafe: true })

    expect(unsafe.source).toBe("<%# comment\n%>\nb")
    expect(unsafe.fixed).toHaveLength(1)
    expect(unsafe.unfixed).toHaveLength(0)
  })

  test.each([
    ["a comment-only tag", "<% # comment %>\nb", "<%# comment %>\nb"],
    ["a tag with code after the comment", "<% # comment\n  foo %>\nb", "<%# comment %>\n<% foo %>\nb"],
    ["an output tag with code after the comment", "<%= # comment\n  foo %>\nb", "<%# comment %>\n<%= foo %>\nb"],
  ])("only fixes %s with unsafe fixes enabled when the template engine is erb", (_name, input, expected) => {
    const linter = new Linter(Herb, [ERBCommentSyntax])
    const context = { templateEngine: "erb" as const }
    const safe = linter.autofix(input, context)

    expect(safe.source).toBe(input)
    expect(safe.fixed).toHaveLength(0)
    expect(safe.unfixed).toHaveLength(1)

    const unsafe = linter.autofix(input, context, undefined, { includeUnsafe: true })

    expect(unsafe.source).toBe(expected)
    expect(unsafe.fixed).toHaveLength(1)
    expect(unsafe.unfixed).toHaveLength(0)
  })

  test("fixes a comment-only output tag without unsafe fixes when the template engine is erb", () => {
    const linter = new Linter(Herb, [ERBCommentSyntax])
    const result = linter.autofix("<%= # comment %>\nb", { templateEngine: "erb" })

    expect(result.source).toBe("<%# comment %>\nb")
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })
})
