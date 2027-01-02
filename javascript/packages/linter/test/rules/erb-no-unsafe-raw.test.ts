import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoUnsafeRawRule } from "../../src/rules/erb-no-unsafe-raw.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoUnsafeRawRule)

const RAW_MESSAGE = "Avoid `raw()` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities."
const HTML_SAFE_MESSAGE = "Avoid `.html_safe` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities."

describe("ERBNoUnsafeRawRule", () => {
  describe("raw()", () => {
    test("raw() in attribute value is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <div class="<%= raw(user_input) %>"></div>
      `)
    })

    test("raw() in <listing> is not allowed, because its content is parsed as HTML", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(`<listing><%= raw(user_input) %></listing>`)
    })

    test("raw() in non-JS attribute is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <a href="<%= raw unsafe %>">Link</a>
      `)
    })

    test("raw() in text content is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 7])

      assertOffenses(dedent`
        <p><%= raw(user_input) %></p>
      `)
    })

    test("raw() offense points at the `raw` call, not the ERB node", () => {
      expectError(RAW_MESSAGE, [1, 23])

      assertOffenses(dedent`
        <%= ui_my_helper(:foo, raw("bar")) %>
      `)
    })

    test("raw() in helper call is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= ui_my_helper(:foo, help_text: raw("foo")) %>
      `)
    })

    // better-html: "using raw anywhere in html tags" - `<a "<%= raw("hello") %>">`
    // Our parser rejects this as invalid HTML (quotes without attribute name)
    test.fails("raw in html tag attribute position is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <a "<%= raw(hello) %>">
      `)
    })
  })

  describe(".html_safe", () => {
    test("html_safe in attribute value is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE, [1, 26])

      assertOffenses(dedent`
        <div class="<%= user_input.html_safe %>"></div>
      `)
    })

    test("html_safe in non-JS attribute is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE)

      assertOffenses(dedent`
        <a href="<%= unsafe.html_safe %>">Link</a>
      `)
    })

    test("html_safe with to_json in JS attribute is still not allowed", () => {
      expectError(HTML_SAFE_MESSAGE)

      assertOffenses(dedent`
        <a onclick="method(<%= unsafe.to_json.html_safe %>)"></a>
      `)
    })

    test("html_safe in text content is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE)

      assertOffenses(dedent`
        <p><%= user_input.html_safe %></p>
      `)
    })

    test("html_safe on an interpolated String is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE)

      assertOffenses(dedent`
        <p><%= "<strong>#{user_input}</strong>".html_safe %></p>
      `)
    })
  })

  describe(".html_safe on String literals", () => {
    test("html_safe on a String literal is allowed", () => {
      expectNoOffenses(dedent`
        <p><%= "<strong>Sale</strong>".html_safe %></p>
      `)
    })

    test("html_safe on a String literal in attribute position is allowed", () => {
      expectNoOffenses(`<div <%= 'style="display: none;"'.html_safe %>></div>`)
    })

    test("html_safe on a String literal in an attribute value is allowed", () => {
      expectNoOffenses(dedent`
        <div class="<%= 'btn btn-primary'.html_safe %>"></div>
      `)
    })

    test("html_safe on a String literal argument is allowed", () => {
      expectNoOffenses(dedent`
        <p><%= link_to "<strong>Sale</strong>".html_safe, sale_path %></p>
      `)
    })

    test("html_safe on a String literal with another call in between is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE)

      assertOffenses(dedent`
        <p><%= "<strong>Sale</strong>".dup.html_safe %></p>
      `)
    })
  })

  describe("ERB blocks", () => {
    test("raw() in an output block argument is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 36])

      assertOffenses(dedent`
        <%= render CardComponent.new(title: raw(params[:bio])) do %>
          <p>Text</p>
        <% end %>
      `)
    })

    test("html_safe in an output block argument is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE, [1, 48])

      assertOffenses(dedent`
        <%= render CardComponent.new(title: params[:bio].html_safe) do %>
          <p>Text</p>
        <% end %>
      `)
    })

    test("raw() in an output brace block argument is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 11])

      assertOffenses(dedent`
        <%= render(raw(title)) { %>
          <p>Text</p>
        <% } %>
      `)
    })

    test("raw() in the receiver and an inline block in the header is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 4])
      expectError(RAW_MESSAGE, [1, 39])

      assertOffenses(dedent`
        <%= raw(title).wrap(items.map { |item| raw(item) }) do %>
          <p>Text</p>
        <% end %>
      `)
    })

    test("raw() in a block parameter default is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 25])

      assertOffenses(dedent`
        <%= render do |heading = raw(title)| %>
          <p><%= heading %></p>
        <% end %>
      `)
    })

    test("raw() in an output tag in the block body is reported once", () => {
      expectError(RAW_MESSAGE, [2, 6])

      assertOffenses(dedent`
        <%= render do %>
          <%= raw title %>
        <% end %>
      `)
    })

    test("raw() in a silent tag in the block body is allowed", () => {
      expectNoOffenses(dedent`
        <%= render do %>
          <% heading = raw(title) %>
        <% end %>
      `)
    })

    test("raw() in a silent block tag is allowed", () => {
      expectNoOffenses(dedent`
        <% render(raw(title)) do %>
          <p>Text</p>
        <% end.html_safe %>
      `)
    })

    test("html_safe after the end of an output block is not allowed", () => {
      expectError(HTML_SAFE_MESSAGE, {
        line: 3,
        column: 6,
        endLine: 3,
        endColumn: 16,
      })

      assertOffenses(dedent`
        <%= render do %>
          <p>Text</p>
        <% end.html_safe %>
      `)
    })

    test("raw() after `do` in the opening tag of an output block is not allowed", () => {
      expectError(RAW_MESSAGE, [1, 15])

      assertOffenses(dedent`
        <%= render do; raw(title) %>
          <p>Text</p>
        <% end %>
      `)
    })

    test("raw() in a lambda body that spans tags is reported once", () => {
      expectError(RAW_MESSAGE, [2, 13])

      assertOffenses(dedent`
        <%= -> do %>
          <%= render(raw(title)) do %>
            <% heading = raw(title) %>
          <% end %>
        <% end.call %>
      `)
    })

    test("html_safe on a String literal in an output block argument is allowed", () => {
      expectNoOffenses(dedent`
        <%= render CardComponent.new(title: "Title".html_safe) do %>
          <p>Text</p>
        <% end %>
      `)
    })

    test("nested output blocks are each reported once", () => {
      expectError(RAW_MESSAGE, [1, 11])
      expectError(HTML_SAFE_MESSAGE, [2, 18])

      assertOffenses(dedent`
        <%= render(raw(title)) do %>
          <%= render(label.html_safe) do %>
            <p>Text</p>
          <% end %>
        <% end %>
      `)
    })
  })

  describe("raw with to_json", () => {
    test("raw with to_json in attribute is still not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <a onclick="method(<%= raw unsafe.to_json %>)"></a>
      `)
    })

    test("raw in script tag is skipped (handled by erb-no-unsafe-script-interpolation)", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%= raw(foo.to_json) %>;</script>
      `)
    })
  })

  describe("skipped in raw-text elements", () => {
    test("raw() in an output block argument inside script is skipped", () => {
      expectNoOffenses(dedent`
        <script>
          <%= render(raw(data)) do %>
            init();
          <% end %>
        </script>
      `)
    })

    test("raw() in an output block argument inside a javascript_tag body is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          <%= render(raw(data)) do %>
            init();
          <% end %>
        <% end %>
      `)
    })

    test("raw in script tag is skipped", () => {
      expectNoOffenses(dedent`
        <script><%= raw(unsafe) %></script>
      `)
    })

    test("html_safe in script tag is skipped", () => {
      expectNoOffenses(dedent`
        <script><%= foo.to_json.html_safe %></script>
      `)
    })

    test("raw in javascript_tag block is skipped (handled by erb-no-unsafe-script-interpolation)", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          const name = <%= raw @name.to_json %>;
        <% end %>
      `)
    })

    test("html_safe in javascript_tag block is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag nonce: true do %>
          <% if admin? %>
            const name = <%= @name.to_json.html_safe %>;
          <% end %>
        <% end %>
      `)
    })

    test("raw in javascript_tag block with type text/html is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= raw @name %></div>
        <% end %>
      `)
    })

    test.each([
      ["while", "end while show?"],
      ["until", "end until hidden?"],
      ["rescue", "end rescue nil"],
      ["or", "end || fallback"],
      ["and", "end and track"],
    ])("raw in javascript_tag block with type text/html is not allowed when %s follows end", (_name, ending) => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html") do %>
          <div><%= raw @name %></div>
        <% ${ending} %>
      `)
    })

    test.each([
      ["content_for", "<% content_for :body do %>", "<% end %>"],
      ["conditional content_for", "<% content_for :body do %>", "<% end if show? %>"],
      ["provide", "<% provide :body do %>", "<% end %>"],
      ["assigned capture", "<% body = capture do %>", "<% end %>"],
      ["conditional assigned capture", "<% body = capture do %>", "<% end if show? %>"],
      ["html_safe assigned capture", "<% body = capture do %>", "<% end.html_safe %>"],
      ["rescued assigned capture", "<% body = capture do %>", "<% end rescue nil %>"],
      ["assigned capture with a fallback", "<% body = capture do %>", "<% end || fallback %>"],
      ["tapped assigned capture", "<% body = capture do %>", "<% end.tap { |value| track(value) } %>"],
      ["rescued content_for", "<% content_for :body do %>", "<% end rescue nil %>"],
      ["content_for with a fallback", "<% content_for(:body) do %>", "<% end || fallback %>"],
      ["capture argument", "<% modal(capture do %>", "<% end) %>"],
      ["content_for with a block in a parameter default", "<% content_for(:body) do |names = [1].map { |n| n }| %>", "<% end %>"],
    ])("raw in %s block inside javascript_tag block is not allowed", (_name, opening, closing) => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          ${opening}
            <div><%= raw @name.to_json %></div>
          ${closing}
          const name = <%= raw @name.to_json %>;
        <% end %>
      `)
    })

    test("raw in javascript_tag block inside content_for block is skipped", () => {
      expectNoOffenses(dedent`
        <% content_for :head do %>
          <%= javascript_tag do %>
            const name = <%= raw @name.to_json %>;
          <% end %>
        <% end %>
      `)
    })

    test("raw in other block inside javascript_tag block is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          <% names.map { |name| capture { name } }.each do |name| %>
            names.push(<%= raw name.to_json %>);
          <% end %>
        <% end %>
      `)
    })

    test("raw in output capture block with a method call after end inside javascript_tag block is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          <%= capture do %>
            const name = <%= raw @name.to_json %>;
          <% end.html_safe %>
        <% end %>
      `)
    })

    test("raw in output capture block inside javascript_tag block is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          <%= capture do %>
            const name = <%= raw @name.to_json %>;
          <% end %>
        <% end %>
      `)
    })

    test("raw in javascript_tag block with type text/html and a block in a parameter default is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html") do |names = [1].map { |n| n }| %>
          <div><%= raw @name.to_json %></div>
        <% end %>
      `)
    })

    test("raw after javascript_tag block is not allowed", () => {
      expectError(RAW_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          init();
        <% end %>
        <div><%= raw @name %></div>
      `)
    })

    test("raw in style tag is skipped", () => {
      expectNoOffenses(dedent`
        <style><%= raw(url) %></style>
      `)

      expectNoOffenses(dedent`
        <style>@import url(<%= raw url_for("all.css") %>);</style>
      `)
    })

    test("raw in textarea is skipped", () => {
      expectNoOffenses(dedent`
        <textarea><%= raw(content) %></textarea>
      `)
    })
  })

  describe("safe usage", () => {
    test("raw inside a Ruby comment is allowed", () => {
      expectNoOffenses(dedent`
        <%= render SomeComponent.new(
          columns: [
            # This comment mentions the raw upstream value.
            { title: "Name", value: ->(record) { record.name } }
          ]
        ) %>
      `)
    })

    test("raw inside a trailing Ruby comment is allowed", () => {
      expectNoOffenses(dedent`
        <%= user_input # raw was considered here %>
      `)
    })

    test("html_safe inside a Ruby comment is allowed", () => {
      expectNoOffenses(dedent`
        <%= user_input # avoid calling .html_safe here %>
      `)
    })

    test("raw as part of a string literal is allowed", () => {
      expectNoOffenses(dedent`
        <p><%= "raw text is fine" %></p>
      `)
    })

    test("safe ERB output in attribute value is allowed", () => {
      expectNoOffenses(dedent`
        <div class="<%= user_input %>"></div>
      `)
    })

    test("safe ERB output in text content is allowed", () => {
      expectNoOffenses(dedent`
        <p><%= user_input %></p>
      `)
    })

    test("to_json without raw is allowed", () => {
      expectNoOffenses(dedent`
        <a onclick="method(<%= unsafe.to_json %>)"></a>
      `)
    })
  })

  describe("across call sites", () => {
    const partial = "app/views/shared/_snippet.html.erb"

    test("stays silent when every call site renders the file inside a script", () => {
      expectNoOffenses(`<%= raw(payload) %>`, renderedFrom(partial, ["html", "body", "script"]))
    })

    test("reports when only some call sites render the file inside a script", () => {
      expectError("Avoid `raw()` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities.")

      assertOffenses(`<%= raw(payload) %>`, renderedFrom(partial, ["html", "body", "script"], ["html", "body", "div"]))
    })

    test("reports when nothing renders the file", () => {
      expectError("Avoid `raw()` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities.")

      assertOffenses(`<%= raw(payload) %>`, renderedFromNowhere(partial))
    })
  })
})
