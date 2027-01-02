import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { IdentityPrinter } from "@herb-tools/printer"
import { Minifier, minify } from "../src/index.js"

describe("Minifier", () => {
  let minifier: Minifier

  beforeAll(async () => {
    minifier = new Minifier(Herb)
    await minifier.initialize()
  })

  describe("top-level minify function", () => {
    test("minify", () => {
      const template = `<div>  <span>Hello</span>  </div>`
      const parseResult = Herb.parse(template)

      expect(minify(parseResult.value)).toBe(`<div><span>Hello</span></div>`)
      expect(IdentityPrinter.print(parseResult.value)).toBe(template)
    })
  })

  describe("basic minification", () => {
    test("removes whitespace between tags", () => {
      const template = `<div>  <span>Hello</span>  </div>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><span>Hello</span></div>`)
    })

    test("collapses multiple spaces to single space in text", () => {
      const template = `<div>Hello    World</div>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div>Hello World</div>`)
    })

    test("removes newlines and indentation", () => {
      const template = dedent`
        <div class="container">
          <h1>Hello World</h1>
          <p>This is a test</p>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="container"><h1>Hello World</h1><p>This is a test</p></div>`)
    })

    test("handles nested elements", () => {
      const template = dedent`
        <div>
          <ul>
            <li>Item 1</li>
            <li>Item 2</li>
            <li>Item 3</li>
          </ul>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><ul><li>Item 1</li><li>Item 2</li><li>Item 3</li></ul></div>`)
    })
  })

  describe("whitespace between elements", () => {
    test("keeps the space between text and a following inline element", () => {
      expect(minifier.minifyString(`<div>Hello <b>world</b></div>`)).toBe(`<div>Hello <b>world</b></div>`)
    })

    test("keeps the space between an inline element and following text", () => {
      expect(minifier.minifyString(`<div><b>Hello</b> world</div>`)).toBe(`<div><b>Hello</b> world</div>`)
    })

    test("keeps the space between two inline elements", () => {
      expect(minifier.minifyString(`<p><span>a</span> <span>b</span></p>`)).toBe(`<p><span>a</span> <span>b</span></p>`)
    })

    test("collapses a run of whitespace between two inline elements to one space", () => {
      expect(minifier.minifyString(`<p><span>a</span>   \n   <span>b</span></p>`)).toBe(`<p><span>a</span> <span>b</span></p>`)
    })

    test("keeps the spaces around an inline element inside a sentence", () => {
      expect(minifier.minifyString(`<p>one <a href="/x">two</a> three</p>`)).toBe(`<p>one <a href="/x">two</a> three</p>`)
    })

    test("drops the whitespace between two block elements", () => {
      expect(minifier.minifyString(`<div><p>a</p>   <p>b</p></div>`)).toBe(`<div><p>a</p><p>b</p></div>`)
    })

    test("drops the whitespace between text and a following block element", () => {
      expect(minifier.minifyString(`<div>Hello <p>world</p></div>`)).toBe(`<div>Hello<p>world</p></div>`)
    })

    test("drops the leading and trailing whitespace of a block", () => {
      expect(minifier.minifyString(`<div>  Hello  </div>`)).toBe(`<div>Hello</div>`)
    })

    test("keeps the space between text and a void inline element", () => {
      expect(minifier.minifyString(`<div>Hello <img src="x.png"> world</div>`)).toBe(`<div>Hello <img src="x.png"> world</div>`)
    })
  })

  describe("preserve whitespace in special tags", () => {
    test("preserves whitespace in <pre> tags", () => {
      const template = dedent`
        <div>
          <pre>
            Line 1
              Line 2
                Line 3
          </pre>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(dedent`
        <div><pre>
            Line 1
              Line 2
                Line 3
          </pre></div>
      `)
    })

    test("collapses whitespace in <code> tags, which render with `white-space: normal`", () => {
      const template = dedent`
        <div>
          <code>const x = 1
          const y = 2</code>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><code>const x = 1 const y = 2</code></div>`)
    })

    test("preserves whitespace in <textarea> tags", () => {
      const template = dedent`
        <div>
          <textarea>
        line 1
          line 2
        </textarea>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(dedent`
        <div><textarea>
        line 1
          line 2
        </textarea></div>
      `)
    })

    test("preserves whitespace in <script> tags", () => {
      const template = dedent`
        <div>
          <script>
            // a comment
            const x = 1
          </script>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(dedent`
        <div><script>
            // a comment
            const x = 1
          </script></div>
      `)
    })

    test("preserves whitespace in <style> tags", () => {
      const template = dedent`
        <div>
          <style>
            .a { color: red }
          </style>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(dedent`
        <div><style>
            .a { color: red }
          </style></div>
      `)
    })

    test("handles nested preserve-whitespace tags", () => {
      const template = dedent`
        <div>
          <pre>
            <code>
              function test() {
                return true
              }
            </code>
          </pre>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(dedent`
        <div><pre>
            <code>
              function test() {
                return true
              }
            </code>
          </pre></div>
      `)
    })

    test("preserves whitespace beside a conditional <pre> tag", () => {
      const template = `<% if x %><pre>  <% end %>a  b<% if x %>  </pre><% end %>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<%if x%><pre>  <%end%>a  b<%if x%>  </pre><%end%>`)
    })

    test("preserves whitespace between <pre> and an element sharing its conditionals", () => {
      const template = `<% if x %><pre>  <code>  <% end %>a  b<% if x %>  </code>  </pre><% end %>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<%if x%><pre>  <code>  <%end%>a  b<%if x%>  </code>  </pre><%end%>`)
    })

    test("preserves whitespace in <pre> when only the opening conditional is shared", () => {
      const template = `<% if x %><pre>  <code>  <% end %>a  b<% if x %>  </code>  <% end %>  c  <% if x %>  </pre><% end %>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<%if x%><pre>  <code>  <%end%>a  b<%if x%>  </code>  <%end%>  c  <%if x%>  </pre><%end%>`)
    })

    test("collapses whitespace around <pre> in a shared conditional", () => {
      const template = `<% if x %>  <div>  <pre>  <% end %>a  b<% if x %>  </pre>  </div>  <% end %>  <p>  c  d  </p>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<%if x%><div><pre>  <%end%>a  b<%if x%>  </pre></div><%end%><p>c d</p>`)
    })
  })

  describe("attributes", () => {
    test("preserves attributes", () => {
      const template = `<div class="container" id="main">Content</div>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="container" id="main">Content</div>`)
    })

    test("drops the space before a self-closing tag when the last value is quoted", () => {
      const template = `<div><img src="test.jpg" /></div>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><img src="test.jpg"/></div>`)
    })

    test("keeps the space before a self-closing tag when the last value is unquoted", () => {
      const template = `<div><img src=test.jpg /></div>`
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><img src=test.jpg /></div>`)
    })
  })

  describe("ERB support", () => {
    test("handles ERB output tags", () => {
      const template = dedent`
        <div>
          <%= user.name %>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><%=user.name%></div>`)
    })

    test("handles ERB conditionals", () => {
      const template = dedent`
        <div>
          <% if admin? %>
            <span>Admin</span>
          <% else %>
            <span>User</span>
          <% end %>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><%if admin?%><span>Admin</span><%else%> <span>User</span><%end%></div>`)
    })

    test("handles ERB output", () => {
      const template = dedent`
        <div> Hello <%= world %> </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div>Hello <%=world%></div>`)
    })

    test("handles ERB output-2", () => {
      const template = dedent`
        <div>   Hello    <%= world %>      </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div>Hello <%=world%></div>`)
    })

    test("handles ERB output-2", () => {
      const template = dedent`
        <div>   Hello    <%= world %>      !</div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div>Hello <%=world%> !</div>`)
    })
  })

  describe("HTML attributes", () => {
    test("class", () => {
      const template = `<div     class="  one    two    "     id=" abc "   ></div>`

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="one two" id=" abc "></div>`)
    })
    test("keeps the spaces around an ERB conditional in a class list", () => {
      const template = `<div class="a <% if wide? %>wide<% end %> b">x</div>`

      expect(minifier.minifyString(template)).toBe(`<div class="a <%if wide?%>wide<%end%> b">x</div>`)
    })

    test("class with erb", () => {
      const template = `<div     class="  one    <%= two %>    "     id=" abc "   ></div>`

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="one <%=two%>" id=" abc "></div>`)
    })

    test("non-class", () => {
      const template = `<input     value="  one    two    "     id=" input "  />`

      const result = minifier.minifyString(template)

      expect(result).toBe(`<input value="  one    two    " id=" input "/>`)
    })

    test("with newlines", () => {
      const template = dedent`
        <div
          class="
           one   <%= two %>  three
          "
          disabled
        >

          Hello     <%= world %>      !

        </div>
      `

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="one <%=two%> three" disabled>Hello <%=world%> !</div>`)
    })

    test("with spaces around =", () => {
      const template = dedent`
        <div class  =  "value"></div>
      `

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div class="value"></div>`)
    })

    test("attribute wrapped in if", () => {
      const template = dedent`
        <div

          <% if valid? %>

            class="
             one   <%= two %>  three
            "


          <% end %>

          disabled
        >

          Hello     <%= world %>      !

        </div>
      `

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div <%if valid?%>class="one <%=two%> three"<%end%> disabled>Hello <%=world%> !</div>`)
    })

    test("two attributes wrapped in if", () => {
      const template = dedent`
        <div

          <% if valid? %>

            class="
             one   <%= two %>  three
            "

            id="one"
          <% end %>

          disabled
        >

          Hello     <%= world %>      !

        </div>
      `

      const result = minifier.minifyString(template)

      expect(result).toBe(`<div <%if valid?%>class="one <%=two%> three" id="one"<%end%> disabled>Hello <%=world%> !</div>`)
    })
  })

  describe("ERB output next to attributes", () => {
    test("keeps a space between a quoted attribute and ERB output", () => {
      expect(minifier.minifyString(`<div class="x" <%= foo %>></div>`)).toBe(`<div class="x" <%=foo%>></div>`)
      expect(minifier.minifyString(`<div class="x"   <%= tag.attributes(**foo) %>></div>`)).toBe(`<div class="x" <%=tag.attributes(**foo)%>></div>`)
    })

    test("doesn't add a space between a quoted attribute and an ERB statement", () => {
      expect(minifier.minifyString(`<div class="x" <% if a %>id="y"<% end %>></div>`)).toBe(`<div class="x"<%if a%> id="y"<%end%>></div>`)
    })
  })

  describe("`tag.attributes` parsed with `action_view_helpers`", () => {
    test.each([
      [`<div <%= tag.attributes role: "ab" %>></div>`, `<div role="ab"></div>`],
      [`<div <%= tag.attributes :role => "ab" %>></div>`, `<div role="ab"></div>`],
      [`<div <%= tag.attributes role: "a" "b" %>></div>`, `<div role="ab"></div>`],
      [`<div <%= tag.attributes role: "a#{b}" %>></div>`, `<div role="a<%=b%>"></div>`],
      [`<div <%= tag.attributes role: foo %>></div>`, `<div role="<%=foo%>"></div>`],
      [`<div <%= tag.attributes class: "a #{b} c", id: "q" %>></div>`, `<div class="a <%=b%> c" id="q"></div>`],
      [`<div <%= tag.attributes data: { x: 1, y: "z#{q}" } %>></div>`, `<div data-x="1" data-y="z<%=q%>"></div>`],
      [`<div <%= tag.attributes title: 'say "hi"' %>></div>`, `<div title="say &quot;hi&quot;"></div>`],
      [`<div <%= tag.attributes title: "say \\"#{b}\\"" %>></div>`, `<div title="say &quot;<%=b%>&quot;"></div>`],
      [`<div <%= tag.attributes class: 'a["b"]  c' %>></div>`, `<div class="a[&quot;b&quot;] c"></div>`],
      [`<div <%= tag.attributes title: "&copy;" %>></div>`, `<div title="&amp;copy;"></div>`],
      [`<div <%= tag.attributes :title => "a & #{b}" %>></div>`, `<div title="a &amp; <%=b%>"></div>`],
      [`<div <%= tag.attributes class: "&quot;", data: { x: "&lt;" } %>></div>`, `<div class="&amp;quot;" data-x="&amp;lt;"></div>`],
      [`<div title="&copy;" alt = "&lt;" <%= tag.attributes role: "&gt;" %> lang="&amp;"></div>`, `<div title="&copy;" alt="&lt;" role="&amp;gt;" lang="&amp;"></div>`],
      [`<div <%= tag.attributes title: "it's" %>></div>`, `<div title="it's"></div>`],
      [`<div title='say "hi"' <%= tag.attributes role: "a" %>></div>`, `<div title='say "hi"' role="a"></div>`],
      [`<div <%= tag.attributes(**foo) %>></div>`, `<div <%=tag.attributes({**foo})%>></div>`],
      [`<div <%= tag.attributes(role: "a", **foo) %> title="t"></div>`, `<div role="a" <%=tag.attributes({**foo})%> title="t"></div>`],
    ])("minifies %s", (template, expected) => {
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })

      expect(minify(parseResult.value)).toBe(expected)
    })

    test("keeps an element helper call", () => {
      const template = `<%= tag.div role: "a#{b}" %>`
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })

      expect(minify(parseResult.value)).toBe(`<%=tag.div role: "a#{b}"%>`)
    })
  })

  describe("element helpers parsed with `action_view_helpers`", () => {
    test.each([
      [`<%= tag.div "hello" %>`, `<%=tag.div "hello"%>`],
      [`<%= tag.div content %>`, `<%=tag.div content%>`],
      [`<%= tag.div { "hello" } %>`, `<%=tag.div { "hello" }%>`],
      [`<%= tag.div do %> x <% end %>`, `<%=tag.div do%>x<%end%>`],
      [`<%= tag.div do %> <%= tag.p "x" %> <% end %>`, `<%=tag.div do%><%=tag.p "x"%><%end%>`],
      [`<p>a  <%= tag.b "x" %>  y</p>`, `<p>a <%=tag.b "x"%> y</p>`],
      [`<%= content_tag :p, "x", class: "a" %>`, `<%=content_tag :p, "x", class: "a"%>`],
      [`<%= content_tag :p do %> x <% end %>`, `<%=content_tag :p do%>x<%end%>`],
      [`<%= link_to "a", "/x" %>`, `<%=link_to "a", "/x"%>`],
      [`<%= link_to "/x" %>`, `<%=link_to "/x"%>`],
      [`<%= link_to("/x") { "a" } %>`, `<%=link_to("/x") { "a" }%>`],
      [`<%= link_to "/x" do %>a<% end %>`, `<%=link_to "/x" do%>a<%end%>`],
      [`<%= javascript_tag "alert(1)" %>`, `<%=javascript_tag "alert(1)"%>`],
      [`<%= javascript_tag do %>alert(1)<% end %>`, `<%=javascript_tag do%>alert(1)<%end%>`],
      [`<%= javascript_tag do %>\n  alert(<%= x %>)\n<% end %>`, `<%=javascript_tag do%>\n  alert(<%=x%>)\n<%end%>`],
      [`<%= javascript_include_tag "a", "b" %>`, `<%=javascript_include_tag "a", "b"%>`],
      [`<%= stylesheet_link_tag "a", "b" %>`, `<%=stylesheet_link_tag "a", "b"%>`],
      [`<head> <%= javascript_include_tag "a", "b" %> <%= stylesheet_link_tag "c", "d" %> </head>`, `<head><%=javascript_include_tag "a", "b"%><%=stylesheet_link_tag "c", "d"%></head>`],
    ])("minifies %s", (template, expected) => {
      const parseResult = Herb.parse(template, { track_whitespace: true, action_view_helpers: true })

      expect(minify(parseResult.value)).toBe(expected)
    })
  })

  describe("comments", () => {
    test("removes HTML comments", () => {
      expect(minifier.minifyString(`<div><!-- a comment --><p>x</p></div>`)).toBe(`<div><p>x</p></div>`)
    })

    test("removes ERB comments", () => {
      expect(minifier.minifyString(`<div><%# a comment %><p>x</p></div>`)).toBe(`<div><p>x</p></div>`)
    })

    test("removes the whitespace a removed comment leaves behind", () => {
      const template = dedent`
        <div>
          <!-- a comment -->
          <p>x</p>
        </div>
      `

      expect(minifier.minifyString(template)).toBe(`<div><p>x</p></div>`)
    })

    test("collapses the whitespace around a comment between inline elements to one space", () => {
      const template = `<p><span>a</span> <!-- a comment --> <span>b</span></p>`

      expect(minifier.minifyString(template)).toBe(`<p><span>a</span> <span>b</span></p>`)
    })

    test("keeps downlevel-revealed conditional comments", () => {
      const template = `<div><!--[if lt IE 9]><script src="shim.js"></script><![endif]--><p>x</p></div>`

      expect(minifier.minifyString(template)).toBe(`<div><!--[if lt IE 9]><script src="shim.js"></script><![endif]--><p>x</p></div>`)
    })

    test("keeps Herb directives, which reach the minifier as ERB comments", () => {
      const template = `<div><%# herb:state count = 0 %><p>x</p></div>`

      expect(minifier.minifyString(template)).toBe(`<div><%# herb:state count = 0 %><p>x</p></div>`)
    })

    test("removes comments inside inline elements", () => {
      expect(minifier.minifyString(`<span>a<!-- c -->b</span>`)).toBe(`<span>ab</span>`)
    })
  })

  describe("Ruby that newlines hold together", () => {
    test("keeps a newline after a tag whose content ends in a Ruby comment", () => {
      const template = dedent`
        <% # one
          # two %>
        <%= foo(
          bar: 1
        ) %>
      `

      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
      expect(result).toBe(dedent`
        <% # one
          # two %>
        <%= foo(
          bar: 1
        ) %>
      `)
    })

    test("keeps a newline after a branch tag whose content ends in a Ruby comment", () => {
      const template = dedent`
        <% if admin? %>
          <p>Admin</p>
        <% else # everyone else %>
          <p>User</p>
        <% end %>
      `

      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
      expect(result).toBe(`<%if admin?%><p>Admin</p><%else # everyone else%>\n<p>User</p><%end%>`)
    })

    test("keeps a newline after a block tag whose content ends in a Ruby comment", () => {
      const template = dedent`
        <% talks.each do |talk| # newest first %>
          <p><%= talk %></p>
        <% end %>
      `

      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
    })

    test("does not trim multi-line ERB content, which would break a heredoc", () => {
      const template = dedent`
        <p>
          <%= wrap(<<~TEXT)
            hello
          TEXT
          %>
        </p>
      `

      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
      expect(result).toContain("TEXT\n  ")
    })

    test("does not treat a hash inside a string as a Ruby comment", () => {
      const template = dedent`
        <% anchor = "#" + slug %>
        <%= link_to(
          "x", anchor
        ) %>
      `

      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
      expect(result).toBe(`<%anchor = "#" + slug%><%= link_to(\n  "x", anchor\n) %>`)
    })
  })

  describe("Ruby that looks like a comment", () => {
    test("does not treat interpolation inside a string as a Ruby comment", () => {
      const template = `<strong><%= "#{count} #{label}" %>, <%= other %>:</strong>`

      expect(minifier.minifyString(template)).toBe(`<strong><%="#{count} #{label}"%>, <%=other%>:</strong>`)
    })

    test("does not treat interpolation inside a percent literal as a Ruby comment", () => {
      const template = `<p><%= %{<span>#{ points }</span>}.html_safe %>\n<br /></p>`

      expect(minifier.minifyString(template)).toBe(`<p><%= %{<span>#{ points }</span>}.html_safe %> <br /></p>`)
    })

    test("does not fuse a trailing dash into an ERB trim marker", () => {
      const template = `<p><% title %-Search results- %></p>`
      const result = minifier.minifyString(template)

      expect(Herb.parse(result).failed).toBe(false)
      expect(result).toBe(`<p><% title %-Search results- %></p>`)
    })

    test("keeps a doctype whole after a tag that ends in a Ruby comment", () => {
      const template = `<% # OVERRIDE: a note %>\n<!DOCTYPE html>\n<html><body>x</body></html>`

      expect(minifier.minifyString(template)).toBe(`<% # OVERRIDE: a note %>\n<!DOCTYPE html><html><body>x</body></html>`)
    })
  })

  describe("declarations", () => {
    test("keeps the whitespace inside an XML declaration", () => {
      const template = `<?xml version="1.0" encoding="UTF-8"?>\n<root>x</root>`

      expect(minifier.minifyString(template)).toBe(`<?xml version="1.0" encoding="UTF-8"?><root>x</root>`)
    })

    test("keeps the whitespace inside a doctype", () => {
      const template = `<!DOCTYPE html>\n<html><body>x</body></html>`

      expect(minifier.minifyString(template)).toBe(`<!DOCTYPE html><html><body>x</body></html>`)
    })
  })

  describe("error handling", () => {
    test("returns original template on parse failure", () => {
      const template = `<div class="unclosed`
      const result = minifier.minifyString(template)

      expect(result).toBe(template)
    })
  })

  describe("instance usage", () => {
    test("minifies using instance method", () => {
      const template = dedent`
        <div>
          <h1>Hello World</h1>
        </div>
      `
      const result = minifier.minifyString(template)

      expect(result).toBe(`<div><h1>Hello World</h1></div>`)
    })
  })
})
