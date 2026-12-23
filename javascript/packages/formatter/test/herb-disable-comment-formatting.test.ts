import { beforeAll, describe, expect, test } from "vitest"

import { Formatter } from "../src"
import { Herb } from "@herb-tools/node-wasm"
import { createExpectFormattedToMatch } from "./helpers"
import dedent from "dedent"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

describe("herb:disable comment formatting", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80,
    })
    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  test("keeps a suppression on its ERB block opening tag", () => {
    expectFormattedToMatch(dedent`
      <% content_for :scripts do %> <%# herb:disable erb-prefer-direct-output %>
        <%= "script" %>
      <% end %>
    `, { passes: 3 })
  })

  test("keeps suppressions on repeated ERB opening tags in source order", () => {
    const source = dedent`
      <% if condition %>
        <%= "first" %>
      <% end %>

      <% if condition %> <%# herb:disable erb-prefer-explicit-conditionals %> <%# herb:disable all %>
        <%= "second" %>
      <% end %>
    `

    expectFormattedToMatch(source, { passes: 3 })
  })

  test("keeps a suppression on a normalized ERB opening tag", () => {
    const source = `<%  if condition  %> <%# herb:disable all %>\n  <%= "value" %>\n<% end %>`

    expect(formatter.format(source)).toBe(`<% if condition %> <%# herb:disable all %>\n  <%= "value" %>\n<% end %>`)
  })

  test("should keep herb:disable comment inline after opening tag", () => {
    const source = dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia quasi sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis quia ut dolores reiciendis. Numquam voluptate esse voluptas.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia quasi
        sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis quia ut
        dolores reiciendis. Numquam voluptate esse voluptas.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `)
  })

  test("should keep herb:disable comment inline after opening tag nested in other element", () => {
    const source = dedent`
      <div>
        <DIV> <%# herb:disable html-tag-name-lowercase %>
          Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia quasi sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis quia ut dolores reiciendis. Numquam voluptate esse voluptas.
        </DIV> <%# herb:disable html-tag-name-lowercase %>
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <DIV> <%# herb:disable html-tag-name-lowercase %>
          Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia
          quasi sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis
          quia ut dolores reiciendis. Numquam voluptate esse voluptas.
        </DIV> <%# herb:disable html-tag-name-lowercase %>
      </div>
    `)
  })

  test("should keep herb:disable comment inline after closing tag", () => {
    expectFormattedToMatch(dedent`
      <DIV>
        Some content here that needs formatting.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `)
  })

  test("element with short content inlines when herb:disable is removed", () => {
    const source = dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase, some-super-long-rule-names-that-should-make-this-wrap-but-it-doesnt-because-its-a-herb-disable-comment %>
        Short text here that should not wrap.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<DIV>Short text here that should not wrap.</DIV> <%# herb:disable html-tag-name-lowercase, some-super-long-rule-names-that-should-make-this-wrap-but-it-doesnt-because-its-a-herb-disable-comment %>`
    )
  })

  test("should treat herb:disable as 'invisible' for text flow wrapping", () => {
    const source = dedent`
      <p> <%# herb:disable some-rule %>
        Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.
      </p>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p> <%# herb:disable some-rule %>
        Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor
        incididunt ut labore et dolore magna aliqua.
      </p>
    `)
  })

  test("should handle herb:disable all comment", () => {
    const source = dedent`
      <SPAN> <%# herb:disable all %>
        Some content that needs wrapping because it is quite long and exceeds the line length limit.
      </SPAN>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <SPAN> <%# herb:disable all %>
        Some content that needs wrapping because it is quite long and exceeds the line
        length limit.
      </SPAN>
    `)
  })

  test("element with short content and multiple rules inlines", () => {
    const source = dedent`
      <DIV> <%# herb:disable rule-one, rule-two, rule-three %>
        Text content here.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<DIV>Text content here.</DIV> <%# herb:disable rule-one, rule-two, rule-three %>`
    )
  })

  test("should always add a space before herb:disable comment", () => {
    const source = dedent`
      <DIV><%# herb:disable html-tag-name-lowercase %>
        Content here.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Content here.
      </DIV>
    `)
  })

  test("should not treat regular ERB comments as herb:disable", () => {
    const source = dedent`
      <div> <%# just a regular comment %>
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

  test("should handle herb:disable in inline elements", () => {
    const source = dedent`
      <p>
        Some text with <span> <%# herb:disable some-rule %>inline content</span> here.
      </p>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p>
        Some text with <span>inline content</span> here. <%# herb:disable some-rule %>
      </p>
    `)
  })

  test("should handle multiple herb:disable comments (opening and middle)", () => {
    const source = dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Some content here.
        <%# herb:disable another-rule %>
        More content.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<DIV>Some content here. More content.</DIV> <%# herb:disable html-tag-name-lowercase %> <%# herb:disable another-rule %>`
    )
  })

  test("should handle empty elements with herb:disable", () => {
    const source = dedent`
      <div> <%# herb:disable some-rule %>
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<div></div> <%# herb:disable some-rule %>`
    )
  })

  test("should handle herb:disable with ERB output tags", () => {
    const source = dedent`
      <div> <%# herb:disable some-rule %>
        <%= content %>
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<div><%= content %></div> <%# herb:disable some-rule %>`
    )
  })

  test("should handle deeply nested herb:disable (3 levels)", () => {
    const source = dedent`
      <div>
        <section>
          <DIV> <%# herb:disable html-tag-name-lowercase %>
            Content here.
          </DIV>
        </section>
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <section>
          <DIV>Content here.</DIV> <%# herb:disable html-tag-name-lowercase %>
        </section>
      </div>
    `)
  })

  test("element with short content and long rule list inlines", () => {
    const source = dedent`
      <DIV> <%# herb:disable rule-one, rule-two, rule-three, rule-four, rule-five, rule-six, rule-seven %>
        Content.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<DIV>Content.</DIV> <%# herb:disable rule-one, rule-two, rule-three, rule-four, rule-five, rule-six, rule-seven %>`
    )
  })

  test("should handle herb:disable between sibling elements", () => {
    const source = dedent`
      <div>
        <p>First paragraph</p>
        <%# herb:disable some-rule %>
        <p>Second paragraph</p>
      </div>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <div>
        <p>First paragraph</p> <%# herb:disable some-rule %>
        <p>Second paragraph</p>
      </div>
    `)
  })

  test("should handle consecutive herb:disable comments", () => {
    const source = dedent`
      <DIV> <%# herb:disable rule-one %>
      <%# herb:disable rule-two %>
        Content here.
      </DIV>
    `

    const result = formatter.format(source)

    expect(result).toBe(
      `<DIV>Content here.</DIV> <%# herb:disable rule-one %> <%# herb:disable rule-two %>`
    )
  })

  test("reproduces the exact issue from #738", () => {
    const source = dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia quasi sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis quia ut dolores reiciendis. Numquam voluptate esse voluptas.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `

    const result = formatter.format(source)

    const expectedOutput = dedent`
      <DIV> <%# herb:disable html-tag-name-lowercase %>
        Dolores id occaecati ipsam. Eius blanditiis odio quas. Corrupti officia quasi
        sunt neque soluta veritatis. Sint esse nihil alias quia qui. Aut omnis quia ut
        dolores reiciendis. Numquam voluptate esse voluptas.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `

    expect(result).toBe(expectedOutput)
  })

  test("handles erb if nodes", () => {
    expectFormattedToMatch(dedent`
      <%if valid?%> <%# herb:disable erb-require-whitespace-inside-tags %>
        <%=content%> <%# herb:disable erb-require-whitespace-inside-tags %>
      <%else%> <%# herb:disable erb-require-whitespace-inside-tags %>
        <%=other_content%> <%# herb:disable erb-require-whitespace-inside-tags %>
      <%end5> <%# herb:disable erb-require-whitespace-inside-tags %>
    `)
  })

  test("keeps herb:disable comment on same line as tag name in multiline opening tag", () => {
    expectFormattedToMatch(dedent`
      <a <%# herb:disable html-anchor-require-href %>
        class="btn btn-secondary no-donate-btn"
        aria-label="Close"
        data-dismiss="modal"
      >
        Close
      </a>
    `)
  })

  test("keeps herb:disable comment on the same line as the attribute it follows", () => {
    const source = dedent`
      <li>
        <div
          data-testid="blog-post"
          class="theme-<%= theme %> some-long-classes" <%# herb:disable erb-no-interpolated-class-names %>
        >
          content
        </div>
      </li>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <li>
        <div data-testid="blog-post" class="theme-<%= theme %> some-long-classes"> <%# herb:disable erb-no-interpolated-class-names %>
          content
        </div>
      </li>
    `)
  })

  test("keeps herb:disable comment stay the same line ", () => {
     expectFormattedToMatch(dedent`
      <li>
        <div
          data-testid="blog-post"
          class="theme-<%= theme %> some-long-classes that make sure this stay multiline" <%# herb:disable erb-no-interpolated-class-names %>
        >
          content
        </div>
      </li>
    `)
  })

  test("keeps herb:disable on tag name line when it appears before any attributes", () => {
    const source = dedent`
      <a <%# herb:disable html-anchor-require-href %>
        class="btn btn-secondary"
        aria-label="Close"
      >
        Close
      </a>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <a class="btn btn-secondary" aria-label="Close"> <%# herb:disable html-anchor-require-href %>
        Close
      </a>
    `)
  })

  test("keeps herb:disable comment on the attribute line in a loop", () => {
    expectFormattedToMatch(dedent`
      <ol>
        <% posts.each do |post| %>
          <li <%# herb:disable another-long-disable-comment-name %>
            data-testid="blog-post some-long-value some-long-value" <%# herb:disable another-long-disable-comment-name %>
            class="theme-<%= post.org %>-light some-long-class-name" <%# herb:disable erb-no-interpolated-class-names %>
          > <%# herb:disable another-long-disable-comment-name %>
            content
          </li>
        <% end %>
      </ol>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside if block", () => {
    expectFormattedToMatch(dedent`
      <% if content_for(:pre_main) %>
        <%= raw content_for(:pre_main) %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside else block", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <%= safe_content %>
      <% else %>
        <%= raw fallback %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside unless block", () => {
    expectFormattedToMatch(dedent`
      <% unless invalid? %>
        <%= raw content %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside while block", () => {
    expectFormattedToMatch(dedent`
      <% while items.any? %>
        <%= raw items.pop %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside until block", () => {
    expectFormattedToMatch(dedent`
      <% until done? %>
        <%= raw next_item %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside for block", () => {
    expectFormattedToMatch(dedent`
      <% for item in items %>
        <%= raw item %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside case/when block", () => {
    expectFormattedToMatch(dedent`
      <% case status %>
      <% when "active" %>
        <%= raw active_content %> <%# herb:disable erb-no-unsafe-raw %>
      <% when "inactive" %>
        <%= raw inactive_content %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside begin/rescue block", () => {
    expectFormattedToMatch(dedent`
      <% begin %>
        <%= raw try_content %> <%# herb:disable erb-no-unsafe-raw %>
      <% rescue StandardError %>
        <%= raw rescue_content %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output inside ensure block", () => {
    expectFormattedToMatch(dedent`
      <% begin %>
        <%= content %>
      <% ensure %>
        <%= raw cleanup %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps multiple herb:disable comments on their respective lines inside if block", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <%= raw first %> <%# herb:disable erb-no-unsafe-raw %>
        <%= raw second %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable on respective lines across if/else branches", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <%= raw content_a %> <%# herb:disable erb-no-unsafe-raw %>
      <% else %>
        <%= raw content_b %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("keeps herb:disable inside nested if blocks", () => {
    expectFormattedToMatch(dedent`
      <% if outer %>
        <% if inner %>
          <%= raw content %> <%# herb:disable erb-no-unsafe-raw %>
        <% end %>
      <% end %>
    `)
  })

  test("keeps herb:disable inside if block nested in each loop", () => {
    expectFormattedToMatch(dedent`
      <% items.each do |item| %>
        <% if item.special? %>
          <%= raw item.content %> <%# herb:disable erb-no-unsafe-raw %>
        <% end %>
      <% end %>
    `)
  })

  test("keeps herb:disable after ERB output followed by HTML in if block", () => {
    expectFormattedToMatch(dedent`
      <% if show? %>
        <%= raw header %> <%# herb:disable erb-no-unsafe-raw %>
        <div>content</div>
      <% end %>
    `)
  })

  test("keeps herb:disable after ERB output preceded by HTML in if block", () => {
    expectFormattedToMatch(dedent`
      <% if show? %>
        <div>content</div>
        <%= raw footer %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `)
  })

  test("standalone herb:disable in ERB block attaches to last line", () => {
    const source = dedent`
      <% if condition %>
        <div>content</div>
        <%# herb:disable some-rule %>
        <%= output %>
      <% end %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <% if condition %>
        <div>content</div>
        <%= output %>
      <% end %> <%# herb:disable some-rule %>
    `)
  })

  test("keeps herb:disable after HTML element inside ERB if block", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <div>content</div> <%# herb:disable some-rule %>
        <%= output %>
      <% end %>
    `)
  })

  test("keeps herb:disable on same line as ERB output at document root", () => {
    expectFormattedToMatch(dedent`
      <%= raw content %> <%# herb:disable erb-no-unsafe-raw %>
    `)
  })

  test("standalone herb:disable in empty if block attaches to last line", () => {
    const source = dedent`
      <% if condition %>
        <%# herb:disable some-rule %>
      <% end %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <% if condition %>
      <% end %> <%# herb:disable some-rule %>
    `)
  })

  test("herb:disable on same line as ERB action stays on that line", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <% perform_action %> <%# herb:disable some-rule %>
        <%= output %>
      <% end %>
    `)
  })

  test("standalone herb:disable between ERB statements attaches to last line", () => {
    const source = dedent`
      <% if condition %>
        <% perform_action %>
        <%# herb:disable some-rule %>
        <%= output %>
      <% end %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <% if condition %>
        <% perform_action %>
        <%= output %>
      <% end %> <%# herb:disable some-rule %>
    `)
  })

  test("keeps herb:disable after ERB action in if block (duplicate check)", () => {
    expectFormattedToMatch(dedent`
      <% if condition %>
        <% perform_action %> <%# herb:disable some-rule %>
        <%= output %>
      <% end %>
    `)
  })

  test("keeps herb:disable on pre element opening tag", () => {
    expectFormattedToMatch(dedent`
      <pre> <%# herb:disable some-rule %>
        preserved   content
      </pre>
    `)
  })

  test("keeps herb:disable on script element opening tag", () => {
    expectFormattedToMatch(dedent`
      <script> <%# herb:disable some-rule %>
        console.log("hello");
      </script>
    `)
  })

  test("keeps herb:disable on style element opening tag", () => {
    expectFormattedToMatch(dedent`
      <style> <%# herb:disable some-rule %>
        .foo { color: red; }
      </style>
    `)
  })

  test("keeps herb:disable on textarea element opening tag", () => {
    expectFormattedToMatch(dedent`
      <textarea> <%# herb:disable some-rule %>
        preserved content here
      </textarea>
    `)
  })

  test("keeps herb:disable on void img element", () => {
    expectFormattedToMatch(dedent`
      <img src="photo.jpg"> <%# herb:disable html-img-require-alt %>
    `)
  })

  test("keeps herb:disable on br element inside block element", () => {
    expectFormattedToMatch(dedent`
      <div>
        <br> <%# herb:disable some-rule %>
        <p>content</p>
      </div>
    `)
  })

  test("keeps herb:disable on hr element inside block element", () => {
    expectFormattedToMatch(dedent`
      <div>
        <hr> <%# herb:disable some-rule %>
        <p>content</p>
      </div>
    `)
  })

  test("keeps herb:disable in deeply nested ERB blocks", () => {
    expectFormattedToMatch(dedent`
      <% items.each do |item| %>
        <% if item.visible? %>
          <% item.tags.each do |tag| %>
            <%= raw tag.name %> <%# herb:disable erb-no-unsafe-raw %>
          <% end %>
        <% end %>
      <% end %>
    `)
  })

  test("is idempotent for herb:disable on multiline open tag", () => {
    expectFormattedToMatch(dedent`
      <div
        data-controller="tooltip"
        data-tooltip-content="hello world"
        class="some-long-class-name another-class"
      > <%# herb:disable some-rule %>
        content
      </div>
    `, { passes: 2 })
  })

  test("is idempotent for herb:disable on closing tag", () => {
    expectFormattedToMatch(dedent`
      <DIV>
        Some content here that needs formatting.
      </DIV> <%# herb:disable html-tag-name-lowercase %>
    `, { passes: 2 })
  })

  test("is idempotent for herb:disable on inline element", () => {
    expectFormattedToMatch(dedent`
      <p>
        Some text with <span>inline content</span> here. <%# herb:disable some-rule %>
      </p>
    `, { passes: 2 })
  })

  test("is idempotent for herb:disable on ERB output in if block", () => {
    expectFormattedToMatch(dedent`
      <% if content_for(:pre_main) %>
        <%= raw content_for(:pre_main) %> <%# herb:disable erb-no-unsafe-raw %>
      <% end %>
    `, { passes: 2 })
  })

  test("is idempotent for herb:disable on pre element", () => {
    expectFormattedToMatch(dedent`
      <pre> <%# herb:disable some-rule %>
        preserved   content
      </pre>
    `, { passes: 2 })
  })

  test("keeps herb:disable on single-line opening tag when a descendant opening tag wraps (#1680)", () => {
    expectFormattedToMatch(dedent`
      <mjml> <%# herb:disable html-no-unknown-tag %>
        <p
          style="<%= some_very_long_helper_method_name %>"
          class="<%= another_long_helper_method_name %>"
          data-x="<%= yet_another_helper %>"
        >
          <span></span>
        </p>
      </mjml>
    `)
  })

  test("keeps herb:disable on a deeply nested single-line ancestor when a descendant opening tag wraps (#1680)", () => {
    expectFormattedToMatch(dedent`
      <div> <%# herb:disable some-rule %>
        <section>
          <p
            style="<%= some_very_long_helper_method_name %>"
            class="<%= another_long_helper_method_name %>"
          >
            <span></span>
          </p>
        </section>
      </div>
    `)
  })

  test("keeps herb:disable after the element's own wrapped opening tag, not a descendant's (#1680)", () => {
    expectFormattedToMatch(dedent`
      <section
        data-really-long-attribute-name="some-long-value-here-yes"
        another-long-attribute-name="another-long-value-here-yes"
      > <%# herb:disable some-rule %>
        <p
          style="<%= some_very_long_helper_method_name %>"
          class="<%= another_long_helper_method_name %>"
        >
          <span></span>
        </p>
      </section>
    `)
  })

  test("keeps herb:disable on its own line when ERB tags have identical content", () => {
    expectFormattedToMatch(dedent`
      <% foo %> <%# herb:disable erb-no-unused-expressions %>
      <% foo %> <%# herb:disable erb-no-unused-expressions %>
    `)
  })

  test("keeps herb:disable on its own line when identical ERB tags are separated by other content", () => {
    expectFormattedToMatch(dedent`
      <% foo %> <%# herb:disable erb-no-unused-expressions %>

      <p>between</p>
      <% foo %> <%# herb:disable erb-no-unused-expressions %>
    `)
  })

  test("keeps herb:disable on its own opening tag when an earlier sibling has the same tag name", () => {
    expectFormattedToMatch(dedent`
      <div>
        first
      </div>

      <div> <%# herb:disable some-rule %>
        <p>second</p>
      </div>
    `)
  })

  test("keeps herb:disable on each opening tag when sibling elements share a tag name", () => {
    expectFormattedToMatch(dedent`
      <div> <%# herb:disable some-rule %>
        <p>first</p>
      </div>

      <div> <%# herb:disable some-rule %>
        <p>second</p>
      </div>
    `)
  })

  test("keeps herb:disable on its own ERB output tag when an earlier tag has identical content", () => {
    expectFormattedToMatch(dedent`
      <%= foo %>
      <%= foo %> <%# herb:disable some-rule %>
    `)
  })

  test("keeps herb:disable on its own closing tag when an earlier sibling has the same tag name", () => {
    expectFormattedToMatch(dedent`
      <div>
        <p>first</p>
      </div>

      <div>
        <p>second</p>
      </div> <%# herb:disable some-rule %>
    `)
  })

  test("keeps herb:disable on its own attribute when an earlier element has the same attribute", () => {
    expectFormattedToMatch(dedent`
      <div
        data-first-really-long-attribute-name="some-long-value-here"
        data-second-really-long-attribute="another-long-value-here"
      >
        <p>first</p>
      </div>

      <div
        data-first-really-long-attribute-name="some-long-value-here"
        data-second-really-long-attribute="another-long-value-here" <%# herb:disable some-rule %>
      >
        <p>second</p>
      </div>
    `)
  })

  test("keeps herb:disable on its own text when earlier text starts with the same word", () => {
    expectFormattedToMatch(dedent`
      <div>
        <p>first</p>
        hello world
      </div>

      <div>
        <p>second</p>
        hello again <%# herb:disable some-rule %>
      </div>
    `)
  })

  test("keeps herb:disable on its own ERB tag when the formatter normalizes an earlier identical tag", () => {
    const source = dedent`
      <%=foo%>
      <%= foo %> <%# herb:disable some-rule %>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <%= foo %>
      <%= foo %> <%# herb:disable some-rule %>
    `)
  })

  test("keeps herb:disable at the end of the text it follows when the text rewraps", () => {
    const source = dedent`
      <p>
        hello lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor
        hello incididunt ut labore et dolore magna aliqua <%# herb:disable some-rule %>
      </p>
    `

    const result = formatter.format(source)

    expect(result).toBe(dedent`
      <p>
        hello lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod
        tempor hello incididunt ut labore et dolore magna aliqua <%# herb:disable some-rule %>
      </p>
    `)
  })

  test("keeps the source order of multiple herb:disable comments on the same anchor", () => {
    expectFormattedToMatch(dedent`
      <%= foo %>
      <%= foo %> <%# herb:disable rule-a %> <%# herb:disable rule-b %>
    `)
  })

  test("keeps herb:disable on the html_safe line after a sibling element", () => {
    const source = dedent`
      <div>
        <span></span>
      </div>
      <span><%= message.html_safe %></span> <%# herb:disable erb-no-unsafe-raw %>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <div>
        <span></span>
      </div>

      <span><%= message.html_safe %></span> <%# herb:disable erb-no-unsafe-raw %>
    `)
  })

  test("keeps herb:disable on a wrapped element when another element has the same source", () => {
    const narrow = new Formatter(Herb, { indentWidth: 2, maxLineLength: 40 })

    const source = dedent`
      <div>
        <section>12345678901234567890</section> <%# herb:disable some-rule %>
      </div>
      <section>12345678901234567890</section>
    `

    expect(narrow.format(source)).toEqual(dedent`
      <div>
        <section>
          12345678901234567890
        </section> <%# herb:disable some-rule %>
      </div>

      <section>12345678901234567890</section>
    `)
  })

  test("keeps herb:disable on the line of an inline element when the comment sits inside its opening tag", () => {
    const source = dedent`
      <p>
        Hello <a <%# herb:disable some-rule %> href="/">link</a> there.
      </p>
      <div>after</div>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <p>
        Hello <a href="/">link</a> there. <%# herb:disable some-rule %>
      </p>

      <div>after</div>
    `)
  })

  test("keeps herb:disable on the line of the second of two adjacent ERB tags when the text wraps", () => {
    const narrow = new Formatter(Herb, { indentWidth: 2, maxLineLength: 30 })

    const source = dedent`
      <p>
        alpha beta gamma delta epsilon <%= x %><%= y %> <%# herb:disable rule-y %>
      </p>
    `

    expect(narrow.format(source)).toEqual(dedent`
      <p>
        alpha beta gamma delta
        epsilon <%= x %><%= y %> <%# herb:disable rule-y %>
      </p>
    `)
  })

  test("keeps herb:disable after adjacent inline elements", () => {
    expectFormattedToMatch(dedent`
      <p>
        <em>a</em><strong>b</strong> <%# herb:disable some-rule %>
        tail
      </p>
    `)
  })

  test("keeps herb:disable inside the parent when it follows a loop written on one line", () => {
    const source = dedent`
      <head>
        <% items.each do |item| %><%= tag.script(item.html_safe) %><% end %><%# herb:disable erb-no-unsafe-raw %>
      </head>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <head>
        <% items.each do |item| %>
          <%= tag.script(item.html_safe) %>
        <% end %> <%# herb:disable erb-no-unsafe-raw %>
      </head>
    `)
  })

  test("keeps herb:disable on its own line inside a multi-line element glued to a sibling", () => {
    expectFormattedToMatch(dedent`
      <div>
        <span>x</span><span class="aaaaaaaaaaaaaaaaaaaaa">
          <%= aaaaaaaaaaaaaaaaaaaaaaa %> <%# herb:disable r %>
          <%= bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb %>
        </span>
      </div>
    `)
  })

  test("keeps herb:disable on the line of the text it follows when the text is glued to an ERB tag", () => {
    const narrow = new Formatter(Herb, { indentWidth: 2, maxLineLength: 30 })

    const source = dedent`
      <p>
        alpha beta gamma delta epsilon<%# herb:disable rule-x %><%= x %>
      </p>
    `

    expect(narrow.format(source)).toEqual(dedent`
      <p>
        alpha beta gamma delta
        epsilon<%= x %> <%# herb:disable rule-x %>
      </p>
    `)
  })

  test("keeps herb:disable on its line when a blank line is added inside a glued multi-line element", () => {
    const source = dedent`
      <div>
        <span>x</span><span>
          <span>
            <%= a %>
          </span>
          <span>
            <%= b %> <%# herb:disable r %>
          </span>
        </span>
      </div>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <div>
        <span>x</span><span>
          <span>
            <%= a %>
          </span>

          <span>
            <%= b %> <%# herb:disable r %>
          </span>
        </span>
      </div>
    `)
  })

  test("keeps herb:disable on the line of an inline element when it follows text nested inside it", () => {
    const source = dedent`
      <p>
        Hello <a><em>foo <%# herb:disable r %></em></a> there.
      </p>
      <div>after</div>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <p>
        Hello <a><em>foo </em></a> there. <%# herb:disable r %>
      </p>

      <div>after</div>
    `)
  })

  test("keeps herb:disable on a multi-line element's opening line when it follows an attribute", () => {
    const source = dedent`
      <div class="a" <%# herb:disable some-rule %>>
        <p>first</p>
        <p>second</p>
      </div>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <div class="a"> <%# herb:disable some-rule %>
        <p>first</p>
        <p>second</p>
      </div>
    `)
  })

  test("keeps herb:disable on the line of an inline element when the text before it wraps", () => {
    const narrow = new Formatter(Herb, { indentWidth: 2, maxLineLength: 40 })

    const source = dedent`
      <p>
        One two three four five six seven eight nine ten eleven twelve.
        <span><%= value %> <%# herb:disable r %></span>
      </p>
    `

    expect(narrow.format(source)).toEqual(dedent`
      <p>
        One two three four five six seven
        eight nine ten eleven twelve.
        <span><%= value %></span> <%# herb:disable r %>
      </p>
    `)
  })

  test("keeps herb:disable on its line when an inline element falls back to block layout", () => {
    const source = dedent`
      <div>
        before <span><%= value %> <%# herb:disable r %>
          <% if flag %>
            x
          <% end %>
        </span> after
      </div>
    `

    expect(formatter.format(source)).toEqual(dedent`
      <div>
        before
        <span>
          <%= value %> <%# herb:disable r %>

          <% if flag %>
            x
          <% end %>
        </span>
        after
      </div>
    `)
  })

  test("keeps the authored space between text runs around a lifted herb:disable comment", () => {
    const source = dedent`
      <div> <%# herb:disable a %>
        One sentence.
        <%# herb:disable b %>
        Two sentence.
      </div>
    `

    expect(formatter.format(source)).toEqual(
      `<div>One sentence. Two sentence.</div> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("keeps the authored space when only the text before a lifted herb:disable comment has one", () => {
    const source = `<div>One sentence. <%# herb:disable a %>Two sentence.</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One sentence. Two sentence.</div> <%# herb:disable a %>`
    )
  })

  test("keeps text runs glued when no space surrounds a lifted herb:disable comment", () => {
    const source = `<div>One sentence.<%# herb:disable a %>Two sentence.</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One sentence.Two sentence.</div> <%# herb:disable a %>`
    )
  })

  test("lifts herb:disable comments out of a body in source order", () => {
    const source = dedent`
      <div> <%# herb:disable a %>
        One.
        <%# herb:disable b %>
        Two.
        <%# herb:disable c %>
        Three.
      </div>
    `

    expect(formatter.format(source)).toEqual(
      `<div>One. Two. Three.</div> <%# herb:disable a %> <%# herb:disable b %> <%# herb:disable c %>`
    )
  })

  test("is idempotent for herb:disable comments lifted out of a text body", () => {
    expectFormattedToMatch(
      `<div>One sentence. Two sentence.</div> <%# herb:disable a %> <%# herb:disable b %>`,
      { passes: 3 }
    )
  })

  test("keeps a lifted herb:disable comment from doubling the space in an inline element", () => {
    const source = dedent`
      <span> <%# herb:disable a %>
        One sentence.
        <%# herb:disable b %>
        Two sentence.
      </span>
    `

    expect(formatter.format(source)).toEqual(
      `<span> One sentence. Two sentence. </span> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("keeps a lifted herb:disable comment from doubling the space before an inline element", () => {
    const source = dedent`
      <div> <%# herb:disable a %>
        One sentence.
        <%# herb:disable b %>
        <span>Two</span>
      </div>
    `

    expect(formatter.format(source)).toEqual(
      `<div>One sentence. <span>Two</span></div> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("keeps a non-breaking space next to a lifted herb:disable comment", () => {
    const source = `<div>One.\u00A0<%# herb:disable a %>Two.</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One.\u00A0Two.</div> <%# herb:disable a %>`
    )
  })

  test("is idempotent for a herb:disable comment lifted out of an inline element", () => {
    expectFormattedToMatch(
      `<span> One sentence. Two sentence. </span> <%# herb:disable a %> <%# herb:disable b %>`,
      { passes: 3 }
    )
  })

  test("keeps the authored space across consecutive lifted herb:disable comments", () => {
    const source = `<div>One <%# herb:disable a %> <%# herb:disable b %>Two</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One Two</div> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("keeps text runs glued across consecutive lifted herb:disable comments with no authored space", () => {
    const source = `<div>One<%# herb:disable a %><%# herb:disable b %>Two</div>`

    expect(formatter.format(source)).toEqual(
      `<div>OneTwo</div> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("keeps a single space across three lifted herb:disable comments", () => {
    const source = `<div>One <%# herb:disable a %> <%# herb:disable b %> <%# herb:disable c %>Two</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One Two</div> <%# herb:disable a %> <%# herb:disable b %> <%# herb:disable c %>`
    )
  })

  test("keeps a single space when only whitespace separates three lifted herb:disable comments", () => {
    const source = `<div>One<%# herb:disable a %> <%# herb:disable b %> <%# herb:disable c %>Two</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One Two</div> <%# herb:disable a %> <%# herb:disable b %> <%# herb:disable c %>`
    )
  })

  test("keeps a non-breaking space between two lifted herb:disable comments", () => {
    const source = `<div>One <%# herb:disable a %>\u00A0<%# herb:disable b %>Two</div>`

    expect(formatter.format(source)).toEqual(
      `<div>One \u00A0Two</div> <%# herb:disable a %> <%# herb:disable b %>`
    )
  })

  test("is idempotent for a non-breaking space between two lifted herb:disable comments", () => {
    expectFormattedToMatch(
      `<div>One \u00A0Two</div> <%# herb:disable a %> <%# herb:disable b %>`,
      { passes: 3 }
    )
  })

  test.each([
    ["several spaces", "   "],
    ["a newline", "\n"],
    ["a tab", "\t"],
  ])("keeps a single space when %s separates two lifted herb:disable comments", (_name, whitespace) => {
    const source = `<div>One<%# herb:disable a %>${whitespace}<%# herb:disable b %>Two</div>`

    expect(formatter.format(source)).toEqual(`<div>One Two</div> <%# herb:disable a %> <%# herb:disable b %>`)
  })

  test.each([
    ["after text", `<div>\n  a\u00A0<%# herb:disable a %>\n</div>`, `<div>\n  a\u00A0 <%# herb:disable a %>\n</div>`],
    ["on its own line", `<div>\n  \u00A0<%# herb:disable a %>\n  <p>y</p>\n</div>`, `<div>\n  \u00A0 <%# herb:disable a %>\n  <p>y</p>\n</div>`],
    ["after an inline element", `<div>\n  <b>x</b>\u00A0<%# herb:disable a %>\n</div>`, `<div>\n  <b>x</b>\u00A0 <%# herb:disable a %>\n</div>`],
    ["after an ERB output tag", `<div>\n  <%= a %>\u00A0<%# herb:disable a %>\n</div>`, `<div>\n  <%= a %>\u00A0 <%# herb:disable a %>\n</div>`],
  ])("keeps a non-breaking space before a lifted herb:disable comment %s", (_name, source, expected) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 3 })
  })

  test.each([
    ["after a block element", `<div>\n  <DIV>x</DIV>\u00A0<%# herb:disable a %>\n  <p>y</p>\n</div>`, `<div>\n  <DIV>x</DIV> <%# herb:disable a %>\n  \u00A0\n  <p>y</p>\n</div>`],
    ["after a block element and another comment", `<div>\n  <DIV>x</DIV><%# herb:disable a %>\u00A0<%# herb:disable all %>\n</div>`, `<div>\n  <DIV>x</DIV> <%# herb:disable a %> <%# herb:disable all %>\n  \u00A0\n</div>`],
    ["after an opening tag", `<DIV class="a">\u00A0<%# herb:disable a %>\n  <p>y</p>\n</DIV>`, `<DIV class="a"> <%# herb:disable a %>\n  \u00A0\n  <p>y</p>\n</DIV>`],
    ["after an opening tag and another comment", `<DIV class="a"><%# herb:disable a %>\u00A0<%# herb:disable all %>\n  <p>y</p>\n</DIV>`, `<DIV class="a"> <%# herb:disable a %> <%# herb:disable all %>\n  \u00A0\n  <p>y</p>\n</DIV>`],
  ])("keeps a lifted herb:disable comment on the line it suppresses when a non-breaking space comes %s", (_name, source, expected) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 3 })
  })

  test("keeps suppressions held back from a preserved body in source order", () => {
    const source = `<p id="a"><%# herb:disable a %><%# herb:disable b %><span><%# herb:formatter ignore:content %>\nA\n   B\n</span></p>`

    expect(formatter.format(source)).toEqual(
      `<p id="a"> <%# herb:disable a %> <%# herb:disable b %><span><%# herb:formatter ignore:content %>\nA\n   B\n</span></p>`
    )
  })

  test("is idempotent for suppressions held back from a preserved body", () => {
    expectFormattedToMatch(
      `<p id="a"> <%# herb:disable a %> <%# herb:disable b %><span><%# herb:formatter ignore:content %>\nA\n   B\n</span></p>`,
      { passes: 3 }
    )
  })
})
