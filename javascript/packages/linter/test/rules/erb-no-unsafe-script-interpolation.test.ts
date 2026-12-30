import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoUnsafeScriptInterpolationRule } from "../../src/rules/erb-no-unsafe-script-interpolation.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoUnsafeScriptInterpolationRule)

describe("ERBNoUnsafeScriptInterpolationRule", () => {
  describe("unsafe", () => {
    test("ERB output in script tag without .to_json is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          if (a < 1) { <%= unsafe %> }
        </script>
      `)
    })

    test("ERB output in script tag with type text/javascript is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script type="text/javascript">
          if (a < 1) { <%= unsafe %> }
        </script>
      `)
    })

    test("string literal in script tag without method call is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script type="text/javascript">
          if (a < 1) { <%= "unsafe" %> }
        </script>
      `)
    })

    test("html_safe without to_json in script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script><%= @feature.html_safe %></script>
      `)
    })

    test("ERB output inside a template literal is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const message = \`<%= user_input %>\`;
        </script>
      `)
    })

    test("ERB block output inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const message = \`<%= wrap(user_input) do %><% end %>\`;
        </script>
      `)
    })

    test("ERB output nested in an if inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% if show %>
            const message = \`<%= user_input %>\`;
          <% end %>
        </script>
      `)
    })

    test("ERB output in every branch of a conditional inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% if admin? %>
            const role = "<%= admin_role %>";
          <% elsif editor? %>
            const role = "<%= editor_role %>";
          <% else %>
            const role = "<%= guest_role %>";
          <% end %>
        </script>
      `)
    })

    test("ERB output nested in an unless inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% unless hidden %>
            init(<%= options %>);
          <% end %>
        </script>
      `)
    })

    test("ERB output nested in a case inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% case mode %>
          <% when :dark %>
            setTheme(<%= theme %>);
          <% end %>
        </script>
      `)
    })

    test("ERB output nested in an each block inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% items.each do |item| %>
            log(\`<%= item.name %>\`);
          <% end %>
        </script>
      `)
    })

    test("ERB output nested two levels deep inside a script tag is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          <% items.each do |item| %>
            <% if item.visible? %>
              show(<%= item.label %>);
            <% end %>
          <% end %>
        </script>
      `)
    })

    test("to_json on an argument does not make the whole output safe", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const message = \`<%= helper(user_input, data.to_json) %>\`;
        </script>
      `)
    })

    test("to_json inside a string interpolation does not make the output safe", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const message = \`<%= "#{user_input} #{data.to_json}" %>\`;
        </script>
      `)
    })

    test("to_json on the receiver of another call does not make the output safe", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const message = \`<%= data.to_json.gsub("a", user_input) %>\`;
        </script>
      `)
    })

    test("ternary with only one serialized branch is not allowed", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <script>
          const data = <%= admin? ? data.to_json : user_input %>;
        </script>
      `)
    })
  })

  describe("escape_javascript", () => {
    test("j() in script tag is flagged with specific message", () => {
      expectOffense("Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.")

      assertOffenses(dedent`
        <script>const url = '<%= j @poll_path %>';</script>
      `)
    })

    test("j() with parentheses in script tag is flagged with specific message", () => {
      expectOffense("Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.")

      assertOffenses(dedent`
        <script>const url = '<%= j(@poll_path) %>';</script>
      `)
    })

    test("escape_javascript() in script tag is flagged with specific message", () => {
      expectOffense("Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.")

      assertOffenses(dedent`
        <script>const url = '<%= escape_javascript(@poll_path) %>';</script>
      `)
    })

    test("escape_javascript without parentheses in script tag is flagged with specific message", () => {
      expectOffense("Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.")

      assertOffenses(dedent`
        <script>const url = '<%= escape_javascript @poll_path %>';</script>
      `)
    })
  })

  describe("safe", () => {
    test("ERB output in script tag with .to_json is allowed", () => {
      assertNoOffenses(dedent`
        <script type="text/javascript">
          <%= unsafe.to_json %>
        </script>
      `)
    })

    test("raw with to_json in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script type="text/javascript">
          <%= raw unsafe.to_json %>
        </script>
      `)
    })

    test("raw() with to_json in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>var myData = <%= raw(foo.to_json) %>;</script>
      `)
    })

    test("<%== with to_json in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>var myData = <%== foo.to_json %>;</script>
      `)
    })

    test("html_safe with to_json in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>var myData = <%= foo.to_json.html_safe %>;</script>
      `)
    })

    test("json_escape() in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>const data = '<%= json_escape(@data) %>';</script>
      `)
    })

    test("script tag with non-executable content type is ignored", () => {
      assertNoOffenses(dedent`
        <script type="text/html">
          <a onclick="<%= unsafe %>">
        </script>
      `)
    })

    test("to_json with arguments in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>var myData = <%= foo.to_json(only: [:id, :name]) %>;</script>
      `)
    })

    test("parenthesized to_json in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>var myData = <%= (foo.to_json) %>;</script>
      `)
    })

    test("raw json_escape in script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>const data = <%= raw json_escape(@data.to_json) %>;</script>
      `)
    })

    test("ternary with both branches serialized is allowed", () => {
      assertNoOffenses(dedent`
        <script>const data = <%= admin? ? data.to_json : {}.to_json %>;</script>
      `)
    })

    test("to_json nested in an if inside a script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>
          <% if show %>
            const data = <%= data.to_json %>;
          <% end %>
        </script>
      `)
    })

    test("to_json nested in an each block inside a script tag is allowed", () => {
      assertNoOffenses(dedent`
        <script>
          <% items.each do |item| %>
            register(<%= item.to_json %>);
          <% end %>
        </script>
      `)
    })

    test("ERB output after a script tag is not checked", () => {
      assertNoOffenses(dedent`
        <script>
          <% if show %>
            const data = <%= data.to_json %>;
          <% end %>
        </script>
        <p><%= user_input %></p>
      `)
    })

    test("multi line erb comments in script are allowed", () => {
      assertNoOffenses(dedent`
        <script>
          <%#
             this is a nice comment
             !@#$%?&*()
          %>
        </script>
      `)
    })
  })

  describe("javascript_tag helper", () => {
    test("unsafe ERB output inside javascript_tag block", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag nonce: true do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("escape_javascript inside javascript_tag block", () => {
      expectOffense("Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.")

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const name = <%= j @name %>;
        <% end %>
      `)
    })

    test("to_json inside javascript_tag block is safe", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag nonce: true do %>
          const name = <%= @name.to_json %>;
        <% end %>
      `)
    })

    test("javascript_tag with type text/html is skipped", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("javascript_tag with :type => text/html is skipped", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag :type => "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("javascript_tag with \"type\" => text/html is skipped", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag "type" => "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("nested data type option does not skip javascript_tag block", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag data: { type: "text/html" } do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("unsafe ERB output in javascript_tag ensure clause", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag do %>
          setup();
        <% ensure %>
          init(<%= @name %>);
        <% end %>
      `)
    })

    test("javascript_tag inside script tag reports each output tag once", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.", [1, 8])
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.", [1, 32])

      assertOffenses(dedent`
        <script><%= javascript_tag do %><%= @name %><% end %></script>
      `)
    })

    test("options splat after type text/html does not skip javascript_tag block", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html", **options) do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("type text/html after options splat skips javascript_tag block", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag(**options, type: "text/html") do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("dynamic option key after type text/html does not skip javascript_tag block", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html", option_name => "text/javascript") do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("second options hash is ignored when the first argument is a hash", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag({ type: "text/javascript" }, { type: "text/html" }) do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("options after a variable first argument do not skip javascript_tag block", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag(opts, type: "text/html") do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("options after a nil first argument skip javascript_tag block with type text/html", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag(nil, type: "text/html") do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("type text/html with a modifier if after end skips javascript_tag block", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end if show? %>
      `)
    })

    test("type text/html with a modifier unless after end skips javascript_tag block", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end unless hide? %>
      `)
    })

    test("type text/html with a method call after end skips javascript_tag block", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end.html_safe %>
      `)
    })

    test("type text/html with a ternary after end skips javascript_tag block", () => {
      assertNoOffenses(dedent`
        <%= javascript_tag(type: "text/html") do %>
          <div><%= @name %></div>
        <% end ? first : second %>
      `)
    })

    test("javascript_tag with a modifier if after end is checked", () => {
      expectOffense("Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.")

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const name = <%= @name %>;
        <% end if show? %>
      `)
    })
  })
})
