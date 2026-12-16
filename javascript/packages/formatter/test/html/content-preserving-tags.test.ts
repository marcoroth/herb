import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"

import dedent from "dedent"

let formatter: Formatter

describe("@herb-tools/formatter - content preserving tags", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80
    })
  })

  test("preserves pre tag content with whitespace", () => {
    const source = dedent`
      <pre>
        function hello() {
          console.log("Hello World");
        }
      </pre>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <pre>
        function hello() {
          console.log("Hello World");
        }
      </pre>
    `)
  })

  test("preserves textarea content with whitespace", () => {
    const source = dedent`
      <textarea>
        This is some text
          with custom indentation
            and spacing
      </textarea>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <textarea>
        This is some text
          with custom indentation
            and spacing
      </textarea>
    `)
  })

  test("preserves inline pre tag content", () => {
    const source = `<pre>code with    spaces</pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre>code with    spaces</pre>`)
  })

  test("preserves inline textarea content", () => {
    const source = `<textarea>text   with   spaces</textarea>`
    const result = formatter.format(source)
    expect(result).toEqual(`<textarea>text   with   spaces</textarea>`)
  })

  test("preserves pre tag with ERB interpolation", () => {
    const source = dedent`
      <pre>
        User: <%= @user.name %>
          ID: <%= @user.id %>
      </pre>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <pre>
        User: <%= @user.name %>
          ID: <%= @user.id %>
      </pre>
    `)
  })

  test("preserves textarea with ERB interpolation", () => {
    const source = dedent`
      <textarea>
        Dear <%= @user.name %>,

        Thank you for your interest.

        Best regards,
        <%= @sender %>
      </textarea>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <textarea>
        Dear <%= @user.name %>,

        Thank you for your interest.

        Best regards,
        <%= @sender %>
      </textarea>
    `)
  })

  test("preserves pre tag with attributes", () => {
    const source = dedent`
      <pre class="code-block" data-language="javascript">
        const x = 10;
          const y = 20;
      </pre>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <pre class="code-block" data-language="javascript">
        const x = 10;
          const y = 20;
      </pre>
    `)
  })

  test("preserves textarea with attributes", () => {
    const source = dedent`
      <textarea rows="5" cols="30" placeholder="Enter text">
        Default content
          with spacing
      </textarea>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <textarea rows="5" cols="30" placeholder="Enter text">
        Default content
          with spacing
      </textarea>
    `)
  })

  test("preserves empty pre tag", () => {
    const source = `<pre></pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre></pre>`)
  })

  test("preserves empty textarea tag", () => {
    const source = `<textarea></textarea>`
    const result = formatter.format(source)
    expect(result).toEqual(`<textarea></textarea>`)
  })

  test("preserves pre tag with special characters", () => {
    const source = dedent`
      <pre>
        <script>
          if (x < 10 && y > 5) {
            console.log("Special chars: & < > \" '");
          }
        </script>
      </pre>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <pre>
        <script>
          if (x < 10 && y > 5) {
            console.log("Special chars: & < > \" '");
          }
        </script>
      </pre>
    `)
  })

  test("preserves pre with inline child element exceeding max line length", () => {
    const content = "x".repeat(66)
    const source = `<div>\n  <pre><code>${content}</code></pre>\n</div>`
    const result = formatter.format(source)
    expect(result).toEqual(source)
    expect(formatter.format(result)).toEqual(result)
  })

  test.each(["", "  "])("does not grow whitespace before a long child opening tag (prefix %j)", (prefix) => {
    const body = `${prefix}<a href="<%= "/example/with/a/long/path/that/causes/the/anchor/to/wrap" %>" class="link primary block"><%= "hello" %></a>`
    const source = `<div>\n  <pre class="heading compact spacing break-word" style="white-space: pre-wrap;">${body}</pre>\n</div>`
    const expected = `<div>\n  <pre\n    class="heading compact spacing break-word"\n    style="white-space: pre-wrap;"\n  >${body}</pre>\n</div>`

    let result = source

    for (let pass = 0; pass < 5; pass++) {
      result = formatter.format(result)
      expect(result).toEqual(expected)
    }
  })

  test("preserves attribute spacing on an element nested inside an ERB block (#2142)", () => {
    const source = `<pre><% if condition %><span class="x">x</span><% end %></pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre><% if condition %><span class="x">x</span><% end %></pre>`)
    expect(formatter.format(result)).toEqual(result)
  })

  test("preserves spacing between multiple attributes on an element nested inside an ERB block", () => {
    const source = `<pre><% if condition %><span class="x" id="y">x</span><% end %></pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre><% if condition %><span class="x" id="y">x</span><% end %></pre>`)
    expect(formatter.format(result)).toEqual(result)
  })

  test.each([
    ["multiline", "<pre>", "</pre>", "\n"],
    ["inline", "<pre>", "</pre>", " "],
    ["nested", "<div>\n  <pre>  ", "</pre>\n</div>", "\n"]
  ])("preserves conditional attributes inside pre (%s)", (_name, before, after, separator) => {
    const source = `${before}<button <% if primary %>${separator}class="primary" title="yes"${separator}<% else %>${separator}disabled hidden${separator}<% end %>>Run</button>${after}`
    const expected = `${before}<button <% if primary %> class="primary" title="yes" <% else %> disabled hidden<% end %>>Run</button>${after}`
    let output = source

    for (let pass = 0; pass < 5; pass++) {
      const result = formatter.formatWithResult(output)
      expect(result.skipped).toBeNull()
      expect(result.output).toEqual(expected)
      output = result.output
    }
  })

  test("preserves the exact attribute whitespace of an element nested inside an ERB block", () => {
    const source = `<pre><% if condition %><span   class="x"\tid="y">x</span><% end %></pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre><% if condition %><span   class="x"\tid="y">x</span><% end %></pre>`)
    expect(formatter.format(result)).toEqual(result)
  })

  test("preserves an element whose attributes wrap across lines inside an ERB block", () => {
    const source = `<pre><% if condition %><span\n  class="x"\n  id="y">x</span><% end %></pre>`
    const result = formatter.format(source)
    expect(result).toEqual(`<pre><% if condition %><span\n  class="x"\n  id="y">x</span><% end %></pre>`)
    expect(formatter.format(result)).toEqual(result)
  })

  test("preserves textarea with ERB control flow", () => {
    const source = dedent`
      <textarea>
        <% if @user.admin? %>
          Admin instructions:
            - Manage users
            - Configure settings
        <% else %>
          User instructions:
            - Update profile
        <% end %>
      </textarea>
    `
    const result = formatter.format(source)
    expect(result).toEqual(dedent`
      <textarea>
        <% if @user.admin? %>
          Admin instructions:
            - Manage users
            - Configure settings
        <% else %>
          User instructions:
            - Update profile
        <% end %>
      </textarea>
    `)
  })

  test("preserves listing tag content with whitespace", () => {
    const source = dedent`
      <listing>
        one     two
          three
      </listing>
    `

    const result = formatter.format(source)

    expect(result).toEqual(source)
  })
})
