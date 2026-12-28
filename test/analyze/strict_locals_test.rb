# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class StrictLocalsTest < Minitest::Spec
    include SnapshotUtils

    test "empty locals" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: () %>
      HTML
    end

    test "empty locals with whitespace trimming" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: () -%>
      HTML
    end

    test "single required local" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:) %>
      HTML
    end

    test "single required local with whitespace trimming" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:) -%>
      HTML
    end

    test "multiple required locals" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (article:, theme:) %>
      HTML
    end

    test "single optional local with string default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: "Hello, world!") %>
      HTML
    end

    test "single optional local with string default and whitespace trimming" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: "Hello, world!") -%>
      HTML
    end

    test "optional local with symbol default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (theme: :light) %>
      HTML
    end

    test "optional local with boolean default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (admin: false) %>
      HTML
    end

    test "optional local with nil default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user: nil) %>
      HTML
    end

    test "optional local with integer default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (count: 0) %>
      HTML
    end

    test "required and optional locals" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (article:, theme: "light") -%>
      HTML
    end

    test "multiple locals mixed" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user:, admin: false) %>
      HTML
    end

    test "double-splat only" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (**attributes) %>
      HTML
    end

    test "optional local with double-splat" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: "Hello, world!", **attributes) -%>
      HTML
    end

    test "required local with double-splat" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:, **attributes) %>
      HTML
    end

    test "reserved keyword name as local" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (class: "message") %>
      HTML
    end

    test "strict locals at top of partial with content below" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:) -%>
        <%= message %>
      HTML
    end

    test "strict locals not at top of file" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <div class="card">
          <%# locals: (user:) %>
          <%= user.name %>
        </div>
      HTML
    end

    test "regular ERB comment is not transformed" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# This is just a regular comment %>
      HTML
    end

    test "ERB comment that looks similar but is not strict locals" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# local_assigns[:user] %>
      HTML
    end

    test "strict locals comment without option enabled stays an ERBCommentNode" do
      assert_parsed_snapshot(<<~HTML)
        <%# locals: (message:) %>
      HTML
    end

    test "single positional argument produces an error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message) %>
      HTML
    end

    test "multiple positional arguments produce errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user, admin) %>
      HTML
    end

    test "mixed positional and keyword arguments produce error for positional" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user, theme:) %>
      HTML
    end

    test "block argument produces an error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (&block) %>
      HTML
    end

    test "block argument with keyword produces error for block" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:, &block) %>
      HTML
    end

    test "splat argument produces an error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (*args) %>
      HTML
    end

    test "splat argument with keyword produces error for splat" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:, *args) %>
      HTML
    end

    test "unbalanced parentheses produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: %>
      HTML
    end

    test "invalid ruby syntax inside parens produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (!!!) %>
      HTML
    end

    test "missing opening parenthesis produces empty locals" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: message: %>
      HTML
    end

    test "unterminated string default value produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: "Hello, world!) %>
      HTML
    end

    test "missing comma between locals produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message: "Hello" theme: :light) %>
      HTML
    end

    test "positional with assignment produces an error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (name = "World") %>
      HTML
    end

    test "no space between # and locals keyword" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%#locals: (user:) %>
      HTML
    end

    test "expression tag with ruby comment is not transformed" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <% # locals: (user:) %>
      HTML
    end

    test "multiple double-splats produce errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (**attributes, **more) %>
      HTML
    end

    test "two strict locals declarations in the same document" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:) %>
        <%# locals: (user:) %>
      HTML
    end

    test "positional with optional keyword produces error for positional only" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message, something: "else") %>
      HTML
    end

    test "empty locals declaration without parentheses produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: %>
      HTML
    end

    test "trailing comma in parameters produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user:,) %>
      HTML
    end

    test "leading comma in parameters produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (, user:) %>
      HTML
    end

    test "double comma in parameters produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user:,, admin:) %>
      HTML
    end

    test "closing paren inside string default value produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user: ") %>
      HTML
    end

    test "missing opening parenthesis with closing paren produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: user:) %>
      HTML
    end

    test "content after closing paren is silently ignored" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: () extra %>
      HTML
    end

    test "duplicate keyword argument names produce errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user:, user:) %>
      HTML
    end

    test "keyword argument with assignment syntax produces errors" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (user: = "default") %>
      HTML
    end

    test "anonymous double-splat only" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (**) %>
      HTML
    end

    test "required local with anonymous double-splat" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (message:, **) %>
      HTML
    end

    test "anonymous double-splat with forwarding in expression" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (**) %>
        <%= helper(**) %>
      HTML
    end

    test "anonymous double-splat forwarding without strict_locals option suppresses error" do
      assert_parsed_snapshot(<<~HTML)
        <%# locals: (**) %>
        <%= helper(**) %>
      HTML
    end

    test "double-splat forwarding in expression without strict locals declaration keeps error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%= helper(**) %>
      HTML
    end

    test "double-splat forwarding in expression with strict locals disabled suppresses error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: false)
        <%= helper(**) %>
      HTML
    end

    test "named double-splat does not suppress forwarding error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (**attributes) %>
        <%= helper(**) %>
      HTML
    end

    test "splat argument produces error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (*items) %>
      HTML
    end

    test "block argument produces error" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (&callback) %>
      HTML
    end

    test "splat with keyword produces error for splat only" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (*items, title:) %>
      HTML
    end

    test "block with keyword produces error for block only" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (title:, &callback) %>
      HTML
    end

    test "local with multi-byte characters in its name" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (ünïcode:, after:) %>
      HTML
    end

    test "local with a multi-byte character in its default" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: (greeting: "grüß", after: 1) %>
      HTML
    end

    test "missing parentheses with nothing after the prefix and whitespace trimming" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true)
        <%# locals: -%>
      HTML
    end

    test "trailing comma in parameters is valid for ruby_version 4.1" do
      assert_parsed_snapshot(<<~HTML, strict_locals: true, ruby_version: "4.1")
        <%# locals: (user:,) %>
      HTML
    end

    PINNED_TITLE = "<% case @row %><% in {a: ^title} %>x<% end %>"

    test "pinning a declared local in a pattern" do
      result = assert_parsed_snapshot("<%# locals: (title:) %>#{PINNED_TITLE}", strict_locals: true)

      assert_empty result.errors
    end

    test "pinning a declared local without the strict_locals option" do
      result = assert_parsed_snapshot("<%# locals: (title:) %>#{PINNED_TITLE}")

      assert_empty result.errors
    end

    test "pinning a local that is declared at the end of the template" do
      assert_empty Herb.parse("#{PINNED_TITLE}<%# locals: (title:) %>").errors
    end

    test "pinning a local that is declared inside an open tag" do
      assert_empty Herb.parse("<div <%# locals: (title:) %>></div>#{PINNED_TITLE}").errors
    end

    test "pinning a local that is declared as the keyword rest" do
      assert_empty Herb.parse("<%# locals: (**title) %>#{PINNED_TITLE}").errors
    end

    test "pinning a local that is assigned in another default" do
      assert_empty Herb.parse("<%# locals: (other: (title = 1)) %>#{PINNED_TITLE}").errors
    end

    test "pinning a declared local with multi-byte characters in its name" do
      assert_empty Herb.parse("<%# locals: (ünïcode:) %><% case @row %><% in {a: ^ünïcode} %>x<% end %>").errors
    end

    test "pinning a local that is not declared" do
      assert_parsed_snapshot("<%# locals: (other:) %>#{PINNED_TITLE}", strict_locals: true)
    end

    test "pinning a local that is not declared without the strict_locals option" do
      assert_parsed_snapshot("<%# locals: (other:) %>#{PINNED_TITLE}")
    end

    test "pinning a local that only a second declaration names" do
      messages = Herb.parse("<%# locals: (other:) %><%# locals: (title:) %>#{PINNED_TITLE}").errors.map(&:message)

      assert_equal ["no_local_variable: title: no such local variable"], messages
    end

    test "a declared local is a local read in the prism program and the prism nodes" do
      assert_parsed_snapshot("<%# locals: (title:) %><%= title %><%= title.size %><%= other %>", strict_locals: true, prism_program: true, prism_nodes: true)
    end
  end
end
