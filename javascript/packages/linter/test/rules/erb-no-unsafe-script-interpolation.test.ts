import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoUnsafeScriptInterpolationRule } from "../../src/rules/erb-no-unsafe-script-interpolation.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoUnsafeScriptInterpolationRule)

const HINT = " `framework` is not set in `.herb.yml`. Set `framework` and `template_engine` to get advice that matches how your templates escape output."

const MESSAGE = `Unsafe ERB output in \`<script>\` tag. Use \`.to_json\` to safely serialize values into JavaScript.${HINT}`
const ESCAPE_JS_MESSAGE = `Avoid \`j()\` / \`escape_javascript()\` in \`<script>\` tags. It is only safe inside quoted string literals. Use \`.to_json\` instead, which is safe in any position.${HINT}`

const ACTIONVIEW = { context: { framework: "actionview" } }
const HANAMI = { context: { framework: "hanami" } }
const RUBY_ERUBI = { context: { framework: "ruby", templateEngine: "erubi" } }
const RUBY_ERB = { context: { framework: "ruby", templateEngine: "erb" } }
const RUBY = { context: { framework: "ruby", templateEngine: undefined } }
const RUBY_HERB = { context: { framework: "ruby", templateEngine: "herb" } }
const SINATRA_ERUBI = { context: { framework: "sinatra", templateEngine: "erubi" } }

const ACTIONVIEW_UNSAFE_MESSAGE = "Unsafe ERB output in `<script>` tag. Use `<%== value.to_json %>` to safely serialize values into JavaScript."
const ACTIONVIEW_ESCAPE_JS_MESSAGE = "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `<%== value.to_json %>` instead, which is safe in any position."
const ACTIONVIEW_ESCAPED_MESSAGE = "`<%= ... %>` HTML-escapes serialized JSON in Action View, so it renders as `&quot;...&quot;` inside the `<script>` tag. Use `<%== value.to_json %>` instead."

const HANAMI_UNSAFE_MESSAGE = "Unsafe ERB output in `<script>` tag. Use `<%== value.to_json(script_safe: true) %>` to safely serialize values into JavaScript."
const HANAMI_ESCAPED_MESSAGE = "`<%= ... %>` HTML-escapes serialized JSON in Hanami, so it renders as `&quot;...&quot;` inside the `<script>` tag. Use `<%== value.to_json(script_safe: true) %>` instead."
const HANAMI_SCRIPT_SAFE_MESSAGE = "`.to_json` only escapes `</script>` when ActiveSupport is loaded, so this value can end the `<script>` tag early. Use `<%== value.to_json(script_safe: true) %>` or `json_escape` instead."

