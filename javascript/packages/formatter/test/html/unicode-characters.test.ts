import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"

import dedent from "dedent"

let formatter: Formatter

describe("Unicode character handling", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80
    })
  })

  test("Issue #360: Em dash and curly apostrophe should not corrupt comments", () => {
    const source = dedent`
      <div>
        <p>
        Discover what our team and community are highlighting right now — the
        best talks, tools, and insights we’re curating for developers
        </p>
      </div>

      <!-- HTML comment -->
      <%# ERB comment %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <p>
          Discover what our team and community are highlighting right now — the best
          talks, tools, and insights we’re curating for developers
        </p>
      </div>

      <!-- HTML comment -->
      <%# ERB comment %>
    `)
  })

  test("Em dash alone should not corrupt comments", () => {
    const source = dedent`
      <p>This contains an em dash — here</p>
      <!-- HTML comment -->
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p>This contains an em dash — here</p>
      <!-- HTML comment -->
    `)
  })

  test("Curly apostrophe alone should not corrupt comments", () => {
    const source = dedent`
      <p>This contains a curly apostrophe: we’re testing</p>
      <!-- HTML comment -->
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p>This contains a curly apostrophe: we’re testing</p>
      <!-- HTML comment -->
    `)
  })

  test("Multiple Unicode punctuation characters", () => {
    const source = dedent`
      <div>
        <p>Testing various Unicode: em dash — en dash – curly apostrophe ’hello’</p>
      </div>
      <!-- HTML comment -->
      <%# ERB comment %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <p>Testing various Unicode: em dash — en dash – curly apostrophe ’hello’</p>
      </div>

      <!-- HTML comment -->
      <%# ERB comment %>
    `)
  })

  test("Unicode characters in attributes", () => {
    const source = dedent`
      <div title="Testing — em dash and 'quotes'" data-content="More – unicode">
        Content
      </div>
      <!-- Comment -->
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div title="Testing — em dash and 'quotes'" data-content="More – unicode">
        Content
      </div>
      <!-- Comment -->
    `)
  })

  test("Unicode characters with ERB tags", () => {
    const source = dedent`
      <p>
        <%= "Text with — dash" %> and 'quotes'
      </p>
      <%# ERB comment %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p>
        <%= "Text with — dash" %> and 'quotes'
      </p>
      <%# ERB comment %>
    `)
  })

  test("Complex nested structure with Unicode", () => {
    const source = dedent`
      <article>
        <header>
          <h1>Article — Title with 'quotes'</h1>
        </header>
        <div class="content">
          <p>
            First paragraph with — em dash and ’curly quotes’
          </p>
          <p>
            Second paragraph with – en dash
          </p>
        </div>
      </article>

      <!-- HTML comment here -->
      <%# ERB comment here %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <article>
        <header>
          <h1>Article — Title with 'quotes'</h1>
        </header>

        <div class="content">
          <p>
            First paragraph with — em dash and ’curly quotes’
          </p>

          <p>
            Second paragraph with – en dash
          </p>
        </div>
      </article>

      <!-- HTML comment here -->
      <%# ERB comment here %>
    `)
  })

  test("Unicode in comment content itself", () => {
    const source = dedent`
      <div>Content</div>
      <!-- Comment with — em dash and 'quotes' -->
      <%# ERB comment with — dash and 'apostrophe' %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>Content</div>

      <!-- Comment with — em dash and 'quotes' -->
      <%# ERB comment with — dash and 'apostrophe' %>
    `)
  })

  test("Issue #930: Full-width ideographic space (U+3000) should be preserved", () => {
    const source = '<p>a\u3000b</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>a\u3000b</p>')
  })

  test("Issue #930: Full-width space literal from playground should be preserved", () => {
    const source = '<p>a　b</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>a　b</p>')
  })

  test("Non-breaking space (U+00A0) should be preserved", () => {
    const source = '<p>a\u00A0b</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>a\u00A0b</p>')
  })

  test("Non-breaking space in text content should be preserved", () => {
    const source = '<p>10\u00A0kg of weight</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>10\u00A0kg of weight</p>')
  })

  test("Full-width space in CJK text should be preserved", () => {
    const source = '<p>日本語\u3000テスト</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>日本語\u3000テスト</p>')
  })

  test("Non-breaking space in attributes should be preserved", () => {
    const source = '<div title="10\u00A0kg">Content</div>'
    const result = formatter.format(source)

    expect(result).toBe('<div title="10\u00A0kg">Content</div>')
  })

  test("Mixed NBSP and full-width space should all be preserved", () => {
    const source = '<p>word1\u00A0word2\u3000word3</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>word1\u00A0word2\u3000word3</p>')
  })

  test("Non-breaking space at the edges of an element body should be preserved", () => {
    const source = '<p>\u00A0a\u00A0</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>\u00A0a\u00A0</p>')
  })

  test("Non-breaking space before text content should be preserved", () => {
    const source = '<div>\u00A0text</div>'
    const result = formatter.format(source)

    expect(result).toBe('<div>\u00A0text</div>')
  })

  test("Full-width space at the edges of an element body should be preserved", () => {
    const source = '<p>\u3000a\u3000</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>\u3000a\u3000</p>')
  })

  test("Non-breaking space at the edges of a wrapped body should be preserved", () => {
    const source = '<div>\n  \u00A0One sentence that is quite long and keeps on going for a while.\u00A0\n</div>'
    const result = formatter.format(source)

    expect(result).toBe('<div>\n  \u00A0One sentence that is quite long and keeps on going for a while.\u00A0\n</div>')
  })

  test.each([
    ["a block element", '<div>\u00A0</div>', '<div>\u00A0</div>'],
    ["an inline element", '<span>\u00A0</span>', '<span>\u00A0</span>'],
    ["a button", '<button>\u00A0</button>', '<button>\u00A0</button>'],
    ["a nested inline element", '<div><span>\u00A0</span></div>', '<div><span>\u00A0</span></div>'],
    ["a nested block element", '<div><p>\u00A0</p></div>', '<div>\n  <p>\u00A0</p>\n</div>'],
    ["a wrapped body", '<div>\n  \u00A0\n</div>', '<div>\n  \u00A0\n</div>'],
    ["a wrapped inline body", '<span>\n  \u00A0\n</span>', '<span>\n  \u00A0\n</span>'],
    ["an element that is too long for one line", `<div class="${"a".repeat(80)}">\u00A0</div>`, `<div class="${"a".repeat(80)}">\n  \u00A0\n</div>`],
    ["the gap between inline elements", '<div><b>x</b>\u00A0<b>y</b></div>', '<div><b>x</b>\u00A0<b>y</b></div>'],
    ["the gap between block elements", '<div><p>x</p>\u00A0<p>y</p></div>', '<div>\n  <p>x</p>\n  \u00A0\n  <p>y</p>\n</div>'],
    ["the gap between ERB output tags", '<%= a %>\u00A0<%= b %>', '<%= a %>\u00A0<%= b %>'],
    ["an ERB block", '<% if a %>\n  \u00A0\n<% end %>', '<% if a %>\n  \u00A0\n<% end %>'],
    ["a full-width space body", '<span>\u3000</span>', '<span>\u3000</span>'],
    ["the text after empty inline elements", '<span></span><span></span>\u00A0', '<span></span><span></span>\n\u00A0'],
    ["a block element after empty inline elements", '<div><span></span><span></span>\u00A0</div>', '<div><span></span><span></span>\u00A0</div>'],
  ])("Text holding only a non-ASCII space should be preserved in %s", (_name, source, expected) => {
    const result = formatter.format(source)

    expect(result).toBe(expected)
    expect(formatter.format(result)).toBe(expected)
  })

  test.each([
    ["before text", '<span></span><span></span> x', '<span></span><span></span>\nx'],
    ["between glued inline elements", '<b>x</b><span></span><b>y</b>!', '<b>x</b><span></span><b>y</b>!'],
  ])("Empty inline elements should be preserved %s", (_name, source, expected) => {
    const result = formatter.format(source)

    expect(result).toBe(expected)
    expect(formatter.format(result)).toBe(expected)
  })

  test("NBSP preserved while regular spaces get normalized", () => {
    const source = '<p>word1   word2\u00A0word3   word4</p>'
    const result = formatter.format(source)

    expect(result).toBe('<p>word1 word2\u00A0word3 word4</p>')
  })
})
