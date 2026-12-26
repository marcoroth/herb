import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { IdentityPrinter } from "@herb-tools/printer"
import { Formatter } from "../../src"

import type { Node } from "@herb-tools/core"
import type { ASTRewriter } from "@herb-tools/rewriter"
import type { FormatOptions } from "../../src"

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

  test.each(["space", "tab"] as const)("preserves a marked body with %s indentation", (indentStyle) => {
    const body = "<%# herb:formatter ignore:content %>\n  1. Name: <%= name %>\n\t2. Status: <%=   status %>\n  "
    const source = `<section>\n<div hidden>${body}</div>\n<p   >Other   text</p>\n</section>`
    const options = { indentStyle, maxLineLength: 40 }
    const result = formatter.format(source, options)
    const indent = indentStyle === "tab" ? "\t" : "  "

    expect(result).toContain(`${indent}<div hidden>${body}</div>`)
    expect(result).toContain(`${indent}<p>Other text</p>`)
    expect(formatter.format(result, options)).toEqual(result)
  })

  test("preserves nested markup in a marked inline element", () => {
    const body = `<%# herb:formatter ignore:content %>   <b   >a  b</b><%# herb:disable html-no-duplicate-attributes %>   `
    const source = `<p>Label: <span title="\u{1F4CB}">${body}</span>.</p>`
    const result = formatter.format(source)

    expect(result).toContain(`${body}</span>.`)
    expect(formatter.format(result)).toEqual(result)
  })

  test("adds sibling spacing after a multiline preserved body", () => {
    const element = "<div><%# herb:formatter ignore:content %>\nA\nB\n</div>"
    const sibling = "<p>Other</p>"

    expect(formatter.format(`${element}\n${sibling}`)).toEqual(`${element}\n\n${sibling}`)
  })

  test("propagates embedded newlines to enclosing element spacing", () => {
    const span = "<span><%# herb:formatter ignore:content %>\nA\nB\n</span>"
    const source = `<p>${span}</p>\n<div>Other</div>`

    expect(formatter.format(source)).toEqual(`<p>${span}</p>\n\n<div>Other</div>`)
  })

  describe("herb:formatter ignore:content next to other comments", () => {
    const directive = "<%# herb:formatter ignore:content %>"
    const disable = "<%# herb:disable html-tag-name-lowercase %>"
    const body = `${directive}\nA\n   B  <%=x%>\n`

    function expectFormatted(source: string, expected: string) {
      expect(formatter.format(source)).toEqual(expected)
      expect(formatter.format(expected)).toEqual(expected)
    }

    test("does not duplicate a herb:disable comment before the directive", () => {
      const inline = `<div>${disable}${body}</div>`
      const separateLines = `<div>\n  ${disable}\n  ${body}</div>`

      expectFormatted(inline, inline)
      expectFormatted(separateLines, separateLines)
    })

    test("accepts other comments before the directive", () => {
      const source = `<div><%# A note. %>\n  ${body}</div>`

      expectFormatted(source, source)
    })

    test("has no effect when the directive is spelled differently", () => {
      expectFormatted(
        "<div><%# herb:formatter  ignore:content %>\n a\n   b\n</div>",
        "<div>\n  <%# herb:formatter  ignore:content %>\n  a b\n</div>",
      )
    })

    test("keeps a herb:disable comment on its line before a preserved inline element", () => {
      expectFormatted(`<p>${disable}<span>${body}</span></p>`, `<p>\n  ${disable}<span>${body}</span>\n</p>`)
    })

    test("keeps a herb:disable comment on the opening tag after a blank line is added before the element", () => {
      const nested = "<div>\n    <div>x</div>\n  </div>"
      const source = `<div>\n  <h1>Title</h1>\n  ${nested}\n  <p id="a">${disable}<span>${body}</span></p>\n</div>`
      const expected = `<div>\n  <h1>Title</h1>\n\n  ${nested}\n\n  <p id="a"> ${disable}<span>${body}</span></p>\n</div>`

      expectFormatted(source, expected)
    })

    test("keeps a herb:disable comment on the opening tag of an element rendered inline before a preserved body", () => {
      const source = `<p>Some text <span id="a">${disable}<em>${body}</em></span> more</p>`

      expectFormatted(source, source)
    })

    test("keeps a herb:disable comment with replacement patterns on the opening tag of an inline element", () => {
      const source = `<p>Some text <span id="a"><%# herb:disable html-tag-name-lowercase $' $& %><em>${body}</em></span> more</p>`

      expectFormatted(source, source)
    })

    test("keeps a herb:disable comment on the opening tag when the preserved element is nested", () => {
      const source = `<p>Some text <span id="a">${disable}<strong><em>${body}</em></strong></span> more</p>`

      expectFormatted(source, source)
    })

    test("keeps a herb:disable comment on the opening tag when an attribute contains the tag name", () => {
      const element = `<span id="a">${disable}<em title="<%= '<em' %>">${body}</em></span>`

      expectFormatted(`<p>Some text ${element} more</p>`, `<p>\n  Some text\n  ${element}\n  more\n</p>`)
    })

    test("keeps a herb:disable comment in the open tag of a preserved element", () => {
      const source = `<div ${disable} hidden>${body}</div>`

      expectFormatted(source, source)
    })

    test("moves a herb:disable comment after a preserved element to the end of the line", () => {
      expectFormatted(`<p><span>${body}</span> ${disable}</p>`, `<p><span>${body}</span></p> ${disable}`)
    })

    test("does not move a herb:disable comment into an earlier preserved body with the same tag", () => {
      const preserved = `<div>${directive}\n <p>in  side</p>\n</div>`

      expectFormatted(`${preserved}\n<p>${disable}outside</p>`, `${preserved}\n\n<p>outside</p> ${disable}`)
    })

    test("does not insert a herb:disable comment into an attribute that contains the tag name", () => {
      const text = `${disable}<span title="a <span b">${body}</span>`
      const erb = `${disable}<span title="<%= '<span' %>">${body}</span>`
      const nested = `<p>${disable}<b title='"<b'>x</b><span title="<b>">${body}</span></p>`

      expectFormatted(`<p>${text}</p>`, `<p>\n  ${text}\n</p>`)
      expectFormatted(`<p>${erb}</p>`, `<p>\n  ${erb}\n</p>`)
      expect(formatter.format(nested)).toContain(`>${body}</span>`)
    })

    test("keeps a herb:disable comment on its line after an HTML comment that contains a tag", () => {
      for (const comment of [`<!-- <b title=" -->`, `<!-- <b -->`, `<!-- it's <%= '-->' %> <b title=' -->`]) {
        const source = `<span>${comment}${disable}<em>${body}</em></span>`
        const result = new Formatter(Herb, { indentWidth: 2, maxLineLength: 200 }).format(source)

        expect(result).toEqual(source)
      }
    })

    test("keeps a herb:disable comment on its line after a raw text element that contains a tag", () => {
      const wide = new Formatter(Herb, { indentWidth: 2, maxLineLength: 200 })

      for (const raw of [`<textarea>line1\n<!--</textarea>`, `<textarea>a\n<b title="</textarea>`, `<textarea>${"İ".repeat(12)}\n<!--</textarea>`]) {
        const source = `<span>${raw}${disable}<em>${body}</em></span>`

        expect(wide.format(source)).toEqual(source)
      }
    })

    describe("with pre-rewriters", () => {
      const gappedBody = `${directive}\n<b   >x</b>\n`
      const source = `<div>${gappedBody}</div>`

      function formatWith(rewrite: (node: Node) => Node, input = source, options: FormatOptions = {}) {
        const rewriter = { name: "test", rewrite } as unknown as ASTRewriter

        return new Formatter(Herb, { indentWidth: 2, maxLineLength: 80, preRewriters: [rewriter], ...options }).format(input)
      }

      test("preserves the body when the rewriter changes other parts of the tree", () => {
        const result = formatWith(node => {
          (node as any).children.unshift(...Herb.parse("<p>before</p>\n").value.children)

          return node
        })

        expect(result).toEqual(`<p>before</p>\n\n<div>${gappedBody}</div>`)
      })

      test("keeps each body with its element when the rewriter reorders them", () => {
        const first = `<div id="a">${directive}\nA   a\n</div>`
        const second = `<div id="b">${directive}\nB   b\n</div>`

        const result = formatWith(node => {
          (node as any).children.reverse()

          return node
        }, `${first}\n\n${second}\n`)

        expect(result).toEqual(`${second}\n\n${first}`)
      })

      test("formats the template when the rewriter removes a preserved element", () => {
        const result = formatWith(node => {
          (node as any).children = (node as any).children.filter((child: any) => child.tag_name?.value !== "div")

          return node
        }, `<p   >x</p>\n${source}`)

        expect(result).toEqual("<p>x</p>")
      })

      test("leaves the template alone when the rewriter replaces a preserved element", () => {
        const input = `<p   >x</p>\n${source}`
        const reparse = (node: Node) => Herb.parse(IdentityPrinter.print(node)).value

        expect(formatWith(reparse, input)).toEqual(input)

        expect(formatWith(node => {
          (node as any).children = reparse(node).children

          return node
        }, input)).toEqual(input)
      })

      test("leaves the template alone with tab indentation when the rewriter replaces a preserved element", () => {
        const input = `<section>\n  <div>${gappedBody}</div>\n</section>`
        const reparse = (node: Node) => Herb.parse(IdentityPrinter.print(node)).value

        expect(formatWith(reparse, input, { indentStyle: "tab" })).toEqual(input)
      })

      test("does not use a placeholder character that the rewriter added", () => {
        const result = formatWith(node => {
          (node as any).children.unshift(...Herb.parse("<p>\uFDD00\uFDD0</p>\n").value.children)

          return node
        })

        expect(result).toEqual(`<p>\uFDD00\uFDD0</p>\n\n<div>${gappedBody}</div>`)
      })

      test("leaves the template alone when a rewriter produces a node with parse errors", () => {
        const input = `<p   >x</p>\n${source}`
        const invalid = Herb.parse("<div><%").value

        expect(formatWith(() => invalid, input)).toEqual(input)
      })
    })

    test("leaves the template alone when no character is left for an internal placeholder", () => {
      let candidates = ""

      for (let code = 0xFDD0; code <= 0xFDEF; code++) candidates += String.fromCharCode(code)
      for (let code = 0xE000; code <= 0xF8FF; code++) candidates += String.fromCharCode(code)

      const source = `<p   >${candidates}</p>\n<div>${body}</div>`

      expect(formatter.format(source)).toEqual(source)
    })

    test("does not replace text that looks like an internal placeholder", () => {
      const source = `<p>\uFDD00\uFDD1 and \uFDD0\uFDD00\uFDD1</p>\n\n<div>${body}</div>`

      expectFormatted(source, source)
    })

    test("does not build an internal placeholder from text around a removed comment", () => {
      const source = `<p>\uFDD0${disable}0\uFDD0\uFDD0</p>\n\n<div>${body}</div>`

      expect(formatter.format(source)).toEqual(`<p>\uFDD00\uFDD0\uFDD0</p> ${disable}\n\n<div>${body}</div>`)
    })

    test("has no effect after other content", () => {
      expectFormatted(`<div>text ${directive}\n a\n   b\n</div>`, `<div>text ${directive} a b</div>`)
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
    const expected = `${before}<button <% if primary %> class="primary" title="yes" <% else %> disabled hidden <% end %>>Run</button>${after}`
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