const RUBY_UNSAFE_MESSAGE = "Unsafe ERB output in `<script>` tag. Use `<%= value.to_json(script_safe: true) %>` to safely serialize values into JavaScript."
const RUBY_SCRIPT_SAFE_MESSAGE = "`.to_json` only escapes `</script>` when ActiveSupport is loaded, so this value can end the `<script>` tag early. Use `<%= value.to_json(script_safe: true) %>` or `json_escape` instead."
const ERUBI_RAW_MESSAGE = "`<%== ... %>` HTML-escapes the serialized JSON in Erubi, so it renders as `&quot;...&quot;` inside the `<script>` tag. Use `<%= ... %>` to output the serialized value."
const ERB_RAW_MESSAGE = "`<%== ... %>` is not valid in ERB. Use `<%= ... %>` to output the serialized value."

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

    test("json_escape on a value that is not JSON is not allowed", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <script>const data = '<%= json_escape(@data) %>';</script>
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

  describe("framework actionview", () => {
    test("bare to_json is HTML-escaped", () => {
      expectError(ACTIONVIEW_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>
          i18n.locale = <%= I18n.locale.to_json %>;
        </script>
      `, ACTIONVIEW)
    })

    test("json_escape without raw output is HTML-escaped", () => {
      expectError(ACTIONVIEW_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= json_escape(data.to_json) %>;</script>
      `, ACTIONVIEW)
    })

    test("unserialized output recommends raw to_json", () => {
      expectError(ACTIONVIEW_UNSAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var name = "<%= user.name %>";</script>
      `, ACTIONVIEW)
    })

    test("j() recommends raw to_json", () => {
      expectError(ACTIONVIEW_ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <script>var name = '<%= j user.name %>';</script>
      `, ACTIONVIEW)
    })

    test("ternary with one raw branch is HTML-escaped", () => {
      expectError(ACTIONVIEW_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= admin? ? raw(a.to_json) : b.to_json %>;</script>
      `, ACTIONVIEW)
    })

    test("<%== with to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script>i18n.locale = <%== I18n.locale.to_json %>;</script>
      `, ACTIONVIEW)
    })

    test("raw to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= raw data.to_json %>;</script>
      `, ACTIONVIEW)
    })

    test("html_safe on to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= data.to_json.html_safe %>;</script>
      `, ACTIONVIEW)
    })

    test("to_json inside a quoted string is still HTML-escaped", () => {
      expectError(ACTIONVIEW_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>var name = '<%= user.name.to_json %>';</script>
      `, ACTIONVIEW)
    })

    test("json_escape on a value that is not JSON is not allowed", () => {
      expectError(ACTIONVIEW_UNSAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%== json_escape(user.name) %>;</script>
      `, ACTIONVIEW)
    })

    test("<%== with json_escape is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%== json_escape(data.to_json) %>;</script>
      `, ACTIONVIEW)
    })

    test("template_engine does not change the advice", () => {
      expectError(ACTIONVIEW_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json %>;</script>
      `, { context: { framework: "actionview", templateEngine: "herb" } })
    })
  })

  describe("framework hanami", () => {
    test("bare to_json is HTML-escaped", () => {
      expectError(HANAMI_ESCAPED_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json(script_safe: true) %>;</script>
      `, HANAMI)
    })

    test("raw to_json without script_safe can end the script tag", () => {
      expectError(HANAMI_SCRIPT_SAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%== data.to_json %>;</script>
      `, HANAMI)
    })

    test("unserialized output recommends raw script-safe to_json", () => {
      expectError(HANAMI_UNSAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%== data %>;</script>
      `, HANAMI)
    })

    test("<%== with script-safe to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%== data.to_json(script_safe: true) %>;</script>
      `, HANAMI)
    })

    test("raw json_escape is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= raw json_escape(data.to_json) %>;</script>
      `, HANAMI)
    })
  })

  describe("framework ruby", () => {
    test("bare to_json can end the script tag", () => {
      expectError(RUBY_SCRIPT_SAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json %>;</script>
      `, RUBY_ERUBI)
    })

    test("<%== with to_json is HTML-escaped by Erubi", () => {
      expectError(ERUBI_RAW_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%== data.to_json(script_safe: true) %>;</script>
      `, RUBY_ERUBI)
    })

    test("<%== with to_json is not valid in ERB", () => {
      expectError(ERB_RAW_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%== data.to_json(script_safe: true) %>;</script>
      `, RUBY_ERB)
    })

    test("unserialized output recommends script-safe to_json", () => {
      expectError(RUBY_UNSAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var name = "<%= user.name %>";</script>
      `, RUBY_ERUBI)
    })

    test("unset template_engine falls back to Erubi", () => {
      expectError(RUBY_SCRIPT_SAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json %>;</script>
      `, RUBY)
    })

    test("script-safe to_json is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= data.to_json(script_safe: true) %>;</script>
      `, RUBY_ERUBI)
    })

    test("json_escape is allowed", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= json_escape(data.to_json) %>;</script>
      `, RUBY_ERUBI)
    })

    test("script_safe set to false is not script-safe", () => {
      expectError(RUBY_SCRIPT_SAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json(script_safe: false) %>;</script>
      `, RUBY_ERUBI)
    })

    test("sinatra follows the same advice", () => {
      expectError(RUBY_SCRIPT_SAFE_MESSAGE)

      assertOffenses(dedent`
        <script>var data = <%= data.to_json %>;</script>
      `, SINATRA_ERUBI)
    })

    test("template_engine herb keeps the unconfigured checks", () => {
      expectNoOffenses(dedent`
        <script>var data = <%= data.to_json %>;</script>
      `, RUBY_HERB)
    })
  })
})
