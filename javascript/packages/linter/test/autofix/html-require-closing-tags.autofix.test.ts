import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { HTMLRequireClosingTagsRule } from "../../src/rules/html-require-closing-tags.js"

describe("html-require-closing-tags autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function autofix(source: string, includeUnsafe = false) {
    return new Linter(Herb, [HTMLRequireClosingTagsRule]).autofix(source, undefined, undefined, { includeUnsafe })
  }

  function expectFix(input: string, expected: string, count: number, includeUnsafe = false) {
    const result = autofix(input, includeUnsafe)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(count)
    expect(result.unfixed).toHaveLength(0)
    expect(Herb.parse(result.source, { strict: true }).recursiveErrors()).toEqual([])
    expect(autofix(result.source, includeUnsafe).source).toBe(expected)
  }

  function expectUnsafeFix(input: string, expected: string, count: number) {
    const result = autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(count)

    expectFix(input, expected, count, true)
  }

  test("closes list items before the whitespace that follows them", () => {
    const input = dedent`
      <ul>
        <li>Item 1
        <li>Item 2
        <li>Item 3
      </ul>
    `

    const expected = dedent`
      <ul>
        <li>Item 1</li>
        <li>Item 2</li>
        <li>Item 3</li>
      </ul>
    `

    expectFix(input, expected, 3)
  })

  test("only closes the items that leave it out", () => {
    const input = dedent`
      <ul>
        <li>Item 1
        <li>Item 2</li>
        <li>Item 3
      </ul>
    `

    const expected = dedent`
      <ul>
        <li>Item 1</li>
        <li>Item 2</li>
        <li>Item 3</li>
      </ul>
    `

    expectFix(input, expected, 2)
  })

  test("closes items on a single line", () => {
    const input = '<ul><li>Item 1<li>Item 2</ul>'

    const expected = '<ul><li>Item 1</li><li>Item 2</li></ul>'

    expectFix(input, expected, 2)
  })

  test("closes nested elements from the inside out", () => {
    const input = dedent`
      <ul>
        <li><p>Text
        <li><p>Text
      </ul>
    `

    const expected = dedent`
      <ul>
        <li><p>Text</p></li>
        <li><p>Text</p></li>
      </ul>
    `

    expectFix(input, expected, 4)
  })

  test("closes nested lists", () => {
    const input = dedent`
      <ul>
        <li>Item 1
          <ul>
            <li>Nested
          </ul>
        <li>Item 2
      </ul>
    `

    const expected = dedent`
      <ul>
        <li>Item 1
          <ul>
            <li>Nested</li>
          </ul></li>
        <li>Item 2</li>
      </ul>
    `

    expectFix(input, expected, 3)
  })

  test("closes table sections, rows, and cells", () => {
    const input = dedent`
      <table>
        <thead>
          <tr>
            <th>Header 1
            <th>Header 2
        <tbody>
          <tr>
            <td>Cell 1
            <td>Cell 2
      </table>
    `

    const expected = dedent`
      <table>
        <thead>
          <tr>
            <th>Header 1</th>
            <th>Header 2</th></tr></thead>
        <tbody>
          <tr>
            <td>Cell 1</td>
            <td>Cell 2</td></tr></tbody>
      </table>
    `

    expectFix(input, expected, 8)
  })

  test("closes options", () => {
    const input = dedent`
      <select>
        <option>Option 1
        <option>Option 2
      </select>
    `

    const expected = dedent`
      <select>
        <option>Option 1</option>
        <option>Option 2</option>
      </select>
    `

    expectFix(input, expected, 2)
  })

  test("closes empty elements", () => {
    const input = dedent`
      <ul>
        <li>
        <li>
      </ul>
    `

    const expected = dedent`
      <ul>
        <li></li>
        <li></li>
      </ul>
    `

    expectFix(input, expected, 2)
  })

  test("closes a paragraph at the end of the template", () => {
    const input = "<p>Text\n"

    const expected = "<p>Text</p>\n"

    expectFix(input, expected, 1)
  })

  test("closes a paragraph before a block element", () => {
    const input = dedent`
      <p>Text

      <div>Content</div>
    `

    const expected = dedent`
      <p>Text</p>

      <div>Content</div>
    `

    expectFix(input, expected, 1)
  })

  test("keeps comments in the element", () => {
    const input = dedent`
      <ul>
        <li>Item 1 <!-- comment -->
        <li>Item 2 <%# comment %>
      </ul>
    `

    const expected = dedent`
      <ul>
        <li>Item 1 <!-- comment --></li>
        <li>Item 2 <%# comment %></li>
      </ul>
    `

    expectFix(input, expected, 2)
  })

  test("keeps non-breaking spaces in the element", () => {
    const input = "<p>Text\u00a0\n"

    const expected = "<p>Text\u00a0</p>\n"

    expectFix(input, expected, 1)
  })

  test("fixes elements with long runs of whitespace in their text", () => {
    const whitespace = "\t".repeat(150_000)
    const input = `<p>One${whitespace}Two\n`

    const expected = `<p>One${whitespace}Two</p>\n`

    expectFix(input, expected, 1)
  })

  test("keeps Windows line endings", () => {
    const input = "<ul>\r\n  <li>Item\r\n</ul>"

    const expected = "<ul>\r\n  <li>Item</li>\r\n</ul>"

    expectFix(input, expected, 1)
  })

  test("keeps the casing of the tag name", () => {
    const input = '<ul><LI>Item</ul>'

    const expected = '<ul><LI>Item</LI></ul>'

    expectFix(input, expected, 1)
  })

  test("keeps attributes", () => {
    const input = dedent`
      <ul>
        <li class="item" id="first">Item
      </ul>
    `

    const expected = dedent`
      <ul>
        <li class="item" id="first">Item</li>
      </ul>
    `

    expectFix(input, expected, 1)
  })

  describe("where HTML requires the closing tag", () => {
    test("closes dt at the end of dl", () => {
      const input = dedent`
        <dl>
          <dt>Term
        </dl>
      `

      const expected = dedent`
        <dl>
          <dt>Term</dt>
        </dl>
      `

      expectFix(input, expected, 1)
    })

    test("closes dt and dd", () => {
      const input = dedent`
        <dl>
          <dt>Term 1
          <dd>Definition 1
          <dt>Term 2
        </dl>
      `

      const expected = dedent`
        <dl>
          <dt>Term 1</dt>
          <dd>Definition 1</dd>
          <dt>Term 2</dt>
        </dl>
      `

      expectFix(input, expected, 3)
    })

    test("closes p in a custom element", () => {
      const input = dedent`
        <turbo-frame id="post">
          <p>Paragraph
        </turbo-frame>
      `

      const expected = dedent`
        <turbo-frame id="post">
          <p>Paragraph</p>
        </turbo-frame>
      `

      expectFix(input, expected, 1)
    })

    test("closes p before summary", () => {
      const input = '<details><p>Text<summary>Summary</summary></details>'

      const expected = '<details><p>Text</p><summary>Summary</summary></details>'

      expectFix(input, expected, 1)
    })
  })

  describe("with ERB", () => {
    test("closes an element that ends with an ERB tag", () => {
      const input = dedent`
        <ul>
          <li><%= first %>
          <li><%= second %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <li><%= first %></li>
          <li><%= second %></li>
        </ul>
      `

      expectFix(input, expected, 2)
    })

    test("closes an element that ends with an ERB block", () => {
      const input = dedent`
        <ul>
          <li>
            <% if admin? %>
              Admin
            <% end %>
          <li>Item
        </ul>
      `

      const expected = dedent`
        <ul>
          <li>
            <% if admin? %>
              Admin
            <% end %></li>
          <li>Item</li>
        </ul>
      `

      expectFix(input, expected, 2)
    })

    test("closes items in a loop", () => {
      const input = dedent`
        <ul>
          <% items.each do |item| %>
            <li><%= item %>
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% items.each do |item| %>
            <li><%= item %></li>
          <% end %>
        </ul>
      `

      expectFix(input, expected, 1)
    })

    test("closes items in every branch", () => {
      const input = dedent`
        <ul>
          <% if admin? %>
            <li>Admin
          <% elsif member? %>
            <li>Member
          <% else %>
            <li>Guest
          <% end %>
          <li>Last
        </ul>
      `

      const expected = dedent`
        <ul>
          <% if admin? %>
            <li>Admin</li>
          <% elsif member? %>
            <li>Member</li>
          <% else %>
            <li>Guest</li>
          <% end %>
          <li>Last</li>
        </ul>
      `

      expectFix(input, expected, 4)
    })

    test("closes items in case branches", () => {
      const input = dedent`
        <ul>
          <% case role %>
          <% when :admin %>
            <li>Admin
          <% else %>
            <li>Guest
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% case role %>
          <% when :admin %>
            <li>Admin</li>
          <% else %>
            <li>Guest</li>
          <% end %>
        </ul>
      `

      expectFix(input, expected, 2)
    })

    test("closes items in every clause of a begin block", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <li>Item
          <% rescue %>
            <li>Error
          <% else %>
            <li>Done
          <% ensure %>
            <li>Last
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <li>Item</li>
          <% rescue %>
            <li>Error</li>
          <% else %>
            <li>Done</li>
          <% ensure %>
            <li>Last</li>
          <% end %>
        </ul>
      `

      expectFix(input, expected, 4)
    })

    test("closes items in a rescue clause before an else clause with text", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <%= item %>
          <% rescue %>
            <li>Error
          <% else %>
            Done
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <%= item %>
          <% rescue %>
            <li>Error</li>
          <% else %>
            Done
          <% end %>
        </ul>
      `

      expectFix(input, expected, 1)
    })

    test("closes items at the end of a helper block", () => {
      const input = dedent`
        <%= tag.ul do %>
          <li>Item
        <% end %>
        Text
      `

      const expected = dedent`
        <%= tag.ul do %>
          <li>Item</li>
        <% end %>
        Text
      `

      expectFix(input, expected, 1)
    })
  })

  describe("is unsafe when", () => {
    test("text follows the branch", () => {
      const input = dedent`
        <ul>
          <% if active %><li class="active"><% else %><li><% end %>Text
        </ul>
      `

      const expected = dedent`
        <ul>
          <% if active %><li class="active"></li><% else %><li></li><% end %>Text
        </ul>
      `

      expectUnsafeFix(input, expected, 2)
    })

    test("ERB output follows the branch", () => {
      const input = dedent`
        <ul>
          <% if active %>
            <li>Item
          <% end %>
          <%= more %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% if active %>
            <li>Item</li>
          <% end %>
          <%= more %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("another branch continues the element", () => {
      const input = dedent`
        <ul>
          <% if active %>
            <li>Item
          <% end %>
          <% if admin? %>Admin<% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% if active %>
            <li>Item</li>
          <% end %>
          <% if admin? %>Admin<% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("the next iteration continues the element", () => {
      const input = dedent`
        <ul>
          <% items.each do |item| %>
            Text
            <li><%= item %>
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% items.each do |item| %>
            Text
            <li><%= item %></li>
          <% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("an ensure clause continues the element", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <li>Item
          <% ensure %>
            Tail
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <li>Item</li>
          <% ensure %>
            Tail
          <% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("an else clause continues the element after the body of a begin block", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <li>Item
          <% rescue %>
          <% else %>
            Tail
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <li>Item</li>
          <% rescue %>
          <% else %>
            Tail
          <% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("an ensure clause continues the element after a rescue clause", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <%= item %>
          <% rescue %>
            <li>Error
          <% ensure %>
            Tail
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <%= item %>
          <% rescue %>
            <li>Error</li>
          <% ensure %>
            Tail
          <% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("a rescue clause continues the element", () => {
      const input = dedent`
        <ul>
          <% begin %>
            <% if active %><li>Item<% end %>
            <% process! %>
          <% rescue %>
            Failed
          <% end %>
        </ul>
      `

      const expected = dedent`
        <ul>
          <% begin %>
            <% if active %><li>Item</li><% end %>
            <% process! %>
          <% rescue %>
            Failed
          <% end %>
        </ul>
      `

      expectUnsafeFix(input, expected, 1)
    })

    test("a non-breaking space follows the branch", () => {
      const input = "<ul><% if active %><li>Item<% end %> \u00a0 </ul>"

      const expected = "<ul><% if active %><li>Item</li><% end %> \u00a0 </ul>"

      expectUnsafeFix(input, expected, 1)
    })

    test("a tag in a branch ends the element", () => {
      const input = dedent`
        <div>
          <p>Text
          <% if admin? %>
            <div>Admin</div>
          <% end %>
        </div>
      `

      const expected = dedent`
        <div>
          <p>Text
          <% if admin? %>
            <div>Admin</div>
          <% end %></p>
        </div>
      `

      expectUnsafeFix(input, expected, 1)
    })
  })

  test("fixes the safe offenses next to unsafe ones", () => {
    const input = dedent`
      <ul>
        <li>Home
        <% if admin? %>
          <li>Admin
        <% end %>
      </ul>
    `

    const expected = dedent`
      <ul>
        <li>Home
        <% if admin? %>
          <li>Admin</li>
        <% end %>
      </ul>
    `

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(1)
    expect(autofix(result.source).source).toBe(expected)
  })

  test("fixes a single offense of nested elements", () => {
    const input = "<ul>\n  <li><p>Text\n</ul>"
    const linter = new Linter(Herb, [HTMLRequireClosingTagsRule])
    const [listItem, paragraph] = linter.lint(input).offenses

    expect(linter.autofix(input, undefined, [listItem]).source).toBe("<ul>\n  <li><p>Text</li>\n</ul>")
    expect(linter.autofix(input, undefined, [paragraph]).source).toBe("<ul>\n  <li><p>Text</p>\n</ul>")
  })
})
