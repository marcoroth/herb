# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class BlockTest < Minitest::Spec
    include SnapshotUtils

    test "single line block" do
      assert_parsed_snapshot(<<~HTML)
        <% numbers.map { |number| number * 2 } %>
      HTML
    end

    test "block" do
      assert_parsed_snapshot(<<~HTML)
        <% block do %>
          Content
        <% end %>
      HTML
    end

    test "block with curlies" do
      assert_parsed_snapshot(<<~HTML)
        <% block { %>
          Content
        <% } %>
      HTML
    end

    test "block wrapped in element" do
      assert_parsed_snapshot(<<~HTML)
        <h1>
          <% block do %>
            Content
          <% end %>
        </h1>
      HTML
    end

    test "each block" do
      assert_parsed_snapshot(<<~HTML)
        <% [1, 2, 3].each do |item| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "each_with_index block" do
      assert_parsed_snapshot(<<~HTML)
        <% [1, 2, 3].each_with_index do |item, index| %>
          <%= item %>
          <%= index %>
        <% end %>
      HTML
    end

    test "times block" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do |i| %>
          <%= i %>
        <% end %>
      HTML
    end

    test "upto block" do
      assert_parsed_snapshot(<<~HTML)
        <% 1.upto(5) do |i| %>
          <%= i %>
        <% end %>
      HTML
    end

    test "step block" do
      assert_parsed_snapshot(<<~HTML)
        <% 1.step(5, 2) do |i| %>
          <%= i %>
        <% end %>
      HTML
    end

    test "loop block" do
      assert_parsed_snapshot(<<~HTML)
        <% loop do %>
          loop
        <% end %>
      HTML
    end

    test "nested blocks" do
      assert_parsed_snapshot(<<~HTML)
        <% block do %>
          Level 1

          <% block do %>
            Level 2
          <% end %>
        <% end %>
      HTML
    end

    test "output block with nested if in arguments" do
      assert_parsed_snapshot(<<~HTML)
        <%= link_to(some_url, class: ("some-class" if some_condition)) do %>
          Click me
        <% end %>
      HTML
    end

    test "output block with complex nested if in arguments" do
      assert_parsed_snapshot(<<~HTML)
        <%= form_builder.fieldset(
          "foo",
          :foo,
          required: true,
          hint:
            if some_condition?
              "foo"
            else
              "bar"
            end
        ) do %>
            <%# ... %>
        <% end %>
      HTML
    end

    test "output block with ternary in arguments" do
      assert_parsed_snapshot(<<~HTML)
        <%= button_to(path, class: active? ? "active" : "inactive") do %>
          Button text
        <% end %>
      HTML
    end

    test "non-output block with nested if in arguments" do
      assert_parsed_snapshot(<<~HTML)
        <% link_to(some_url, class: ("some-class" if some_condition)) do %>
          Click me
        <% end %>
      HTML
    end

    test "block with multiple nested control structures" do
      assert_parsed_snapshot(<<~HTML)
        <%= items.select { |item| item.valid? }.map do |item| %>
          <div class="<%= item.active? ? 'active' : 'inactive' %>">
            <%= item.name %>
          </div>
        <% end %>
      HTML
    end

    test "output block with nested if and empty body" do
      assert_parsed_snapshot(<<~HTML)
        <%= link_to(some_url, class: ("some-class" if some_condition)) do %>

        <% end %>
      HTML
    end

    test "yield with conditional expression" do
      assert_parsed_snapshot(<<~HTML)
        <%= yield(:header) if content_for?(:header) %>
      HTML
    end

    test "unclosed brace block should error" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each { |item| %>
          <%= item %>
        <% } %>
      HTML
    end

    test "unclosed brace block with end should error" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each { |item| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "closed brace block in single tag is not a block" do
      assert_parsed_snapshot(<<~HTML)
        <% items.map { |item| item.name } %>
      HTML
    end

    test "do/end block works as expected" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |item| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "closed brace block with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% content = capture { yield } if block_given? %>
      HTML
    end

    # https://github.com/marcoroth/herb/issues/1037
    test "yield with fallback block" do
      assert_parsed_snapshot(<<~HTML)
        <%= yield(:sidebar).presence || capture do %>
          default sidebar
        <% end %>
      HTML
    end

    test "stabby lambda with do block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = -> do %>
          Content
        <% end %>
      HTML
    end

    test "stabby lambda with do block and params" do
      assert_parsed_snapshot(<<~HTML)
        <% content = ->(x) do %>
          Content
        <% end %>
      HTML
    end

    test "lambda keyword with do block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda do %>
          Content
        <% end %>
      HTML
    end

    test "lambda keyword with do block and params" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda do |x| %>
          Content
        <% end %>
      HTML
    end

    test "inline stabby lambda with do/end in single tag" do
      assert_parsed_snapshot(<<~HTML)
        <% content = -> do; end %>
      HTML
    end

    test "inline lambda keyword with do/end in single tag" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda do; end %>
      HTML
    end

    test "stabby lambda with brace block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = -> { %>
          Content
        <% } %>
      HTML
    end

    test "lambda keyword with brace block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda { %>
          Content
        <% } %>
      HTML
    end

    test "unclosed stabby lambda with do block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = -> do %>
          Content
      HTML
    end

    test "unclosed stabby lambda with brace block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = -> { %>
          Content
      HTML
    end

    test "unclosed lambda keyword with do block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda do %>
          Content
      HTML
    end

    test "unclosed lambda keyword with brace block" do
      assert_parsed_snapshot(<<~HTML)
        <% content = lambda { %>
          Content
      HTML
    end

    test "block with rescue" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% rescue %>
          <%= "error" %>
        <% end %>
      HTML
    end

    test "block with ensure" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% ensure %>
          <%= "cleanup" %>
        <% end %>
      HTML
    end

    test "block with rescue and else" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% rescue %>
          <%= "error" %>
        <% else %>
          <%= "no error" %>
        <% end %>
      HTML
    end

    test "block with rescue and ensure" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% rescue %>
          <%= "error" %>
        <% ensure %>
          <%= "cleanup" %>
        <% end %>
      HTML
    end

    test "block with rescue, else, and ensure" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% rescue %>
          <%= "error" %>
        <% else %>
          <%= "no error" %>
        <% ensure %>
          <%= "cleanup" %>
        <% end %>
      HTML
    end

    test "block with multiple rescues" do
      assert_parsed_snapshot(<<~HTML)
        <% 5.times do %>
          <%= "foo" %>
        <% rescue StandardError %>
          <%= "standard error" %>
        <% rescue ArgumentError %>
          <%= "argument error" %>
        <% end %>
      HTML
    end

    test "block with rescue wrapped in element" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <% items.each do |item| %>
            <%= item %>
          <% rescue %>
            <span>Error</span>
          <% end %>
        </div>
      HTML
    end

    test "block with optional argument" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |item = nil| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "block with rest argument" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |*items| %>
          <%= items %>
        <% end %>
      HTML
    end

    test "block with keyword rest argument" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |**options| %>
          <%= options %>
        <% end %>
      HTML
    end

    test "block with block parameter argument" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |&callback| %>
          <%= callback %>
        <% end %>
      HTML
    end

    test "block with mixed arguments" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |item, *rest, **opts, &blk| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "block with required keyword argument" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |name:| %>
          <%= name %>
        <% end %>
      HTML
    end

    test "block with optional keyword argument with default" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |title: "hello"| %>
          <%= title %>
        <% end %>
      HTML
    end

    test "block with mixed positional and keyword arguments" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |item, name:, title: "default"| %>
          <%= item %>
        <% end %>
      HTML
    end

    test "block with duplicate positional and keyword argument name" do
      assert_parsed_snapshot(<<~HTML)
        <% block do |name, name:| %>
          <%= name %>
        <% end %>
      HTML
    end

    # https://github.com/marcoroth/herb/issues/1770
    test "closed do/end block with yield in single tag" do
      assert_parsed_snapshot(<<~HTML)
        <%
          meth do
            yield
          end
        %>
      HTML
    end

    test "block with destructured block arguments" do
      assert_parsed_snapshot(<<~HTML)
        <% @pairs.each do |(key, value)| %>
          <%= key %>: <%= value %>
        <% end %>
      HTML
    end

    test "block with post-rest block argument" do
      assert_parsed_snapshot(<<~HTML)
        <% @rows.each do |first, *middle, last| %>
          <%= first %><%= middle %><%= last %>
        <% end %>
      HTML
    end

    test "block rescue clause transforms conditional elements" do
      assert_parsed_snapshot(<<~HTML)
        <%= capture do %>
          content
        <% rescue %>
          <% if wrap? %>
            <div class="wrapper">
          <% end %>
            fallback
          <% if wrap? %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "block else clause transforms conditional open tags" do
      assert_parsed_snapshot(<<~HTML)
        <%= capture do %>
          content
        <% rescue %>
          failed
        <% else %>
          <% if active? %>
            <div class="active">
          <% else %>
            <div class="inactive">
          <% end %>
            done
          </div>
        <% end %>
      HTML
    end

    test "block with control flow in ensure clause" do
      assert_parsed_snapshot(<<~HTML)
        <%= capture do %>
          content
        <% ensure %>
          <% if a? %>
            x
          <% end %>
        <% end %>
      HTML
    end

    test "block with rescue after ensure clause" do
      assert_parsed_snapshot(<<~HTML)
        <%= capture do %>
          content
        <% ensure %>
          cleanup
        <% rescue %>
          failed
        <% end %>
      HTML
    end

    test "stabby lambda with several parameter kinds" do
      assert_parsed_snapshot(<<~HTML)
        <% callback = ->(item, size = 1, *rest, label:, &block) do %>
          Content
        <% end %>
      HTML
    end

    test "stabby lambda with a brace block and params" do
      assert_parsed_snapshot(<<~HTML)
        <% callback = ->(item) { %>
          Content
        <% } %>
      HTML
    end

    test "stabby lambda with params as an argument" do
      assert_parsed_snapshot(<<~HTML)
        <%= render_list(items, ->(item) do %>
          Content
        <% end) %>
      HTML
    end
  end
end
