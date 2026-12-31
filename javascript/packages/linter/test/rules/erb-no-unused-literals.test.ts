import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoUnusedLiteralsRule } from "../../src/rules/erb-no-unused-literals.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoUnusedLiteralsRule)

describe("ERBNoUnusedLiteralsRule", () => {
  test("passes for output tags", () => {
    expectNoOffenses(dedent`
      <%= "Hello, world" %>
      <%= 42 %>
      <%= true %>
      <%= nil %>
    `)
  })

  test("passes for control flow statements", () => {
    expectNoOffenses(dedent`
      <% if logged_in? %>
        <p>Welcome!</p>
      <% end %>
    `)
  })

  test("passes for method calls", () => {
    expectNoOffenses(dedent`
      <% some_method %>
      <% helper_call(arg) %>
      <% helper_call("arg") %>
    `)
  })

  test("passes for assignments", () => {
    expectNoOffenses(dedent`
      <% x = 1 %>
      <% name = "hello" %>
      <% @title = "Hello" %>
      <% names = ["Alice", "Bob"] %>
      <% config = { key: "value" } %>
    `)
  })

  test("passes for assignments with ternary operator", () => {
    expectNoOffenses(dedent`
      <% dynamic_link = post.published? ? post_path(post) : "/" %>
    `)
  })

  test("passes for operator assignments", () => {
    expectNoOffenses(dedent`
      <% count += 1 %>
      <% name ||= "default" %>
      <% value &&= "updated" %>
    `)
  })

  test("passes for instance variable or-assign", () => {
    expectNoOffenses(dedent`
      <% @config ||= { key: "value" } %>
      <% @title ||= "Default Title" %>
      <% @items ||= [] %>
    `)
  })

  test("passes for class variable operator assignments", () => {
    expectNoOffenses(dedent`
      <% @@count += 1 %>
    `)
  })

  test("passes for global variable assignments", () => {
    expectNoOffenses(dedent`
      <% $debug = true %>
      <% $locale = "en" %>
    `)
  })

  test("passes for multi-write assignments", () => {
    expectNoOffenses(dedent`
      <% a, b = 1, 2 %>
    `)
  })

  test("passes for constant assignments", () => {
    expectNoOffenses(dedent`
      <% MAX_RETRIES = 3 %>
    `)
  })

  test("passes for constant path assignments", () => {
    expectNoOffenses(dedent`
      <% Config::MAX = 100 %>
    `)
  })

  test("passes for bracket assignment", () => {
    expectNoOffenses(dedent`
      <% @hash[:key] = value %>
      <% @array[0] = value %>
      <% @hash["string_key"] = value %>
    `)
  })

  test("passes for method calls with literal arguments", () => {
    expectNoOffenses(dedent`
      <% render partial: "header" %>
      <% redirect_to "/home" %>
      <% flash[:notice] = "Saved" %>
      <% link_to "Home", root_path %>
    `)
  })

  test("passes for method calls with integer arguments", () => {
    expectNoOffenses(dedent`
      <% sleep 1 %>
      <% @items.insert(0, item) %>
      <% @items.delete_at(2) %>
    `)
  })

  test("passes for method calls with symbol arguments", () => {
    expectNoOffenses(dedent`
      <% content_for :head do %>
        <title>Page Title</title>
      <% end %>
    `)
  })

  test("passes for method calls with hash arguments", () => {
    expectNoOffenses(dedent`
      <% render partial: "header", locals: { title: "Hello" } %>
    `)
  })

  test("passes for method calls with array arguments", () => {
    expectNoOffenses(dedent`
      <% @items.push([1, 2, 3]) %>
    `)
  })

  test("passes for shovel operator with literal", () => {
    expectNoOffenses(dedent`
      <% @items << "new item" %>
      <% @items << 42 %>
      <% @items << :symbol %>
    `)
  })

  test("passes for mutation methods with literal arguments", () => {
    expectNoOffenses(dedent`
      <% @items.push("item") %>
      <% @items.unshift(0) %>
      <% @hash.delete(:key) %>
      <% @items.concat(["a", "b"]) %>
    `)
  })

  test("fails for array literals", () => {
    expectError("Avoid using silent ERB tags for literals. `[:foo, :bar]` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% [:foo, :bar] %>
    `)
  })

  test("fails for false literals", () => {
    expectError("Avoid using silent ERB tags for literals. `false` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% false %>
    `)
  })

  test("fails for float literals", () => {
    expectError("Avoid using silent ERB tags for literals. `3.14` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% 3.14 %>
    `)
  })

  test("fails for hash literals", () => {
    expectError('Avoid using silent ERB tags for literals. `{ key: "value" }` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% { key: "value" } %>
    `)
  })

  test("fails for integer literals", () => {
    expectError("Avoid using silent ERB tags for literals. `42` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% 42 %>
    `)
  })

  test("fails for nil literals", () => {
    expectError("Avoid using silent ERB tags for literals. `nil` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% nil %>
    `)
  })

  test("fails for regex literals", () => {
    expectError("Avoid using silent ERB tags for literals. `/pattern/` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% /pattern/ %>
    `)
  })

  test("fails for string literals", () => {
    expectError('Avoid using silent ERB tags for literals. `"Logged in"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "Logged in" %>
    `)
  })

  test("fails for symbol literals", () => {
    expectError("Avoid using silent ERB tags for literals. `:symbol` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% :symbol %>
    `)
  })

  test("fails for true literals", () => {
    expectError("Avoid using silent ERB tags for literals. `true` is evaluated but never used or output.")

    assertOffenses(dedent`
      <% true %>
    `)
  })

  test("fails for interpolated string literals", () => {
    expectError('Avoid using silent ERB tags for literals. `"Hello #{name}"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "Hello #{name}" %>
    `)
  })

  test("fails for arithmetic on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `10` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% 10 / 1 %>
    `)
  })

  test("fails for string method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `"hello"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "hello".upcase %>
    `)
  })

  test("fails for chained method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `"hello"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "hello".strip.downcase %>
    `)
  })

  test("fails for integer arithmetic expressions", () => {
    expectError('Avoid using silent ERB tags for literals. `1` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% 1 + 2 %>
    `)
  })

  test("fails for float arithmetic expressions", () => {
    expectError('Avoid using silent ERB tags for literals. `3.14` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% 3.14 * 2 %>
    `)
  })

  test("fails for array method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `[1, 2, 3]` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% [1, 2, 3].length %>
    `)
  })

  test("fails for hash method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `{ a: 1 }` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% { a: 1 }.keys %>
    `)
  })

  test("fails for symbol method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `:hello` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% :hello.to_s %>
    `)
  })

  test("fails for nil method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `nil` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% nil.to_s %>
    `)
  })

  test("fails for true method calls on literal receivers", () => {
    expectError('Avoid using silent ERB tags for literals. `true` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% true.to_s %>
    `)
  })

  test("fails for string literals in ternary without assignment", () => {
    expectError('Avoid using silent ERB tags for literals. `"true"` is evaluated but never used or output.')
    expectError('Avoid using silent ERB tags for literals. `"false"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% condition? ? "true" : "false" %>
    `)
  })

  test("fails for boolean literals in ternary without assignment", () => {
    expectError('Avoid using silent ERB tags for literals. `true` is evaluated but never used or output.')
    expectError('Avoid using silent ERB tags for literals. `false` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% condition? ? true : false %>
    `)
  })

  test("passes for return with literal value", () => {
    expectNoOffenses(dedent`
      <% return "" unless versions.length > 1 %>
      <% return nil %>
      <% return 0 %>
      <% return false %>
      <% return [] %>
      <% return "default" %>
    `)
  })

  test("passes for break with literal value", () => {
    expectNoOffenses(dedent`
      <% items.each do |item| %>
        <% break "" %>
        <% break nil %>
        <% break 0 %>
      <% end %>
    `)
  })

  test("passes for next with literal value", () => {
    expectNoOffenses(dedent`
      <% items.each do |item| %>
        <% next "" %>
        <% next nil %>
        <% next 0 %>
      <% end %>
    `)
  })

  test("passes for method calls without literal receiver", () => {
    expectNoOffenses(dedent`
      <% some_method.call %>
      <% helper(arg) %>
      <% foo.bar.baz %>
    `)
  })

  test("passes for method calls with no receiver", () => {
    expectNoOffenses(dedent`
      <% puts "hello" %>
      <% render partial: "header" %>
    `)
  })

  test("passes for literal `when` conditions", () => {
    expectNoOffenses(dedent`
      <% case value
         when "a"
           result = 1
         when 1, :two, /three/
           result = 2
         end %>
    `)
  })

  test("passes for literal `in` patterns", () => {
    expectNoOffenses(dedent`
      <% case value
         in "a"
           result = 1
         in [1, 2]
           result = 2
         in { key: "value" }
           result = 3
         end %>
    `)
  })

  test("passes for a literal `case` subject", () => {
    expectNoOffenses(dedent`
      <% case "a"
         when value
           result = 1
         end %>
    `)
  })

  test("passes for a literal `case`/`in` subject", () => {
    expectNoOffenses(dedent`
      <% case "a"
         in String
           result = 1
         end %>
    `)
  })

  test("fails for unused literals in a `when` body", () => {
    expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% case value
         when "a"
           "dead"
           result = 1
         end %>
    `)
  })

  test("fails for unused literals in an `in` body", () => {
    expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% case value
         in String
           "dead"
           result = 1
         end %>
    `)
  })

  test("fails for unused literals in a `case` `else` branch", () => {
    expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% case value
         when "a"
           result = 1
         else
           "dead"
         end %>
    `)
  })

  test("passes for hash pattern keys in rightward pattern matching", () => {
    expectNoOffenses(dedent`
      <% summary => { diff_count:, coding_import_form_result_id: } %>
      <% summary => { name: String => name, tags: [first, *] } %>
      <% summary in { diff_count: } %>
    `)
  })

  test("fails for a literal value in rightward pattern matching", () => {
    expectError('Avoid using silent ERB tags for literals. `"a"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "a" => { size: } %>
    `)
  })

  test("passes for literal receivers in modifier predicates", () => {
    expectNoOffenses(dedent`
      <% l = "i" unless %w[a b].include?(l) %>
      <% l = "i" if %w[a b].include?(l) %>
      <% l = "i" while %w[a b].include?(l) %>
    `)
  })

  test("passes for literal receivers in block predicates", () => {
    expectNoOffenses(dedent`
      <% if %w[a b].include?(l)
           f = 1
         end %>
      <% unless %w[a b].include?(l)
           f = 1
         end %>
      <% while %w[a b].include?(l)
           f = 1
         end %>
      <% until %w[a b].include?(l)
           f = 1
         end %>
    `)
  })

  test("passes for used literal receivers", () => {
    expectNoOffenses(dedent`
      <% f = %w[a b].include?(l) %>
      <% if %w[a b].include?(l) %><p>x</p><% end %>
    `)
  })

  test("fails for unused literals in conditional branches", () => {
    expectError('Avoid using silent ERB tags for literals. `"if body"` is evaluated but never used or output.')
    expectError('Avoid using silent ERB tags for literals. `"elsif body"` is evaluated but never used or output.')
    expectError('Avoid using silent ERB tags for literals. `"else body"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% if %w[a b].include?(l)
           "if body"
         elsif %w[c d].include?(l)
           "elsif body"
         else
           "else body"
         end %>
    `)
  })

  test("fails for literals in conditional statements", () => {
    expectError('Avoid using silent ERB tags for literals. `"success"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% valid? && "success" %>
    `)
  })

  test("fails for literal in logical OR", () => {
    expectError('Avoid using silent ERB tags for literals. `"fallback"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% valid? || "fallback" %>
    `)
  })

  test("fails for literals in ternary without assignment", () => {
    expectError('Avoid using silent ERB tags for literals. `"yes"` is evaluated but never used or output.')
    expectError('Avoid using silent ERB tags for literals. `"no"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% post.published? ? "yes" : "no" %>
    `)
  })

  test("fails for frozen string literal", () => {
    expectError('Avoid using silent ERB tags for literals. `"hello"` is evaluated but never used or output.')

    assertOffenses(dedent`
      <% "hello".freeze %>
    `)
  })

  test("reports the correct message and location when preceded by a multi-byte character", () => {
    expectError(
      'Avoid using silent ERB tags for literals. `"hello"` is evaluated but never used or output.',
      [2, 3],
    )

    assertOffenses(dedent`
      <%# é %>
      <% "hello".freeze %>
    `)
  })

  describe("block return values", () => {
    const hashError = "Avoid using silent ERB tags for literals. `{count: count}` is evaluated but never used or output."

    test("passes for the last expression of an assigned block", () => {
      expectNoOffenses(dedent`
        <% data = Rails.cache.fetch("key") do %>
          <% count = User.count %>

          <% {count: count} %>
        <% end %>

        <%= data[:count] %>
      `)
    })

    test("passes for the last expression of a brace block", () => {
      expectNoOffenses(dedent`
        <% data = Rails.cache.fetch("key") { %>
          <% {count: count} %>
        <% } %>
      `)
    })

    test("passes for the last expression of a block passed to a chained call", () => {
      expectNoOffenses(dedent`
        <% rows = items.map do |item| %>
          <% [item.name, item.count] %>
        <% end.to_h %>
      `)
    })

    test("passes for the last expression of a lambda", () => {
      expectNoOffenses(dedent`
        <% status = ->(item) do %>
          <% :done %>
        <% end %>
      `)
    })

    test("passes for the last expression of an unassigned block that isn't a known iterator", () => {
      expectNoOffenses(dedent`
        <% Rails.cache.fetch("key") do %>
          <% {count: count} %>
        <% end %>
      `)
    })

    test("passes when the tags of the block are on the same line", () => {
      expectNoOffenses(`<% data = fetch do %><% {count: count} %><% end %>`)
    })

    test("passes for trimmed lines with trailing spaces and CRLF line endings", () => {
      expectNoOffenses("<% data = fetch do %>\r\n  <% {count: count} %>  \r\n  <% end %>\r\n")
    })

    test("passes for trimmed whitespace after multi-byte characters", () => {
      expectNoOffenses(dedent`
        <p>é 🌿</p>
        <% data = fetch do %>
          <% {count: count} %>
        <% end %>
      `)
    })

    test("passes for the last expression followed by a Ruby comment", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %>
          <%
            {count: count} # the cached stats
          %>
        <% end %>
      `)
    })

    test("passes for nested blocks", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %>
          <% rows = items.map do |item| %>
            <% [item.name, item.count] %>
          <% end %>
          <% {rows: rows} %>
        <% end %>
      `)
    })

    test("passes for the last expression before an ensure clause", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
        <% ensure %>
          <% cleanup! %>
        <% end %>
      `)
    })

    test("fails for a literal that isn't last in the block", () => {
      expectError(hashError, [2, 5])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
          <% total = 1 %>
        <% end %>
      `)
    })

    test("fails for a literal before the last statement of the same tag", () => {
      expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

      assertOffenses(dedent`
        <% data = fetch do %>
          <% "dead"; {count: count} %>
        <% end %>
      `)
    })

    test("fails for a literal in the body of a block with an else clause", () => {
      expectError(hashError, [2, 5])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
        <% rescue %>
          <% log! %>
        <% else %>
          <% total = 1 %>
        <% end %>
      `)
    })

    test("fails for a literal after the block", () => {
      expectError(hashError, [4, 3])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% count = 1 %>
        <% end %>
        <% {count: count} %>
      `)
    })

    test("fails when text follows the literal", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
          Text
        <% end %>
      `)
    })

    test("fails when an element follows the literal", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
          <p></p>
        <% end %>
      `)
    })

    test("fails when an output tag follows the literal", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
          <%= count %>
        <% end %>
      `)
    })

    test("fails when a blank line follows the literal", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>

        <% end %>
      `)
    })

    test("fails when a space follows the literal on the same line", () => {
      expectError(hashError)

      assertOffenses(`<% data = fetch do %><% {count: count} %> <% end %>`)
    })

    test("fails when the newline after the literal isn't trimmed", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %><% {count: count} %>
        <% end %>
      `)
    })

    test("fails when the indentation of the closing tag isn't trimmed", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <% {count: count} %>
          <% end %> Text
      `)
    })

    test("fails for a literal nested in an element", () => {
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %>
          <div>
            <% {count: count} %>
          </div>
        <% end %>
      `)
    })

    test("fails for blocks of methods that ignore the block's value", () => {
      expectError("Avoid using silent ERB tags for literals. `{count: item}` is evaluated but never used or output.")
      expectError("Avoid using silent ERB tags for literals. `{index: index}` is evaluated but never used or output.")
      expectError("Avoid using silent ERB tags for literals. `:time` is evaluated but never used or output.")

      assertOffenses(dedent`
        <% items.each do |item| %><% {count: item} %><% end %>
        <% items.each.with_index(1) do |item, index| %><% {index: index} %><% end %>
        <% 3.times do %><% :time %><% end %>
      `)
    })

    test("fails for an assigned call that ignores the block's value", () => {
      expectError("Avoid using silent ERB tags for literals. `{count: item}` is evaluated but never used or output.")

      assertOffenses(dedent`
        <% result = items.each do |item| %>
          <% {count: item} %>
        <% end %>
      `)
    })

    test("passes for with_index on an enumerator that uses the block's value", () => {
      expectNoOffenses(dedent`
        <% rows = items.map.with_index do |item, index| %>
          <% [item, index] %>
        <% end %>
      `)
    })

    test.each([
      "items.map do |item|",
      "items.flat_map do |item|",
      "items.filter_map do |item|",
      "items.to_h do |item|",
      "items.reduce do |memo, item|",
      "items.inject({}) do |memo, item|",
      "items.sort_by do |item|",
      "items.group_by do |item|",
      "items.select do |item|",
      "items.reject do |item|",
      "items.sum do |item|",
      "items.map.with_index do |item, index|",
      "items.map.each_with_index do |item, index|",
      "items.map.each do |item|",
      "items.map.with_index.each_with_index do |item, index|",
      "items.map.each.with_index(1) do |item, index|",
      'Rails.cache.fetch("key") do',
      "custom_helper do",
      "builder.custom_method do |item|",
    ])("passes for the last expression of `%s`", (call) => {
      expectNoOffenses(dedent`
        <% result = ${call} %>
          <% {name: name} %>
        <% end %>

        <% ${call} %>
          <% {name: name} %>
        <% end %>
      `)
    })

    test.each([
      "items.each do |item|",
      "items.each_with_index do |item, index|",
      "items.active.each_with_index do |item, index|",
      "items.each_with_object({}) do |item, memo|",
      "items.each.with_index(1) do |item, index|",
      "items.each.with_index.each do |item|",
      "User.select(:name).each do |user|",
      "3.times do |index|",
      "1.upto(3) do |index|",
      "3.downto(1) do |index|",
      "loop do",
    ])("fails for the last expression of `%s`", (call) => {
      expectError("Avoid using silent ERB tags for literals. `{name: name}` is evaluated but never used or output.", [2, 5])

      assertOffenses(dedent`
        <% ${call} %>
          <% {name: name} %>
        <% end %>
      `)
    })

    test("fails for a literal before the last statement inside a conditional", () => {
      expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

      assertOffenses(dedent`
        <% rows = items.map do |item| %>
          <% if ready?; "dead"; result; end %>
        <% end %>
      `)
    })

    test("fails for a literal in a loop at the end of the block", () => {
      expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')

      assertOffenses(dedent`
        <% rows = items.map do |item| %>
          <% while ready?; "dead"; end %>
        <% end %>
      `)
    })

    test.each([
      "if ready?; [1]; else; [2]; end",
      "[1] unless ready?",
      "case item; when 1; [1]; else; [2]; end",
      "case item; in Integer; [1]; end",
      "begin; [1]; rescue; [2]; end",
      "(prepare; [1])",
      "ready? && [1]",
      "[1, 2].sum",
      "prepare; [1]",
    ])("passes for the value of `%s`", (statement) => {
      expectNoOffenses(dedent`
        <% rows = items.map do |item| %>
          <% ${statement} %>
        <% end %>
      `)
    })

    test("fails when Ruby precedes the closing keyword", () => {
      expectError('Avoid using silent ERB tags for literals. `"dead"` is evaluated but never used or output.')
      expectError('Avoid using silent ERB tags for literals. `"unused"` is evaluated but never used or output.')

      assertOffenses(dedent`
        <% rows = items.map do %><% "dead" %><% value; end %>
        <% rows = fetch do %><% "unused" %><% value; ensure %><% cleanup! %><% end %>
      `)
    })

    test("passes when only comment tags follow the literal", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %><% {count: count} %><%# note %><% end %>
        <% data = fetch do %>
          <% {count: count} %>
          <%# note %>
          <% # another note %>
        <% end %>
      `)
    })

    test("fails when whitespace around a following comment tag is rendered", () => {
      expectError(hashError)
      expectError(hashError)

      assertOffenses(dedent`
        <% data = fetch do %><% {count: count} %> <%# note %><% end %>
        <% data = fetch do %>
          <% {count: count} %>
          <%# note %>

        <% end %>
      `)
    })

    test("fails for a literal that isn't last in a map block", () => {
      expectError("Avoid using silent ERB tags for literals. `{name: item.name}` is evaluated but never used or output.", [2, 5])

      assertOffenses(dedent`
        <% rows = items.map do |item| %>
          <% {name: item.name} %>
          <% [item.name, item.count] %>
        <% end %>
      `)
    })
  })

  describe("control flow values", () => {
    const literalError = (literal: string) => `Avoid using silent ERB tags for literals. \`${literal}\` is evaluated but never used or output.`

    test("passes for the branches of an assigned conditional", () => {
      expectNoOffenses(dedent`
        <% title = if first? %>
          <% "Option A" %>
        <% elsif second? %>
          <% "Option B" %>
        <% else %>
          <% "Option C" %>
        <% end %>
        <% @label ||= unless hidden? %>
          <% "Visible" %>
        <% end %>
      `)
    })

    test("passes for the branches of an assigned case", () => {
      expectNoOffenses(dedent`
        <% data_attrs = case kind %>
        <% when "primary" %>
          <% {action: "click->controller#primary"} %>
        <% when "secondary" %>
          <% {action: "click->controller#secondary"} %>
        <% else %>
          <% {} %>
        <% end %>
        <% size = case item %>
        <% in Integer %>
          <% :number %>
        <% end %>
      `)
    })

    test("passes for the branches of an assigned begin", () => {
      expectNoOffenses(dedent`
        <% value = begin %>
          <% "loaded" %>
        <% rescue KeyError %>
          <% "missing" %>
        <% rescue %>
          <% "failed" %>
        <% ensure %>
          <% cleanup! %>
        <% end %>
      `)
    })

    test("passes for a conditional that is an argument", () => {
      expectNoOffenses(dedent`
        <% options.merge!(if admin? %>
          <% {role: "admin"} %>
        <% end) %>
        <% titles << if admin? %>
          <% "Admin" %>
        <% end %>
      `)
    })

    test("passes for conditionals nested in an assigned conditional", () => {
      expectNoOffenses(dedent`
        <% title = if first? %>
          <% case kind %>
          <% when 1 %>
            <% "Option A" %>
          <% else %>
            <% "Option B" %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for the branches of a conditional at the end of a block", () => {
      expectNoOffenses(dedent`
        <% rows = items.map do |item| %>
          <% if item.name %>
            <% {name: item.name} %>
          <% else %>
            <% {} %>
          <% end %>
        <% end %>
      `)
    })

    test("fails for the branches of a conditional that isn't assigned", () => {
      expectError(literalError('"Option A"'))
      expectError(literalError('"Option B"'))
      expectError(literalError('"Option C"'))

      assertOffenses(dedent`
        <% if first? %>
          <% "Option A" %>
        <% else %>
          <% "Option B" %>
        <% end %>
        <% case kind %>
        <% when 1 %>
          <% "Option C" %>
        <% end %>
      `)
    })

    test("fails for a literal that isn't last in its branch", () => {
      expectError(literalError('"dead"'))

      assertOffenses(dedent`
        <% title = if first? %>
          <% "dead" %>
          <% "Option A" %>
        <% end %>
      `)
    })

    test("fails when text follows the literal in its branch", () => {
      expectError(literalError('"Option A"'))

      assertOffenses(dedent`
        <% title = if first? %>
          <% "Option A" %>
          <b>First</b>
        <% else %>
          <% "Option B" %>
        <% end %>
      `)
    })

    test("fails when text follows a conditional nested in the branch", () => {
      expectError(literalError('"Option A"'))

      assertOffenses(dedent`
        <% title = if first? %>
          <% if second? %>
            <% "Option A" %>
          <% end %>
          Text
        <% end %>
      `)
    })

    test("fails for conditionals in an iteration that ignores the block's value", () => {
      expectError(literalError('"Option A"'))

      assertOffenses(dedent`
        <% rows = items.each do |item| %>
          <% if first? %>
            <% "Option A" %>
          <% end %>
        <% end %>
      `)
    })

    test("fails for the body of an assigned begin with an else clause and for its ensure clause", () => {
      expectError(literalError('"body"'))
      expectError(literalError('"ensure"'))

      assertOffenses(dedent`
        <% value = begin %>
          <% "body" %>
        <% rescue %>
          <% "rescue" %>
        <% else %>
          <% "else" %>
        <% ensure %>
          <% "ensure" %>
        <% end %>
      `)
    })

    test("fails for literals in an assigned loop", () => {
      expectError(literalError('"dead"'))

      assertOffenses(dedent`
        <% result = while running? %>
          <% "dead" %>
        <% end %>
      `)
    })

    test("passes for the return value of a method", () => {
      expectNoOffenses(dedent`
        <%
          def row
            "a"
          end
        %>
      `)
    })

    test("passes for the return value of a method in a block", () => {
      expectNoOffenses(dedent`
        <% helpers.module_eval do def row %>
          <% "a" %>
        <% end end %>
      `)
    })

    test("fails for a literal in a method when text is rendered after it", () => {
      expectError(literalError('"a"'))

      assertOffenses(dedent`
        <% helpers.module_eval do def row %>
          <% "a" %>
          <hr>
        <% end end %>
      `)
    })

    test("fails for a literal in a string interpolation when text is rendered after it", () => {
      expectError(literalError('"a"'))

      assertOffenses(dedent`
        <% label = "#{ %>
          <% "a" %>
          <hr>
        <% }" %>
      `)
    })

    test("fails for the last literal in a class", () => {
      expectError(literalError('"a"'))

      assertOffenses(dedent`
        <%
          class Foo
            "a"
          end
        %>
      `)
    })

    test("fails for the last literal in a module", () => {
      expectError(literalError('"a"'))

      assertOffenses(dedent`
        <%
          module Foo
            "a"
          end
        %>
      `)
    })

    test("fails for the last literal in a singleton class", () => {
      expectError(literalError('"a"'))

      assertOffenses(dedent`
        <%
          class << self
            "a"
          end
        %>
      `)
    })

    test("passes for the last literal in an assigned class", () => {
      expectNoOffenses(dedent`
        <%
          value = class Foo
            "class"
          end
        %>
      `)
    })
  })

  test("passes for default values of method parameters", () => {
    expectNoOffenses(dedent`
      <%
        def nav_link(text, prefix = "", options = {}, active: false, method: :get)
          link_to(text, prefix, options)
        end
      %>
    `)
  })

  test("passes for default values of block and lambda parameters", () => {
    expectNoOffenses(dedent`
      <% items.each do |item, options = {}, active: false| %>
        <%= item %>
      <% end %>
    `)

    expectNoOffenses(dedent`
      <% register ->(item, options = {}, active: false) { item.call(options) } %>
      <% items.each { |item, options = {}, active: false| item.call(options) } %>
    `)
  })

  test("fails for a literal in a method with default parameter values", () => {
    expectError("Avoid using silent ERB tags for literals. `\"dead\"` is evaluated but never used or output.")

    assertOffenses(dedent`
      <%
        def nav_link(options = {})
          "dead"
          options
        end
      %>
    `)
  })
})
