import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoUnsafeScriptInterpolationRule } from "../../src/rules/erb-no-unsafe-script-interpolation.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoUnsafeScriptInterpolationRule)

const MESSAGE = "Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript."
const ESCAPE_JS_MESSAGE = "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position outside of quotes."

const INSIDE_STRING_MESSAGE = "Avoid `.to_json` inside a JavaScript string or template literal. It returns a complete JavaScript value and is only safe outside of quotes."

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

  describe("javascript_tag helper", () => {
    test.each(["module", " MODULE "])("honors a static module type %s", (type) => {
      expectError(INSIDE_STRING_MESSAGE)
      assertOffenses('<%= javascript_tag type: "' + type + '" do %>if (a<<%# separator %>!--b) { const x = "<%= @name.to_json %>"; }<% end %>')
    })

    test("a nested type does not change the script mode", () => {
      expectNoOffenses('<%= javascript_tag data: { type: "module" } do %><<%# separator %>!-- `\nconst value = <%= @name.to_json %>;\n<% end %>')
    })

    test("unsafe ERB output inside javascript_tag block", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag nonce: true do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("escape_javascript inside javascript_tag block", () => {
      expectError(ESCAPE_JS_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const name = <%= j @name %>;
        <% end %>
      `)
    })

    test("to_json inside javascript_tag block is safe", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag nonce: true do %>
          const name = <%= @name.to_json %>;
        <% end %>
      `)
    })

    test("javascript_tag with type text/html is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("javascript_tag with :type => text/html is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag :type => "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("javascript_tag with \"type\" => text/html is skipped", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag "type" => "text/html" do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("nested data type option does not skip javascript_tag block", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag data: { type: "text/html" } do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("unsafe ERB output in javascript_tag ensure clause", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          setup();
        <% ensure %>
          init(<%= @name %>);
        <% end %>
      `)
    })

    test("javascript_tag inside script tag reports each output tag once", () => {
      expectError(MESSAGE, [1, 8])
      expectError(MESSAGE, [1, 32])

      assertOffenses(dedent`
        <script><%= javascript_tag do %><%= @name %><% end %></script>
      `)
    })

    test("options splat after type text/html does not skip javascript_tag block", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html", **options) do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("type text/html after options splat skips javascript_tag block", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag(**options, type: "text/html") do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("dynamic option key after type text/html does not skip javascript_tag block", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(type: "text/html", option_name => "text/javascript") do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("second options hash is ignored when the first argument is a hash", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag({ type: "text/javascript" }, { type: "text/html" }) do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("options after a variable first argument do not skip javascript_tag block", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag(opts, type: "text/html") do %>
          const name = <%= @name %>;
        <% end %>
      `)
    })

    test("options after a nil first argument skip javascript_tag block with type text/html", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag(nil, type: "text/html") do %>
          <div><%= @name %></div>
        <% end %>
      `)
    })

    test("type text/html with a modifier if after end skips javascript_tag block", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end if show? %>
      `)
    })

    test("type text/html with a modifier unless after end skips javascript_tag block", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end unless hide? %>
      `)
    })

    test("type text/html with a method call after end skips javascript_tag block", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag type: "text/html" do %>
          <div><%= @name %></div>
        <% end.html_safe %>
      `)
    })

    test("type text/html with a ternary after end skips javascript_tag block", () => {
      expectNoOffenses(dedent`
        <%= javascript_tag(type: "text/html") do %>
          <div><%= @name %></div>
        <% end ? first : second %>
      `)
    })

    test("javascript_tag with a modifier if after end is checked", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const name = <%= @name %>;
        <% end if show? %>
      `)
    })
  })

  describe("serialized output inside strings", () => {
    test.each([
      "`<%== @name.to_json %>`",
      "'<%== @name.to_json %>'",
      "\"<%== @name.to_json %>\"",
      "`${greet(\"<%= @name.to_json %>\")}`",
      "`${ {a: 1}.a } <%= @name.to_json %>`",
      "'\\' <%= @name.to_json %>'",
      "/'/.source + '<%= raw json_escape(@name.to_json) %>'",
    ])("is not allowed in %s", (expression) => {
      expectError(INSIDE_STRING_MESSAGE)

      assertOffenses(`<script>\n  const a = ${expression};\n</script>`)
    })

    test("is not allowed inside a string in javascript_tag", () => {
      expectError(INSIDE_STRING_MESSAGE)

      assertOffenses(dedent`
        <%= javascript_tag do %>
          const name = "<%= @name.to_json %>";
        <% end %>
      `)
    })

    test.each([
      "`${<%= @name.to_json %>}`",
      "['a', <%= @name.to_json %>]",
      "\"it's\" + <%= @name.to_json %>",
      "/[\"']/.test(<%= @name.to_json %>)",
      "<%= @a.to_json %> / 2 + '/' + <%= @b.to_json %>",
      "1 /* don't */ + <%= @name.to_json %>",
      "1 // don't\n  + <%= @name.to_json %>",
      "<% if a %>'x'<% else %>'y'<% end %> + <%= @name.to_json %>",
    ])("is allowed outside of strings in %s", (expression) => {
      expectNoOffenses(`<script>\n  const a = ${expression};\n</script>`)
    })
  })
})

