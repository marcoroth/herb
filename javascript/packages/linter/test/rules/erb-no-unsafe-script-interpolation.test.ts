import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoUnsafeScriptInterpolationRule } from "../../src/rules/erb-no-unsafe-script-interpolation.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoUnsafeScriptInterpolationRule)

const MESSAGE = "Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript."
const ESCAPE_JS_MESSAGE = "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position."

describe("ERBNoUnsafeScriptInterpolationRule", () => {
  describe("unsafe", () => {
    test("ERB output in script tag without .to_json is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          if (a < 1) { <%= unsafe %> }
        </script>
      `)
    })

    test("ERB output in script tag with type text/javascript is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script type="text/javascript">
          if (a < 1) { <%= unsafe %> }
        </script>
      `)
    })

    test("string literal in script tag without method call is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script type="text/javascript">
          if (a < 1) { <%= "unsafe" %> }
        </script>
      `)
    })

    test("html_safe without to_json in script tag is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script><%= @feature.html_safe %></script>
      `)
    })

    test("ERB output inside a template literal is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const message = \`<%= user_input %>\`;
        </script>
      `)
    })

    test("ERB block output inside a script tag is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const message = \`<%= wrap(user_input) do %><% end %>\`;
        </script>
      `)
    })

    test("ERB output nested in an if inside a script tag is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          <% if show %>
            const message = \`<%= user_input %>\`;
          <% end %>
        </script>
      `)
    })

    test("ERB output in every branch of a conditional inside a script tag is not allowed", () => {
      expectError(MESSAGE)
      expectError(MESSAGE)
      expectError(MESSAGE)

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
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          <% unless hidden %>
            init(<%= options %>);
          <% end %>
        </script>
      `)
    })

    test("ERB output nested in a case inside a script tag is not allowed", () => {
      expectError(MESSAGE)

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
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          <% items.each do |item| %>
            log(\`<%= item.name %>\`);
          <% end %>
        </script>
      `)
    })

    test("ERB output nested two levels deep inside a script tag is not allowed", () => {
      expectError(MESSAGE)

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
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const message = \`<%= helper(user_input, data.to_json) %>\`;
        </script>
      `)
    })

    test("to_json inside a string interpolation does not make the output safe", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const message = \`<%= "#{user_input} #{data.to_json}" %>\`;
        </script>
      `)
    })

    test("to_json on the receiver of another call does not make the output safe", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const message = \`<%= data.to_json.gsub("a", user_input) %>\`;
        </script>
      `)
    })

    test("ternary with only one serialized branch is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          const data = <%= admin? ? data.to_json : user_input %>;
        </script>
      `)
    })
  })

  describe("escape_javascript", () => {
    test("j() in script tag is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <script>const url = '<%= j @poll_path %>';</script>
      `)
    })

    test("j() with parentheses in script tag is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <script>const url = '<%= j(@poll_path) %>';</script>
      `)
    })

    test("escape_javascript() in script tag is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <script>const url = '<%= escape_javascript(@poll_path) %>';</script>
      `)
    })

    test("escape_javascript without parentheses in script tag is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <script>const url = '<%= escape_javascript @poll_path %>';</script>
      `)
    })
  })

  describe("safe", () => {
    test("ERB output in script tag with .to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script type="text/javascript">
          <%= unsafe.to_json %>
        </script>
      `)
    })

    test("raw with to_json in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script type="text/javascript">
          <%= raw unsafe.to_json %>
        </script>
      `)
    })

    test("raw() with to_json in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%= raw(foo.to_json) %>;</script>
      `)
    })

    test("<%== with to_json in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%== foo.to_json %>;</script>
      `)
    })

    test("html_safe with to_json in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%= foo.to_json.html_safe %>;</script>
      `)
    })

    test("json_escape() in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>const data = '<%= json_escape(@data) %>';</script>
      `)
    })

    test("script tag with non-executable content type is ignored", () => {
      expectNoOffenses(dedent`
        <script type="text/html">
          <a onclick="<%= unsafe %>">
        </script>
      `)
    })

    test("to_json with arguments in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%= foo.to_json(only: [:id, :name]) %>;</script>
      `)
    })

    test("parenthesized to_json in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>var myData = <%= (foo.to_json) %>;</script>
      `)
    })

    test("raw json_escape in script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>const data = <%= raw json_escape(@data.to_json) %>;</script>
      `)
    })

    test("ternary with both branches serialized is allowed", () => {
      expectNoOffenses(dedent`
        <script>const data = <%= admin? ? data.to_json : {}.to_json %>;</script>
      `)
    })

    test("to_json nested in an if inside a script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>
          <% if show %>
            const data = <%= data.to_json %>;
          <% end %>
        </script>
      `)
    })

    test("to_json nested in an each block inside a script tag is allowed", () => {
      expectNoOffenses(dedent`
        <script>
          <% items.each do |item| %>
            register(<%= item.to_json %>);
          <% end %>
        </script>
      `)
    })

    test("ERB output after a script tag is not checked", () => {
      expectNoOffenses(dedent`
        <script>
          <% if show %>
            const data = <%= data.to_json %>;
          <% end %>
        </script>
        <p><%= user_input %></p>
      `)
    })

    test("multi line erb comments in script are allowed", () => {
      expectNoOffenses(dedent`
        <script>
          <%#
             this is a nice comment
             !@#$%?&*()
          %>
        </script>
      `)
    })
  })

  describe("Action View helpers", () => {
    test("ERB output inside a javascript_tag block is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const message = \`<%= user_input %>\`;
        <% end %>
      `)
    })

    test("ERB output inside a tag.script block is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= tag.script do %>
          const message = \`<%= user_input %>\`;
        <% end %>
      `)
    })

    test("ERB output inside a content_tag :script block is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= content_tag :script do %>
          const message = \`<%= user_input %>\`;
        <% end %>
      `)
    })

    test("ERB output nested in an if inside a javascript_tag block is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          <% if show %>
            init(<%= options %>);
          <% end %>
        <% end %>
      `)
    })

    test("j() inside a javascript_tag block is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const url = '<%= j @poll_path %>';
        <% end %>
      `)
    })

    test("unserialized content argument of tag.script is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= tag.script(user_input) %>
      `)
    })

    test("unserialized content argument of content_tag :script is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= content_tag(:script, user_input, type: "module") %>
      `)
    })

    test("interpolated content argument of javascript_tag is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag "const message = \`#{user_input}\`;" %>
      `)
    })

    test("html_safe content argument of tag.script is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= tag.script(user_input.html_safe, type: "application/ld+json") %>
      `)
    })

    test("j() as content argument of javascript_tag is flagged with specific message", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag "const url = '#{j @poll_path}';" %>
      `)
    })

    test("to_json inside a javascript_tag block is allowed", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag do %>
          const data = <%= data.to_json %>;
        <% end %>
      `)
    })

    test("serialized content argument of tag.script is allowed", () => {
      expectNoOffenses(dedent`
        <%= tag.script(data.to_json.html_safe, type: "application/ld+json") %>
      `)
    })

    test("serialized content argument of content_tag :script is allowed", () => {
      expectNoOffenses(dedent`
        <%= content_tag :script, data.to_json.html_safe, type: "application/ld+json" %>
      `)
    })

    test("static string content argument of javascript_tag is allowed", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag "window.ready = true;" %>
      `)
    })

    test("interpolated content argument of javascript_tag with serialized values is allowed", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag "window.data = #{data.to_json};" %>
      `)
    })

    test("text/html helper script is ignored", () => {
      expectNoOffenses(dedent`
        <%= tag.script type: "text/html" do %>
          <a onclick="<%= unsafe %>"></a>
        <% end %>
      `)
    })

    test("ERB output inside other helper blocks is not checked", () => {
      expectNoOffenses(dedent`
        <%= tag.div do %>
          <%= user_input %>
        <% end %>
        <%= content_tag :p, user_input %>
      `)
    })

    test("parenthesized javascript_tag call with unsafe content is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= (javascript_tag(user_input)) %>
      `)
    })

    test("text/html type followed by a splat that can override it is not ignored", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(user_input, type: "text/html", **options) %>
      `)
    })

    test("hash content argument of javascript_tag is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag({ message: user_input }) %>
      `)
    })

    test("ERB output in the rescue clause of a javascript_tag block is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          <% risky %>
        <% rescue %>
          const message = \`<%= user_input %>\`;
        <% end %>
      `)
    })

    test("helper output inside a script tag is reported once", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script><%= javascript_tag user_input %></script>
      `)
    })

    test("ERB output in a script helper block inside a script tag is reported once", () => {
      expectError(MESSAGE)
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>
          <%= javascript_tag do %>
            const message = \`<%= user_input %>\`;
          <% end %>
        </script>
      `)
    })

    test("parenthesized static string content argument of javascript_tag is allowed", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag(("window.ready = true;")) %>
      `)
    })
  })
})
