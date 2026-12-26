import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Token } from "@herb-tools/core"
import { IdentityPrinter } from "../src/index.js"

describe("IdentityPrinter", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function expectPrintRoundTrip(input: string, description: string) {
    test(description, () => {
      const parseResult = Herb.parse(input, { track_whitespace: true })
      expect(parseResult.value).toBeTruthy()

      const printer = new IdentityPrinter()
      const output = printer.print(parseResult.value!)

      expect(output).toBe(input)
    })
  }

  describe("Basic functionality", () => {
    test("is defined", () => {
      expect(IdentityPrinter).toBeDefined()
    })

    test("can be instantiated", () => {
      const printer = new IdentityPrinter()
      expect(printer).toBeInstanceOf(IdentityPrinter)
    })

    test("static print method works", () => {
      const input = '<div>Hello World</div>'
      const parseResult = Herb.parse(input, { track_whitespace: true })
      expect(parseResult.value).toBeTruthy()

      const output = IdentityPrinter.print(parseResult.value!)
      expect(output).toBe(input)
    })

    test("static print method produces same output as instance method", () => {
      const input = '<p class="paragraph">Test paragraph</p>'
      const parseResult = Herb.parse(input, { track_whitespace: true })
      expect(parseResult.value).toBeTruthy()

      const printer = new IdentityPrinter()
      const instanceOutput = printer.print(parseResult.value!)
      const staticOutput = IdentityPrinter.print(parseResult.value!)

      expect(staticOutput).toBe(instanceOutput)
      expect(staticOutput).toBe(input)
    })

    test("static print method respects options", () => {
      const input = '<div id="error">Error'
      const parseResult = Herb.parse(input, { track_whitespace: true })

      expect(() => IdentityPrinter.print(parseResult.value!)).toThrow()

      const output = IdentityPrinter.print(parseResult.value!, { ignoreErrors: true })
      expect(output).toBe(input)
    })
  })

  describe("HTML Structure Round-trip Verification", () => {
    expectPrintRoundTrip('<div>Hello World</div>', 'simple div with text')
    expectPrintRoundTrip('<p>Simple paragraph</p>', 'simple paragraph')
    expectPrintRoundTrip('<span>Inline text</span>', 'simple span')

    expectPrintRoundTrip('<div><p>Nested content</p></div>', 'nested elements')
    expectPrintRoundTrip('<div><p><span>Deep nesting</span></p></div>', 'deeply nested elements')
    expectPrintRoundTrip('<ul><li>Item 1</li><li>Item 2</li></ul>', 'list with items')

    expectPrintRoundTrip('<input type="text" value="test">', 'self-closing tag with attributes')
    expectPrintRoundTrip('<br>', 'self-closing tag without attributes')
    expectPrintRoundTrip('<img src="test.jpg" alt="Test">', 'img tag with attributes')

    expectPrintRoundTrip('<div class="container" id="main">Content</div>', 'element with multiple attributes')
    expectPrintRoundTrip('<input type="text" value="hello world" required>', 'input with various attributes')
    expectPrintRoundTrip('<a href="/path" target="_blank">Link</a>', 'anchor with attributes')
  })

  describe("Whitespace Preservation", () => {
    expectPrintRoundTrip('<div>  Hello  World  </div>', 'multiple spaces in text')
    expectPrintRoundTrip('<div>\n  Hello\n  World\n</div>', 'newlines and indentation')
    expectPrintRoundTrip('<div>\t\tTab indented\t\t</div>', 'tab characters')
    expectPrintRoundTrip('<pre>  Preformatted\n  Text  </pre>', 'preformatted whitespace')
    expectPrintRoundTrip('<code>  const x = 5;  </code>', 'code with spaces')
    expectPrintRoundTrip('<div>   </div>', 'element with only whitespace')
    expectPrintRoundTrip('   <div>Content</div>   ', 'whitespace around elements')
  })

  describe("HTML Comments and Special Elements", () => {
    expectPrintRoundTrip('<!-- This is a comment -->', 'HTML comment')
    expectPrintRoundTrip('<div><!-- Inline comment --></div>', 'comment inside element')
    expectPrintRoundTrip('<!DOCTYPE html>', 'DOCTYPE declaration')
    expectPrintRoundTrip('<!DOCTYPE html><html><body></body></html>', 'DOCTYPE with document structure')
  })

  describe("Empty and Edge Cases", () => {
    expectPrintRoundTrip('', 'empty input')
    expectPrintRoundTrip('<div></div>', 'empty div')
    expectPrintRoundTrip('<p></p>', 'empty paragraph')
    expectPrintRoundTrip('<span></span><div></div>', 'multiple empty elements')
    expectPrintRoundTrip('<div>\n</div>', 'element with only newline')
    expectPrintRoundTrip('   \n   \t   ', 'only whitespace')
  })

  describe("Action View helpers", () => {
    test.each([
      `<%= tag.div "hello" %>`,
      `<%= tag.div content %>`,
      `<%= tag.div { "hello" } %>`,
      `<%= tag.div do %>x<% end %>`,
      `<%= tag.div do %><%= tag.p "x" %><% end %>`,
      `<div><%= tag.b "x" %> y</div>`,
      `<%= content_tag :p, "x", class: "a" %>`,
      `<%= content_tag :p do %>x<% end %>`,
      `<%= link_to "a", "/x" %>`,
      `<%= link_to "/x" %>`,
      `<%= link_to("/x") { "a" } %>`,
      `<%= link_to "/x" do %>a<% end %>`,
      `<%= javascript_tag "alert(1)" %>`,
      `<%= javascript_tag do %>alert(1)<% end %>`,
      `<%= javascript_tag do %>\n  let a = <%= b.to_json %>;\n<% end %>`,
      `<%= javascript_tag do %><% end %>`,
      `<%= javascript_tag do %>\n//<![CDATA[\nalert(1)\n//]]>\n<% end %>`,
      `<%= javascript_tag do %>a<![CDATA[x]]><% end %>`,
      `<%= javascript_include_tag "a" %>`,
      `<%= javascript_include_tag "a", "b" %>`,
      `<%= javascript_include_tag "a", "b", "c", defer: true %>`,
      `<%= stylesheet_link_tag "a", "b" %>`,
      `<%= stylesheet_link_tag "a", "b" %><%= stylesheet_link_tag "a", "b" %>`,
      `<%= stylesheet_link_tag "a", "b" %>\n<%= stylesheet_link_tag "a", "b" %>\n`,
      `<head>\n  <%= javascript_include_tag "a", "b" %>\n  <%= stylesheet_link_tag "c", "d" %>\n</head>`,
      `<% if x %><%= javascript_include_tag "a", "b" %><% else %>y<% end %>`,
      `<div data-x="<%= javascript_include_tag "a", "b" %>"></div>`,
    ])("prints %s unchanged", (template) => {
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })

      expect(IdentityPrinter.print(parseResult.value)).toBe(template)
    })

    test("prints the same helper call again when a printer is reused", () => {
      const template = `<%= javascript_include_tag "a", "b" %>`
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })
      const printer = new IdentityPrinter()

      expect(printer.print(parseResult.value)).toBe(template)
      expect(printer.print(parseResult.value)).toBe(template)
    })

    test("prints every helper element of a list that repeats one", () => {
      const template = `<%= tag.div "hello" %>`
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })
      const [element] = parseResult.value.children

      expect(IdentityPrinter.print([element, element])).toBe(`${template}${template}`)
    })

    test.each([
      [[`<%= tag.div "x" %>`, `tail`]],
      [[`<%= tag.div "x" %>`, `\n`]],
      [[`<%= javascript_include_tag "a", "b" %>`, `tail`]],
      [[`<%= javascript_include_tag "a", "b" %>`, `\n`]],
      [[`<%= javascript_include_tag "a", "b" %>`, `<%= stylesheet_link_tag "c", "d" %>`]],
      [[`<%= javascript_include_tag "a", "b" %>`, `<%= javascript_include_tag "a", "b" %>`]],
      [[`<%= javascript_include_tag "a", "b", "c" %>`, `<%= javascript_include_tag "a", "b", "c" %>`, `tail`]],
    ])("prints the nodes of separately parsed templates %j", (templates) => {
      const nodes = templates.flatMap(template =>
        Herb.parse(template, { track_whitespace: true, action_view_helpers: true }).value.children
      )

      expect(IdentityPrinter.print(nodes)).toBe(templates.join(""))
    })

    test.each([
      `<%= tag.div "x" %>`,
      `<%= javascript_include_tag "c", "d" %>`,
      `<%= javascript_include_tag "a", "b" %>\n`,
    ])("prints %j after a list that ends with the separator of another call", (template) => {
      const options = { track_whitespace: true, action_view_helpers: true }
      const scripts = Herb.parse(`<%= javascript_include_tag "a", "b" %>`, options).value.children
      const nodes = Herb.parse(template, options).value.children

      expect(IdentityPrinter.print([...scripts.slice(0, 2), ...nodes])).toBe(`<%= javascript_include_tag "a", "b" %>${template}`)
    })

    test("prints a helper call with several sources once when its first tag was edited", () => {
      const parseResult = Herb.parse(`<%= javascript_include_tag "a", "b" %>`, { track_whitespace: true, action_view_helpers: true })
      const [element] = parseResult.value.children as any[]

      element.open_tag.content = Token.from("TOKEN_ERB_CONTENT", ` javascript_include_tag "c", "b" `)

      expect(IdentityPrinter.print(parseResult.value)).toBe(`<%= javascript_include_tag "c", "b" %>`)
    })

    test.each([
      [`<%= tag.br "x" %>`, `<%= tag.br "x" %>`],
      [`<%= tag.br do %>x<% end %>`, `<%= tag.br do %>x`],
      [`<%= tag.div do %>x`, `<%= tag.div do %>x`],
    ])("prints %s with parse errors", (template, expected) => {
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })

      expect(IdentityPrinter.print(parseResult.value, { ignoreErrors: true })).toBe(expected)
    })
  })
})
