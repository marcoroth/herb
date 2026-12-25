import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBNoSilentStatementRule } from "../../src/rules/erb-no-silent-statement.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoSilentStatementRule)

describe("ERBNoSilentStatementRule", () => {
  test("should not report for output tags", () => {
    expectNoOffenses(dedent`
      <div>
        <%= title %>
        <%= render "partial" %>
        <%== raw_html %>
      </div>
    `)
  })

  test("should not report for local variable assignments", () => {
    expectNoOffenses(dedent`
      <div>
        <% x = 1 %>
        <% name = "hello" %>
      </div>
    `)
  })

  test("should not report for instance variable assignments", () => {
    expectNoOffenses(dedent`
      <div>
        <% @title = "Hello" %>
      </div>
    `)
  })

  test("should not report for or-assignment operators", () => {
    expectNoOffenses(dedent`
      <div>
        <% x ||= default_value %>
        <% @count ||= 0 %>
      </div>
    `)
  })

  test("should not report for and-assignment operators", () => {
    expectNoOffenses(dedent`
      <div>
        <% x &&= other_value %>
      </div>
    `)
  })

  test("should not report for operator assignments", () => {
    expectNoOffenses(dedent`
      <div>
        <% x += 1 %>
        <% @count -= 1 %>
      </div>
    `)
  })

  test("should not report for control flow statements", () => {
    expectNoOffenses(dedent`
      <% if user.admin? %>
        Admin tools
      <% end %>

      <% unless user.banned? %>
        Content
      <% end %>

      <% user.posts.each do |post| %>
        <p><%= post.title %></p>
      <% end %>
    `)
  })

  test("should not report for control-flow keywords", () => {
    expectNoOffenses(dedent`
      <% (1..10).each do |num| %>
        <% next if num == 3 %>
        <% next %>
        <% break if num == 8 %>
        <% break %>
        <% redo %>
        <% raise 'boom' if num == 9 %>
        <% raise 'boom' %>
        <%= num %>
      <% end %>
    `)
  })

  test("should not report for control-flow keywords in unless modifier form", () => {
    expectNoOffenses(dedent`
      <% (1..10).each do |num| %>
        <% next unless num.odd? %>
        <% break unless num < 8 %>
      <% end %>
    `)
  })

  test("should not report for content_for and provide side-effect helpers", () => {
    expectNoOffenses(dedent`
      <% content_for(:title, 'Dashboard') %>
      <% provide(:title, 'Dashboard') %>
      <% content_for :title, 'Dashboard' if show_title? %>
    `)
  })

  test("should still report for method calls guarded by a modifier", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `some_method if condition` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <div>
        <% some_method if condition %>
      </div>
    `)
  })

  test("should not report for slot setters on a render block argument", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card.with_header { "Header" } %>
        <% card.with_title("Title") %>
        <% card.with_footer { "Footer" } if show_footer? %>
        <% card.with_body do %>
          Body
        <% end %>
      <% end %>
    `)
  })

  test("should retain the render block argument inside nested blocks", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each do |item| %>
          <% card.with_item(item) %>
        <% end %>
        <%= render CardComponent.new do |card| %>
          <% card.with_header { "Inner" } %>
        <% end %>
        <% card.with_header { "Outer" } %>
      <% end %>
    `)
  })

  test.each([
    'other.with_header { "Header" }',
    'card.header',
    'card.child.with_header { "Header" }',
    'card().with_header { "Header" }',
    'card(1).with_header { "Header" }',
    'with_header { "Header" }',
  ])("should still report unrelated calls inside render: %s", statement => {
    expectWarning(
      `Avoid using silent ERB tags for statements. Move \`${statement}\` to a controller, helper, or presenter.`,
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% ${statement} %>
      <% end %>
    `)
  })

  test("should report for slot-like calls outside a render block", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 3 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
      <% end %>
      <% card.with_header { "Header" } %>
    `)
  })

  test.each(["cards.each", "other.render"])("should report for slot-like calls in a non-render block: %s", call => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <%= ${call} do |card| %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should report when a nested block shadows the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each do |card| %>
          <% card.with_header { "Header" } %>
        <% end %>
        <% card.with_header { "Outer" } %>
      <% end %>
    `)
  })

  test("should not report for slot setters on a slot setter block argument", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card.with_header do |header| %>
          <% header.with_title("Title") %>
        <% end %>
      <% end %>
    `)
  })

  test("should report for slot setters on a slot setter block argument outside a render block", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `header.with_title("Title")` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <%= other.with_header do |header| %>
        <% header.with_title("Title") %>
      <% end %>
    `)
  })

  test.each(["helpers.render", "view_context.render"])("should not report for slot setters on a %s block argument", call => {
    expectNoOffenses(dedent`
      <%= ${call} CardComponent.new do |card| %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test.each([
    ["a local assignment", "<% card = build_card %>"],
    ["a multiple assignment", "<% card, other = build_cards %>"],
  ])("should report after the render block argument is reassigned by %s", (_description, assignment) => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        ${assignment}
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test.each([
    ["a nested multiple assignment", "<% (card, other), extra = values %>"],
    ["an output tag", "<%= card = build_card %>"],
    ["a nested assignment", "<% other = (card = build_card) %>"],
  ])("should report after the render block argument is reassigned in %s", (_description, assignment) => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        ${assignment}
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test.each([
    ["an if condition", "<% if card = other %>"],
    ["a while condition", "<% while card = next_card %>"],
    ["a block call argument", "<% items(card = other).each do |item| %>"],
  ])("should report after the render block argument is reassigned in %s", (_description, header) => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        ${header}
          <% card.with_header { "Header" } %>
        <% end %>
      <% end %>
    `)
  })

  test.each(["items.each do", "for item in items"])("should keep the render block argument before a later header reassigns it in %s", header => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% ${header} %>
          <% card.with_header { "Header" } %>
          <% if card = other %>
          <% end %>
        <% end %>
      <% end %>
    `)
  })

  test("should report after an assigned block call reassigns the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_footer { "Footer" }` to a controller, helper, or presenter.',
      { line: 5, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card = capture do %>
          <% card.with_header { "Header" } %>
        <% end %>
        <% card.with_footer { "Footer" } %>
      <% end %>
    `)
  })

  test("should report after the render block argument is reassigned inside an assigned block", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_footer { "Footer" }` to a controller, helper, or presenter.',
      { line: 5, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% saved = capture do %>
          <% card = other %>
        <% end %>
        <% card.with_footer { "Footer" } %>
      <% end %>
    `)
  })

  test.each([
    ["an elsif condition", "<% if first? %>", "<% elsif card = other %>"],
    ["a when condition", "<% case value %><% when 1 %>", "<% when (card = other) %>"],
    ["an in pattern", "<% case value %><% in 1 %>", "<% in [card] %>"],
    ["an in guard", "<% case value %><% in 1 %>", "<% in 2 if (card = other) %>"],
    ["a rescue reference", "<% begin %>", "<% rescue => card %>"],
  ])("should report after the render block argument is reassigned in %s", (_description, opening, branch) => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_footer { "Footer" }` to a controller, helper, or presenter.',
      { line: 5, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        ${opening}
          <% card.with_header { "Header" } %>
        ${branch}
          <% card.with_footer { "Footer" } %>
        <% end %>
      <% end %>
    `)
  })

  test("should keep the render block argument when a brace block assigns its own parameter", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `items.each { |card| card = build_card }` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each { |card| card = build_card } %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should report after the render block argument is reassigned behind a modifier", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card = build_card if replace?` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card = build_card if replace? %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should report after the render block argument is reassigned inside a nested block", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 5, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each do %>
          <% card = build_card %>
        <% end %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should report after a for loop reassigns the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 4, column: 5 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% for card in cards %>
        <% end %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should keep the render block argument when a nested block parameter is reassigned", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each do |card| %>
          <% card = build_card %>
        <% end %>
        <% card.with_header { "Header" } %>
      <% end %>
    `)
  })

  test("should report when a for loop with a splat target shadows the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% for item, *rest, card in rows %>
          <% card.with_header { "Header" } %>
        <% end %>
      <% end %>
    `)
  })

  test("should report when a for loop shadows the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% for card in cards %>
          <% card.with_header { "Header" } %>
        <% end %>
      <% end %>
    `)
  })

  test("should report when a block-local variable shadows the render block argument", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `card.with_header { "Header" }` to a controller, helper, or presenter.',
      { line: 3, column: 7 },
    )

    assertOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% items.each do |item; card| %>
          <% card.with_header { "Header" } %>
        <% end %>
      <% end %>
    `)
  })

  test("should report for method calls", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `some_method` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <div>
        <% some_method %>
      </div>
    `)
  })

  test("should report for method calls with arguments", () => {
    expectWarning(
      'Avoid using silent ERB tags for statements. Move `helper_call(arg)` to a controller, helper, or presenter.',
      { line: 2, column: 5 },
    )

    assertOffenses(dedent`
      <div>
        <% helper_call(arg) %>
      </div>
    `)
  })

  test("should not report for constant assignments", () => {
    expectNoOffenses(dedent`
      <div>
        <% CONSTANT = "value" %>
      </div>
    `)
  })

  test("should not report for multi-assignment", () => {
    expectNoOffenses(dedent`
      <div>
        <% a, b = 1, 2 %>
      </div>
    `)
  })
})