describe("JavaScript lexical context across ERB", () => {
  test("case/in arms close the same quote after end", () => {
    expectNoOffenses("<script>let s = <% case v %><% in 1 %>'a<% else %>'b<% end %>'; let x = <%= @name.to_json %>;</script>")
  })

  test("case/in arms keep a value inside a string", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>let s = <% case v %><% in 1 %>'a<% else %>'b<% end %><%= @name.to_json %>';</script>")
  })

  test.each(["i++", "i--", "i+<%# gap %>+"])("division after %s", (operand) => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses('<script>const a = ' + operand + ' / 2 + "<%= @name.to_json %>";</script>')
  })

  test("separated unary plus before a regex", () => {
    expectNoOffenses('<script>const a = i + +/"/.test(s); const b = <%= @name.to_json %>;</script>')
  })

  test.each(["<!--", "<!<%# gap %>--", "<!-<%# gap %>-"])("classic script comment %s", (opening) => {
    expectNoOffenses("<script>" + opening + " `\nconst a = <%= @name.to_json %>;\n// --></script>")
  })

  test("a module does not enable legacy line comments", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses('<script type="module">if (a<!--b) { const x = "<%= @name.to_json %>"; }</script>')
  })

  test.each(["-->", "  -->", "\t-<%# gap %>->", "--<%# gap %>>"])("classic closing comment %s", (closing) => {
    expectNoOffenses("<script>\n" + closing + " `\nconst value = <%= @name.to_json %>;\n</script>")
  })

  test("a closing comment can follow a line comment and CRLF", () => {
    expectNoOffenses("<script>// previous\r\n  --> `\r\nconst value = <%= @name.to_json %>;\n</script>")
  })

  test("a closing comment can follow a multiline block comment", () => {
    expectNoOffenses("<script>const i = 1; /*\n*/ --> `\nconst value = <%= @name.to_json %>;\n</script>")
  })

  test("a postfix decrement before greater-than stays code across silent ERB", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses('<script>if (i<%# gap %>-->0) { const x = "<%= @name.to_json %>"; }</script>')
  })

  test.each(["names.each do |name|", "for name in names", "while ready", "until done"])("output on later iterations of %s", (loop) => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const s = <% " + loop + " %><%== name.to_json %> + '<% end %>;</script>")
  })

  test.each(["names.each do |name|", "for name in names", "while ready", "until done"])("a direct break prevents replay in %s", (loop) => {
    expectNoOffenses("<script>const s = <% " + loop + " %><%= name.to_json %> + '<% break %><% end %>';</script>")
  })

  test("a conditional break still permits another iteration", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const s = <% names.each do |name| %><%= name.to_json %> + '<% break if done %><% end %>';</script>")
  })

  test("a break carries the current quote past the loop", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% names.each do |name| %>'<% break %><% end %><%= @name.to_json %>';</script>")
  })

  test("a loop with a break can still execute zero times", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>'<% names.each do |name| %>'<% break %><% end %><%= @name.to_json %>';</script>")
  })

  test("a next before a break can still start another iteration", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% names.each do |name| %><%= name.to_json %> + '<% next if more %><% break %><% end %>';</script>")
  })

  test("zero iterations leave a string open", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const s = '<% names.each do |name| %>'<% end %><%= @name.to_json %>';</script>")
  })

  test("balanced nested iterations keep the value outside strings", () => {
    expectNoOffenses("<script><% names.each do |name| %><% while ready %>f(<%= name.to_json %>);<% end %><% end %></script>")
  })

  test("unbounded nested control stacks fall back without duplicate offenses", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% while outer %><% while inner %>if (<% end %><%= name.to_json %><% end %></script>")
  })

  test("an ordinary block helper is not assumed to loop", () => {
    expectNoOffenses("<script><% capture do %><%= name.to_json %> + '<% end %>';</script>")
  })

  test("falls back to possible string context for too many distinct control stacks", () => {
    const choices = "<% if a %>if (<% else %>(<% end %>".repeat(8)
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>" + choices + "<%= @name.to_json %></script>")
  })

  test("bounds sequential optional control parentheses even inside a branch", () => {
    const choices = "<% if a %>if (<% end %><% if b %>(<% end %>".repeat(24)
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% if outer %>" + choices + "<% end %><%= @name.to_json %></script>")
  })

  test("coalesces equivalent paths before applying the limit", () => {
    const choices = "<% if a %>(<% else %>(<% end %>".repeat(32)
    expectNoOffenses("<script>" + choices + "<%= @name.to_json %>" + ")".repeat(32) + "</script>")
  })

  test("an ERB branch opening the same quote on both paths", () => {
    expectNoOffenses("<script>let s = <% if a %>'a<% else %>'b<% end %>'; let x = <%= @name.to_json %>;</script>")
  })

  test("a value inside either conditional string", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>let s = <% if a %>'a<% else %>'b<% end %><%= @name.to_json %>';</script>")
  })

  test("a path without an else", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% if a %>let x = '<% end %><%= @name.to_json %></script>")
  })

  test("a predicate that is not printed", () => {
    expectNoOffenses("<script>let s = \"<%= @name.to_json.empty? ? json_escape(@left) : json_escape(@right) %>\";</script>")
  })

  test("a returned ternary branch", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>let s = \"<%= a ? @name.to_json : json_escape(@right) %>\";</script>")
  })

  test("a split template placeholder", () => {
    expectNoOffenses("<script>let s = `x $<%# gap %>{<%= @name.to_json %>}`;</script>")
  })

  test("a split escaped quote", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>let s = \"x \\<%# gap %>\"<%= @name.to_json %>\";</script>")
  })

  test("a split comment opener", () => {
    expectNoOffenses("<script>/<%# gap %>/ \"\nlet a = <%= @name.to_json %>;</script>")
  })

  test("a regex after a control condition", () => {
    expectNoOffenses("<script>if (ok) /\"/.test(s); const a = <%= @name.to_json %>;</script>")
  })

  test("division after an object", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const a = {} / 2 + \"<%= @name.to_json %>\";</script>")
  })

  test("division by a variable called of", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const of = 4; const a = of / 2 + \"<%= @name.to_json %>\";</script>")
  })

  test("division after a keyword property", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const a = obj.return / 2 + \"<%= @name.to_json %>\";</script>")
  })

  test("division before a regex", () => {
    expectNoOffenses("<script>const a = num / /\"/.test(s); const x = <%= @name.to_json %>;</script>")
  })

  test("a nested conditional", () => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script><% if a %>\"<% elsif b %>\"<% else %>\"<% end %><%= @name.to_json %>\";</script>")
  })

  test.each(["\r", "\n", "\u2028", "\u2029"])("line comment ends at %j", (end) => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses('<script>// note' + end + 'const x = "<%= @name.to_json %>";</script>')
  })

  test.each(["'", '"'])("CRLF continuation in %s", (quote) => {
    expectError(INSIDE_STRING_MESSAGE)
    assertOffenses("<script>const x = " + quote + "a\\\r\n<%= @name.to_json %>" + quote + ";</script>")
  })
})
