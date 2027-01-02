import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"
import { createExpectFormattedToMatch } from "../helpers"

import dedent from "dedent"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

describe("@herb-tools/formatter", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80
    })

    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  test("formats ERB comments", () => {
    const source = '<%# ERB Comment %>'
    const result = formatter.format(source)

    expect(result).toEqual(`<%# ERB Comment %>`)
  })

  test("formats multi-line ERB comment", () => {
    const source = dedent`
      <%#
        hello
        this is a
        multi-line ERB
        comment
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        hello
        this is a
        multi-line ERB
        comment
      %>
    `)
  })

  test("formats multi-line ERB comment with first comment line on same line", () => {
    const source = dedent`
      <%# hello
        this is a
        multi-line ERB
        comment
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        hello
        this is a
        multi-line ERB
        comment
      %>
    `)
  })

  test("formats multi-line ERB comment with first comment line on same line", () => {
    const source = dedent`
      <%#   hello
        this is a
        multi-line ERB
        comment
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        hello
        this is a
        multi-line ERB
        comment
      %>
    `)
  })

  test("ERB Comment not trim left", () => {
    const source = dedent`
      <%#       content %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#       content %>
    `)
  })

  test("multiple ERB Comments not trim left", () => {
    const source = dedent`
      <%# level 1 %>
      <%#   level 2 %>
      <%#     level 3 %>
      <%#       level 4 %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# level 1 %>
      <%#   level 2 %>
      <%#     level 3 %>
      <%#       level 4 %>
    `)
  })

  test("ERB Comment trim right", () => {
    const source = dedent`
      <%# level 1       %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# level 1 %>
    `)
  })

  test("multiple ERB Comments trim right", () => {
    const source = dedent`
      <%# level 1       %>
      <%# level 2     %>
      <%# level 3   %>
      <%# level 4 %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# level 1 %>
      <%# level 2 %>
      <%# level 3 %>
      <%# level 4 %>
    `)
  })

  test("ERB Comment not trim left but trim tright", () => {
    const source = dedent`
      <%#       content                   %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#       content %>
    `)
  })

  test("spacing around", () => {
    const source = dedent`
      <%#comment%>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# comment %>
    `)
  })

  test("formats multi-line ERB comment with one line on first line", () => {
    const source = dedent`
      <%# hello
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# hello %>
    `)
  })

  test("formats multi-line ERB comment with one line on second line", () => {
    const source = dedent`
      <%#
        hello
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# hello %>
    `)
  })

  test("formats multi-line ERB comment with one line on second line indented", () => {
    const source = dedent`
      <%#
             hello
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# hello %>
    `)
  })

  test("formats multi-line ERB comment with one line on second line not indented", () => {
    const source = dedent`
      <%#
      hello
      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# hello %>
    `)
  })

  test("formats multi-line ERB comment", () => {
    const source = dedent`
      <%#
      line 1
      line 2
            %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        line 1
        line 2
      %>
    `)
  })

  test("formats multi-line ERB comment", () => {
    const source = dedent`
      <%#
      line 1
      line 2 %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        line 1
        line 2
      %>
    `)
  })

  test("empty ERB comment", () => {
    const source = dedent`
      <%#          %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%# %>
    `)
  })

  test("empty multi-line ERB comment", () => {
    const source = dedent`
      <%#

      %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#  %>
    `)
  })

  test("formats multi-line ERB comment", () => {
    const source = dedent`
      <%# Non-link tag that stands for skipped pages...
        - available local variables
          current_page:  a page object for the currently displayed page
          total_pages:   total number of pages
          per_page:      number of items to fetch per page
          remote:        data-remote
      -%>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        Non-link tag that stands for skipped pages...
        - available local variables
          current_page:  a page object for the currently displayed page
          total_pages:   total number of pages
          per_page:      number of items to fetch per page
          remote:        data-remote
      -%>
    `)
  })

  test("formats multi-line ERB comment with newlines", () => {
    const source = dedent`
      <%# this is the first line
        ${'' /* this is the add trailing whitespace */}

        this is the second line

        ${'' /* this is the add trailing whitespace */}


        this is the last line

        ${'' /* this is the add trailing whitespace */}
      -%>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <%#
        this is the first line


        this is the second line




        this is the last line
      -%>
    `)
  })

  test("handles long ERB comments that exceed maxLineLength", () => {
    expectFormattedToMatch('<%# herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp herb lsp %>')
  })

  test("handles various long ERB comment lengths", () => {
    const source80 = '<%# This comment is exactly 80 characters long and should not crash %>'
    const result80 = formatter.format(source80)
    expect(result80).toEqual(source80)

    const source100 = '<%# This is a very long ERB comment that exceeds 100 characters and should be handled gracefully %>'
    const result100 = formatter.format(source100)
    expect(result100).toEqual(source100)
  })

  test("preserves <%#= commented-out output tag (https://github.com/marcoroth/herb/issues/1754)", () => {
    const source = '<%#= tag.link rel: "manifest", href: pwa_manifest_path(format: :json) %>'
    const result = formatter.format(source)

    expect(result).toEqual('<%#= tag.link rel: "manifest", href: pwa_manifest_path(format: :json) %>')
  })

  test("does not rewrite a genuine comment whose body starts with =", () => {
    const source = '<%# = not an output tag %>'
    const result = formatter.format(source)

    expect(result).toEqual('<%# = not an output tag %>')
  })

  test("preserve newline after ERB comment", () => {
    const source = dedent`
      <div>
        <%# just a regular comment %>
        Some text that should wrap normally when it gets very long and exceeds the maximum line length limit.
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <%# just a regular comment %>
        Some text that should wrap normally when it gets very long and exceeds the
        maximum line length limit.
      </div>
    `)
  })

  test("keeps block layout for multi-line ERB comment after a preceding sibling in a single pass", () => {
    const source = dedent`
      <div>x</div>
      y and <%# multi
      line
      comment %>
    `

    const result = formatter.format(source)

    expect(result).toEqual(dedent`
      <div>x</div>
      y and
      <%#
        multi
        line
        comment
      %>
    `)

    expectFormattedToMatch(result, { passes: 2 })
  })

  test("keeps block layout for multi-line ERB comment in text flow in a single pass", () => {
    const source = dedent`
      hello <%# multi
      line
      comment %> world
    `

    const result = formatter.format(source)

    expect(result).toEqual(dedent`
      hello
      <%#
        multi
        line
        comment
      %>
      world
    `)

    expectFormattedToMatch(result, { passes: 2 })
  })

  test("keeps block layout for multi-line ERB comment inside an element in a single pass", () => {
    const source = dedent`
      <p>hello <%# multi
      line
      comment %> world</p>
    `

    const result = formatter.format(source)

    expect(result).toEqual(dedent`
      <p>
        hello
        <%#
          multi
          line
          comment
        %>
        world
      </p>
    `)

    expectFormattedToMatch(result, { passes: 2 })
  })

  describe("text after a tag that takes its own line", () => {
    test("fills the first line up to the maximum line length", () => {
      const source = dedent`
        <p><b>B</b> <%# x
        y %><i>I</i>, we sent something. It can take a minute to arrive, please check your inbox.</p>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <p>
          <b>B</b>
          <%#
            x
            y
          %>
          <i>I</i>, we sent something. It can take a minute to arrive, please check your
          inbox.
        </p>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("fills the first line when whitespace separates the text from the comment", () => {
      const source = dedent`
        <p>
          <%#
            x
            y
          %>
          <i>I</i>, we sent something. It can take a minute to arrive, please check your inbox.
        </p>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <p>
          <%#
            x
            y
          %>
          <i>I</i>, we sent something. It can take a minute to arrive, please check your
          inbox.
        </p>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("fills the first line after a heredoc", () => {
      const source = dedent`
        <div>
          <%= render <<~TEXT
            Hello
          TEXT
          %>
          <i>I</i>, we sent something. It can take a minute to arrive, please check your inbox.
        </div>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <div>
          <%= render <<~TEXT
            Hello
          TEXT
          %>
          <i>I</i>, we sent something. It can take a minute to arrive, please check your
          inbox.
        </div>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("does not add a blank line before a first word that exceeds the maximum line length", () => {
      const source = dedent`
        <p>Some text <%# x
        y %> <a href="https://example.com/a/very/long/path/that/does/not/fit/on/a/single/line/at/all">I</a> more</p>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <p>
          Some text
          <%#
            x
            y
          %>
          <a href="https://example.com/a/very/long/path/that/does/not/fit/on/a/single/line/at/all">I</a>
          more
        </p>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("keeps a blank line before a short ERB tag", () => {
      expectFormattedToMatch(dedent`
        <%#
          Copyright header
          more lines
        %>

        <%= t("greeting") %> <%= @name %> and friends
      `, { passes: 2 })
    })

    test("keeps a blank line before an ERB tag that exceeds the maximum line length", () => {
      expectFormattedToMatch(dedent`
        <%#
          Copyright header
          more lines
        %>

        <%= t("text_work_package_watcher_added", id: @work_package.formatted_id, watcher: @watcher) %>
        and friends
      `, { passes: 2 })
    })

    test("keeps a blank line before text", () => {
      expectFormattedToMatch(dedent`
        <%#
          Copyright header
          more lines
        %>

        Hello <%= @name %>
      `, { passes: 2 })
    })

    test("keeps a blank line after a heredoc", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%= render <<~TEXT
            Hello
          TEXT
          %>

          <b>Hi</b> there
        </div>
      `, { passes: 2 })
    })

    test("keeps a blank line before adjacent inline elements", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%#
            Copyright header
            more lines
          %>

          <b>One</b><i>Two</i> three
        </div>
      `, { passes: 2 })
    })

    test("keeps the blank lines between consecutive comments", () => {
      expectFormattedToMatch(dedent`
        <div>
          Hello <%= @name %>
          <%#
            Copyright header
            more lines
          %>

          <%#
            Copyright header
            more lines
          %>

          Goodbye
        </div>
      `, { passes: 2 })
    })

    test("keeps two blank lines", () => {
      expectFormattedToMatch(dedent`
        <%#
          Copyright header
          more lines
        %>


        Hello <%= @name %>
      `, { passes: 2 })
    })

    test("collapses more than two blank lines into one", () => {
      const source = dedent`
        <%#
          Copyright header
          more lines
        %>



        Hello <%= @name %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <%#
          Copyright header
          more lines
        %>

        Hello <%= @name %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("does not add a blank line when the source has none", () => {
      expectFormattedToMatch(dedent`
        <%#
          Copyright header
          more lines
        %>
        Hello <%= @name %>
      `, { passes: 2 })
    })

    test("does not keep a blank line after a comment that ends the element", () => {
      const source = dedent`
        <div>
          Hello <%= @name %>
          <%#
            Copyright header
            more lines
          %>

        </div>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <div>
          Hello <%= @name %>
          <%#
            Copyright header
            more lines
          %>
        </div>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })
  })

  describe("preserves deliberately formatted ERB comments", () => {
    test("single-line comment on its own line", () => {
      expectFormattedToMatch(dedent`
        <%# a standalone comment %>
      `, { passes: 2 })
    })

    test("single-line comment indented inside an element", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%# a comment inside a div %>
          <span>content</span>
        </div>
      `, { passes: 2 })
    })

    test("single-line comment surrounded by text", () => {
      expectFormattedToMatch(dedent`
        hello <%# note %> world
      `, { passes: 2 })
    })

    test("single-line comment inside an inline element", () => {
      expectFormattedToMatch(dedent`
        <p>hello <%# note %> world</p>
      `, { passes: 2 })
    })

    test("single-line comment after a preceding sibling", () => {
      expectFormattedToMatch(dedent`
        <div>x</div>
        y and <%# note %>
      `, { passes: 2 })
    })

    test("single-line comment separated by blank lines", () => {
      expectFormattedToMatch(dedent`
        <div>a</div>

        <%# section divider %>

        <div>b</div>
      `, { passes: 2 })
    })

    test("multi-line comment on its own lines", () => {
      expectFormattedToMatch(dedent`
        <%#
          hello
          this is a
          multi-line ERB
          comment
        %>
      `, { passes: 2 })
    })

    test("multi-line comment indented inside an element", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%#
            hello
            world
          %>
          <span>content</span>
        </div>
      `, { passes: 2 })
    })

    test("multi-line comment indented inside nested elements", () => {
      expectFormattedToMatch(dedent`
        <div>
          <section>
            <%#
              hello
              world
            %>
          </section>
        </div>
      `, { passes: 2 })
    })

    test("multi-line comment after a preceding sibling", () => {
      expectFormattedToMatch(dedent`
        <div>x</div>
        y and
        <%#
          multi
          line
        %>
      `, { passes: 2 })
    })

    test("multi-line comment between text", () => {
      expectFormattedToMatch(dedent`
        hello
        <%#
          multi
          line
        %>
        world
      `, { passes: 2 })
    })

    test("multi-line comment inside an inline element", () => {
      expectFormattedToMatch(dedent`
        <p>
          hello
          <%#
            multi
            line
          %>
          world
        </p>
      `, { passes: 2 })
    })

    test("multi-line comment with relative indentation in its content", () => {
      expectFormattedToMatch(dedent`
        <%#
          Options:
            - first
            - second
        %>
      `, { passes: 2 })
    })

    test("multi-line comment with a blank line in its content", () => {
      expectFormattedToMatch(dedent`
        <%#
          first paragraph

          second paragraph
        %>
      `, { passes: 2 })
    })

    test("multi-line comment wrapping a single line of content collapses and stays in the text flow", () => {
      const source = dedent`
        hello <%#
          note
        %> world
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        hello <%# note %> world
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })
  })

  describe("a silent tag whose ruby is a comment", () => {
    test("stays an ERBContentNode and is still treated as a comment", () => {
      const result = Herb.parse("<% # a ruby comment %>")
      const node = result.value.children[0]

      expect(node.type).toBe("AST_ERB_CONTENT_NODE")
      expect(formatter.format("<% # a ruby comment %>")).toEqual("<% # a ruby comment %>")
    })

    test("keeps its block layout over several lines", () => {
      const source = dedent`
        <%
          # a ruby comment
          # over several lines
        %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(source)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("flows inline alongside text", () => {
      expect(formatter.format("hello <% # note %> world")).toEqual("hello <% # note %> world")
    })

    test("a tag that only starts with a comment and then runs code is not a comment", () => {
      const source = dedent`
        <%
          # a note
          puts 1
        %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(source)

      expectFormattedToMatch(result, { passes: 2 })
    })
  })

  describe("Ruby block comments (=begin/=end)", () => {
    test("keeps `=begin`/`=end` delimiters anchored to column 0", () => {
      const source = dedent`
        <%
        =begin %>
        commented out
        <%
        =end %>
        <div>Content</div>
      `

      const result = formatter.format(source)

      expect(result).toEqual(source)
      expect(Herb.parse(result).value.recursiveErrors()).toEqual([])

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("leaves a delimiter in column 0 when the tag itself is indented", () => {
      const source = dedent`
        <div>
          <%
        =begin %>
          x
          <%
        =end %>
        </div>
      `

      const result = formatter.format(source)

      expect(result).toEqual(source)
      expect(Herb.parse(result).value.recursiveErrors()).toEqual([])

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("does not collapse a block comment onto a single line", () => {
      const source = dedent`
        <%
        =begin %>
        <span class="x">x</span>
        <%
        =end %>
      `

      const result = formatter.format(source)

      expect(result).not.toContain("<% =begin %>")
      expect(result).not.toContain("<% =end %>")

      for (const line of result.split("\n")) {
        if (/=(begin|end)\b/.test(line)) {
          expect(line).toMatch(/^=(begin|end)\b/)
        }
      }

      expect(Herb.parse(result).value.recursiveErrors()).toEqual([])
    })

    test("keeps a heredoc carrying the delimiter text on its own lines inside a text flow", () => {
      const source = dedent`
        <p>before <%= <<HEREDOC
        =begin literal
        HEREDOC
        %> after</p>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <p>
          before
          <%= <<HEREDOC
        =begin literal
        HEREDOC
        %>
          after
        </p>
      `)
      expect(Herb.parse(result).value.recursiveErrors()).toEqual([])
    })

    test("does not treat heredoc body text as a block-comment delimiter", () => {
      const source = dedent`
        <%= <<HEREDOC
        =begin literal
        HEREDOC
        %>
      `

      const result = formatter.format(source)

      expect(result).toBe(dedent`
        <%= <<HEREDOC
        =begin literal
        HEREDOC
        %>
      `)
      expect(Herb.parse(result).value.recursiveErrors()).toEqual([])
    })

    test("an already-expanded block comment is a fixed point", () => {
      expectFormattedToMatch(dedent`
        <%
        =begin
        %>
        commented out
        <%
        =end
        %>
      `, { passes: 2 })
    })
  })
  describe("comment directly after an ERB opening tag (#2868)", () => {
    test("keeps a comment on the opening line of an iteration block", () => {
      expectFormattedToMatch(dedent`
        <% ["foo", "bar", "baz"].each do |item| %><%# rubocop:disable Style/StringLiterals %>
          <%= item %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the opening line of an if block", () => {
      expectFormattedToMatch(dedent`
        <% if "a" %><%# rubocop:disable Style/StringLiterals %>
          hi
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a plain ERB comment on the opening line, not only directive comments", () => {
      expectFormattedToMatch(dedent`
        <% ["foo", "bar", "baz"].each do |item| %><%# TODO: comment %>
          <%= item %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the opening line of a while block", () => {
      expectFormattedToMatch(dedent`
        <% while pending? %><%# why %>
          <%= tick %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the else branch opening line", () => {
      expectFormattedToMatch(dedent`
        <% if ready? %>
          <%= content %>
        <% else %><%# fallback %>
          <%= fallback %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the when branch opening line", () => {
      expectFormattedToMatch(dedent`
        <% case status %>
        <% when "active" %><%# happy path %>
          <%= content %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the opening line of a block with text and ERB in its body", () => {
      expectFormattedToMatch(dedent`
        <% items.each do |item| %><%# rubocop:disable Style/StringLiterals %>
          hello <%= item %>
        <% end %>
      `, { passes: 2 })
    })

    test("keeps a comment on the opening line of a render block", () => {
      expectFormattedToMatch(dedent`
        <%= render CardComponent.new do |card| %><%# rubocop:disable Style/StringLiterals %>
          hello <%= card.title %>
        <% end %>
      `, { passes: 2 })
    })

    test("moves a multi-line comment after the opening tag into the body", () => {
      const source = dedent`
        <% if x %><%# a
          b %>
          <%= y %>
        <% end %>
      `

      expect(formatter.format(source)).toEqual(dedent`
        <% if x %>
          <%#
            a
            b
          %>
          <%= y %>
        <% end %>
      `)
    })

    test("keeps every comment on the opening line of a block", () => {
      expectFormattedToMatch(dedent`
        <% if x %><%# explanation %><%# rubocop:disable Style/StringLiterals %>
          <%= y %>
        <% end %>
      `)
    })

    test("keeps a comment on the opening line of a case/in", () => {
      expectFormattedToMatch(dedent`
        <% case value %><%# rubocop:disable Style/StringLiterals %>
        <% in Integer %>
          <%= value %>
        <% end %>
      `)
    })

    test("keeps a comment on the opening line of a content-preserving block", () => {
      expectFormattedToMatch(dedent`
        <%= content_tag :pre do %><%# rubocop:disable Style/StringLiterals %>
          text
        <% end %>
      `)
    })

    test("keeps a comment after a closing HTML tag on its line", () => {
      expectFormattedToMatch(dedent`
        <p><%= "a" %></p><%# rubocop:disable Style/StringLiterals %>
      `)
    })

    test("keeps a comment after an end tag on its line", () => {
      expectFormattedToMatch(dedent`
        <% if "a" %>
          <%= x %>
        <% end %><%# rubocop:enable Style/StringLiterals %>
      `)
    })

    test("keeps a comment after an output tag on its line", () => {
      expectFormattedToMatch(dedent`
        <%= "a" %><%# rubocop:disable Style/StringLiterals %>
      `)
    })

    test("keeps a comment after a statement tag on its line", () => {
      expectFormattedToMatch(dedent`
        <% x = "a" %><%# rubocop:disable Style/StringLiterals %>
      `)
    })

    test("keeps a comment on the elsif branch opening line", () => {
      expectFormattedToMatch(dedent`
        <% if a %>
          <%= x %>
        <% elsif "b" %><%# rubocop:disable Style/StringLiterals %>
          <%= y %>
        <% end %>
      `)
    })

    test("keeps a comment on the opening line of an unless block", () => {
      expectFormattedToMatch(dedent`
        <% unless "a" %><%# rubocop:disable Style/StringLiterals %>
          <%= x %>
        <% end %>
      `)
    })

    test("keeps a comment on the rescue clause opening line", () => {
      expectFormattedToMatch(dedent`
        <% begin %>
          <%= x %>
        <% rescue "a" %><%# rubocop:disable Style/StringLiterals %>
          <%= y %>
        <% end %>
      `)
    })

    test("keeps a comment on the opening line of a block nested in an element", () => {
      expectFormattedToMatch(dedent`
        <div>
          <% if "a" %><%# rubocop:disable Style/StringLiterals %>
            <%= x %>
          <% end %>
        </div>
      `)
    })

    test("keeps a comment on the opening line of a block with trimming tags", () => {
      expectFormattedToMatch(dedent`
        <%- if "a" -%><%# rubocop:disable Style/StringLiterals %>
          <%= x %>
        <%- end -%>
      `)
    })

    test("still moves a comment that sits on its own line inside a block", () => {
      expectFormattedToMatch(dedent`
        <% if ready? %>
          <%# a comment %>
          <%= content %>
        <% end %>
      `, { passes: 2 })
    })
  })

  describe("Ruby comment lines at the start or end of a tag (#479)", () => {
    test("preserves Ruby line comments inside multi-line ERB output tag (#479)", () => {
      const source = dedent`
        <%=
        # :nocov:
        rand > 0.5 ? "a" : "b"
        # :nocov:
        %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <%=
          # :nocov:
          rand > 0.5 ? "a" : "b"
          # :nocov:
        %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("keeps the comment on its own line in `if` and `end` tags", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%
            # simplecov:disable
            if Config.development?
          %>
            <%== render("x") %>
          <%
            # simplecov:enable
            end
          %>
        </div>
      `, { passes: 2 })
    })

    test("keeps the comments on their own lines when an `else` closes the block in the same tag", () => {
      const source = dedent`
        <% case name %>
        <% when "a" %>
          <p>a</p>
        <%
          # simplecov:disable
          else
            raise "Invalid icon"
          # simplecov:enable
          end
        %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <% case name %>
        <% when "a" %>
          <p>a</p>
        <%
          # simplecov:disable
          else
            raise "Invalid icon"
          # simplecov:enable
        %>
        <% end %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("keeps leading and trailing comments on `elsif`, `else` and `end` tags", () => {
      expectFormattedToMatch(dedent`
        <% if a %>
          <p>a</p>
        <%
          # :nocov:
          elsif b
          # :nocov:
        %>
          <p>b</p>
        <%
          # :nocov:
          else
        %>
          <p>c</p>
        <%
          end
          # :nocov:
        %>
      `, { passes: 2 })
    })

    test("keeps a comment that is the only line of a tag on its own line", () => {
      expectFormattedToMatch(dedent`
        <%
          # :nocov:
        %>

        <p>x</p>
      `, { passes: 2 })
    })

    test("keeps the comment on its own line in block tags", () => {
      expectFormattedToMatch(dedent`
        <%=
          # :nocov:
          form_with do |form|
        %>
          <p>x</p>
        <%
          # :nocov:
          end
        %>
      `, { passes: 2 })
    })

    test("keeps the comment on its own line in `yield` tags", () => {
      expectFormattedToMatch(dedent`
        <%=
          # :nocov:
          yield :sidebar
          # :nocov:
        %>
      `, { passes: 2 })
    })

    test("keeps the comment on its own line in trimming tags", () => {
      expectFormattedToMatch(dedent`
        <%-
          # :nocov:
          if a
        -%>
          <p>x</p>
        <%-
          # :nocov:
          end
        -%>
      `, { passes: 2 })
    })

    test("keeps blank lines and relative indentation between the lines", () => {
      const source = dedent`
        <%
              # :nocov:
              value = compute(
                1
              )

              if value
        %>
          <p>x</p>
        <% end %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <%
          # :nocov:
          value = compute(
            1
          )

          if value
        %>
          <p>x</p>
        <% end %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("keeps the comment on its own line inside text without adding whitespace around the tag", () => {
      expectFormattedToMatch(dedent`
        <p>before<%=
          # :nocov:
          value
          # :nocov:
        %>after</p>
      `, { passes: 2 })
    })

    test("keeps the comment on its own line inside an attribute value", () => {
      expectFormattedToMatch(dedent`
        <div
          id="<%=
            # :nocov:
            value
            # :nocov:
          %>"
        >
          x
        </div>
      `, { passes: 2 })
    })

    test("does not join the lines of a tag with a comment inside a class attribute", () => {
      expectFormattedToMatch(dedent`
        <div class="card <%=
          # :nocov:
          value
          # :nocov:
        %> wide">x</div>
      `, { passes: 2 })
    })

    test("does not join a trailing comment with the code after it inside a class attribute", () => {
      expectFormattedToMatch(dedent`
        <div class="card <%= value # why
        %> wide">x</div>
      `, { passes: 2 })
    })

    test("does not join the lines of a heredoc inside a class attribute", () => {
      expectFormattedToMatch(dedent`
        <div class="card <%= value(<<~TEXT)
          text
        TEXT
        %> wide">x</div>
      `, { passes: 2 })
    })

    test("keeps the closing tag below a heredoc that follows a leading comment", () => {
      expectFormattedToMatch(dedent`
        <%
          # :nocov:
          notify(<<~TEXT) do
            hello
          TEXT
        %>
          <p>x</p>
        <% end %>
      `, { passes: 2 })
    })

    test("does not reindent a whitespace-significant heredoc below a leading comment", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%=
            # :nocov:
            <<TEXT
        hello
          world
        TEXT
          %>
        </div>
      `, { passes: 2 })
    })

    test("keeps the closing tag below a comment that follows a heredoc", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%=
            # :nocov:
            notify(<<-TEXT)
          hello
            TEXT
            # :nocov:
          %>
        </div>
      `, { passes: 2 })
    })

    test("keeps a leading block comment in column 0 of an `if` tag", () => {
      expectFormattedToMatch(dedent`
        <div>
          <%
        =begin
        note
        =end
        if a
          %>
            <p>x</p>
          <% end %>
        </div>
      `, { passes: 2 })
    })

    test("still moves the code of a tag without comment lines up to the opening tag", () => {
      const source = dedent`
        <%
          if a &&
             b
        %>
          <p>x</p>
        <%
          end
        %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <% if a &&
             b %>
          <p>x</p>
        <% end %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("leaves a comment that was written on the opening line there", () => {
      const source = dedent`
        <% # note
          if a
        %>
          <p>x</p>
        <% end %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <% # note
          if a %>
          <p>x</p>
        <% end %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })

    test("does not treat a `#` line inside a string as a comment", () => {
      const source = dedent`
        <%
          if a == "
        # text"
        %>
          <p>x</p>
        <% end %>
      `

      const result = formatter.format(source)

      expect(result).toEqual(dedent`
        <% if a == "
        # text" %>
          <p>x</p>
        <% end %>
      `)

      expectFormattedToMatch(result, { passes: 2 })
    })
  })
})
