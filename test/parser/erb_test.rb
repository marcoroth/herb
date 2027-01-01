# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class ERBTest < Minitest::Spec
    include SnapshotUtils

    test "interpolate on top level" do
      assert_parsed_snapshot(%(<%= hello %>))
    end

    test "interpolate in element body" do
      assert_parsed_snapshot(%(<h1><%= hello %></h1>))
    end

    test "interpolate in element body followed by text content" do
      assert_parsed_snapshot(%(<h1><%= Hello %> World</h1>))
    end

    test "interpolate in element body after text content" do
      assert_parsed_snapshot(%(<h1>Hello <%= World %></h1>))
    end

    test "interpolate in element body surrounded by text content" do
      assert_parsed_snapshot(%(<h1>Hello <%= World %> Hello</h1>))
    end

    test "interpolate inside tag" do
      assert_parsed_snapshot(%(<h1 <%= "id=test" %>></h1>))
    end

    test "interpolate inside attribute value" do
      assert_parsed_snapshot(%(<h1 id="<%= "test" %>"></h1>))
    end

    test "interpolate after attribute name" do
      assert_parsed_snapshot(%(<h1 id=<%= "test" %>></h1>))
    end

    test "attribute name from erb" do
      assert_parsed_snapshot(%(<img <%= key %>="true">))
    end

    test "attribute name with erb interpolation" do
      assert_parsed_snapshot(%(<img data-<%= key %>-name="example">))
    end

    test "attribute name with erb interpolation after" do
      assert_parsed_snapshot(%(<img data-<%= key %>="example">))
    end

    test "attribute name with erb interpolation before" do
      assert_parsed_snapshot(%(<img <%= key %>-value="example">))
    end

    test "interpolate inside attribute value with static content before" do
      assert_parsed_snapshot(%(<h1 class="text-white <%= "bg-black" %>"></h1>))
    end

    test "interpolate inside attribute value with static content after" do
      assert_parsed_snapshot(%(<h1 class="<%= "bg-black" %> text-white"></h1>))
    end

    test "interpolate inside attribute value with static content around" do
      assert_parsed_snapshot(%(<h1 class="text-white <%= "bg-black" %> title"></h1>))
    end

    test "interpolate inside comment" do
      assert_parsed_snapshot(%(<!-- <%= "Comment" %> -->))
    end

    test "conditional tags" do
      assert_parsed_snapshot(%(<div><% if bold? %><b><%= title %></b><% else %><b><%= title %></b><% end %></div>))
    end

    test "conditional attributes" do
      assert_parsed_snapshot(%(<div <% if odd? %> data-odd=true <% else %> data-odd=false <% end %>></div>))
    end

    test "comment" do
      assert_parsed_snapshot(%(<%# comment with a single qutote(') and double quote (") %>))
    end

    test "multi-line comment" do
      assert_parsed_snapshot(<<~HTML)
        <%#
          comment
        %>
      HTML
    end

    test "multi-line comment with Ruby keyword" do
      assert_parsed_snapshot(<<~HTML)
        <%#
          end
        %>
      HTML
    end

    test "erb output wrapped in double quotes" do
      assert_parsed_snapshot(<<~HTML)
        "<%= value %>"
      HTML
    end

    test "erb output wrapped in single quotes" do
      assert_parsed_snapshot(<<~HTML)
        '<%= value %>'
      HTML
    end

    test "erb output wrapped in double quotes inside if" do
      assert_parsed_snapshot(<<~HTML)
        <% if true %>
          "<%= value %>"
        <% end %>
      HTML
    end

    test "erb output wrapped in single quotes inside if" do
      assert_parsed_snapshot(<<~HTML)
        <% if true %>
          '<%= value %>'
        <% end %>
      HTML
    end

    test "multi-line erb content" do
      assert_parsed_snapshot(<<~HTML)
        <%=
          hello
        %>
      HTML
    end

    test "multi-line erb content with complex ruby" do
      assert_parsed_snapshot(<<~HTML)
        <%=
          if condition
            "value1"
          else
            "value2"
          end
        %>
      HTML
    end

    test "multi-line erb silent tag" do
      assert_parsed_snapshot(<<~HTML)
        <%
          x = 1
          y = 2
        %>
      HTML
    end

    test "multi-line erb comment" do
      assert_parsed_snapshot(<<~HTML)
        <%#
          This is a comment
          across multiple lines
        %>
      HTML
    end

    test "erb comment with equals sign" do
      assert_parsed_snapshot(%(<%#= link_to "New watch list", new_watch_list_path, class: "btn btn-ghost" %>))
    end

    test "erb comment with equals sign without spaces" do
      assert_parsed_snapshot(%(<%#=link_to "New watch list", new_watch_list_path, class: "btn btn-ghost"%>))
    end

    test "multi-line erb comment with equals sign" do
      assert_parsed_snapshot(<<~HTML)
        <%#=
          link_to "New watch list",
          new_watch_list_path,
          class: "btn btn-ghost"
        %>
      HTML
    end

    test "erb output with =%> close tag" do
      assert_parsed_snapshot(%(<%= "hello" =%>))
    end

    test "erb if with =%> close tag" do
      assert_parsed_snapshot(<<~HTML)
        <% if true =%>
          <p>Content</p>
        <% end =%>
      HTML
    end

    test "erb if-elsif-else with =%> close tag" do
      assert_parsed_snapshot(<<~HTML)
        <% if condition =%>
          <p>True</p>
        <% elsif other =%>
          <p>Other</p>
        <% else =%>
          <p>False</p>
        <% end =%>
      HTML
    end

    test "unterminated erb missing closing %>" do
      assert_parsed_snapshot(%(<% if true))
    end

    test "unterminated erb missing closing >" do
      assert_parsed_snapshot(%(<% if true %))
    end

    test "erb tag followed by literal closing delimiter" do
      assert_parsed_snapshot(%(<% content %> %>))
    end

    test "incomplete erb tag" do
      assert_parsed_snapshot(%(<%= 1 + %>))
    end

    test "if without condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if %>
        <% end %>
      HTML
    end

    test "inline ruby comment on same line" do
      assert_parsed_snapshot(%(<% if true %><% # Comment here %><% end %>))
    end

    test "inline ruby comment with newline" do
      assert_parsed_snapshot(<<~HTML)
        <% if true %><% # Comment here %>
        <% end %>
      HTML
    end

    test "inline ruby comment between code" do
      assert_parsed_snapshot(%(<% if true %><% # Comment here %><%= hello %><% end %>))
    end

    test "inline ruby comment before and between code" do
      assert_parsed_snapshot(%(<% # Comment here %><% if true %><% # Comment here %><%= hello %><% end %>))
    end

    test "inline ruby comment with spaces" do
      assert_parsed_snapshot(%(<%  # Comment %> <% code %>))
    end

    test "inline ruby comment multiline" do
      assert_parsed_snapshot(<<~HTML)
        <% # Comment
        more %> <% code %>
      HTML
    end

    test "if/then/else with trimming and nested output tags (real-world RDoc example)" do
      assert_parsed_snapshot(<<~'HTML')
        <%- if @options.main_page and main_page = @files.find { |f| f.full_name == @options.main_page } then %>
          <meta name="description" content="<%= h "#{@title}: #{excerpt(main_page.comment)}" %>">
        <%- else %>
          <meta name="description" content="Documentation for <%= h @title %>">
        <%- end %>
      HTML
    end

    test "if/elsif with block syntax in condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if value %>

        <% elsif items.any? { |item| item.true? } %>

        <% end %>
      HTML
    end

    test "if/elsif with symbol to proc in condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if value %>

        <% elsif items.any?(&:true?) %>

        <% end %>
      HTML
    end

    test "if/elsif/else with multiple block conditions and output (real-world form errors)" do
      assert_parsed_snapshot(<<~HTML)
        <% if f.object.errors.any? { |e| e.type == :blank } %>
          Name is required.
        <% elsif f.object.errors.any? { |e| e.type == :taken } %>
          Coffee bag with this name and roast date already exists on this roaster.
        <% else %>
          <%= f.object.errors.first.message %>
        <% end %>
      HTML
    end

    test "if/elsif/else with assignment and block in condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if something = @some.find { |t| t.id == 1 } %>
        <% elsif other_condition %>
        <% else %>
        <% end %>
      HTML
    end

    test "hash with trailing key across tags" do
      assert_parsed_snapshot(<<~HTML)
        <%= render "form", f: %>
        <%= f.input :name %>
      HTML
    end

    test "single hash with trailing key in div" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <%= render "something", thing: %>
        </div>
      HTML
    end

    test "multiple hash with trailing key in div" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
        </div>
      HTML
    end

    test "many hash with trailing key in div" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
          <%= render "something", thing: %>
        </div>
      HTML
    end

    test "hash shorthand in parentheses across tags" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <%= something(thing:) %>
          <%= something(thing:) %>
        </div>
      HTML
    end

    test "complex form with trailing hash keys" do
      assert_parsed_snapshot(<<~HTML)
        <%= form_with url:, model: custom_field, scope: :custom_field, data: {turbo_frame: :_top}, class: "my-2" do |form| %>
          <%= form.hidden_field :type, value: custom_field.type %>
          <%= form.input :name %>
          <%= form.check_box :required %>
          <%= form.check_box :nullable %>

          <%= component "custom_field_forms/\#{custom_field.model_name.element.underscore}", form: %>

          <div class="flex justify-end mt-4 space-x-4">
            <%= component :link, path: custom_fields_path, variant: :button, data: {turbo_frame: :_top} do %>
              <%= t("buttons.back") %>
            <% end %>

            <%= component :button, state: :primary do %>
              <%= button_text %>
            <% end %>
          </div>
        <% end %>
      HTML
    end

    test "heredoc in code tag" do
      assert_parsed_snapshot(<<~HTML)
        <%
          text = <<~TEXT
            Hello, world!
          TEXT
        %>
      HTML
    end

    test "heredoc in output tag" do
      assert_parsed_snapshot(<<~HTML)
        <%= method_call <<~GRAPHQL, variables
          query {
            field
          }
        GRAPHQL
        %>
      HTML
    end

    test "ERB delimiter inside a single quoted Ruby string" do
      assert_parsed_snapshot(%(<% x = '<%' %><%= x %>))
    end

    test "ERB delimiter inside a double quoted Ruby string" do
      assert_parsed_snapshot(%(<% x = "<%" %><%= x %>))
    end

    test "ERB delimiter inside a Ruby string in an output tag" do
      assert_parsed_snapshot(%(<%= '<%' %>))
    end

    test "unterminated if tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% if admin?\n<%= name %>")
    end

    test "unterminated unless tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% unless admin?\n<%= name %>")
    end

    test "unterminated case tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% case status\n<%= name %>")
    end

    test "unterminated while tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% while pending?\n<%= name %>")
    end

    test "unterminated until tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% until done?\n<%= name %>")
    end

    test "unterminated for tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% for user in users\n<%= name %>")
    end

    test "unterminated begin tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% begin\n<%= name %>")
    end

    test "unterminated block tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% users.each do |user|\n<%= user %>")
    end

    test "unterminated nested if tag followed by a nested ERB tag" do
      assert_parsed_snapshot("<% if a %><% if b\n<%= c %>")
    end

    test "trailing comment in an output tag before a same-line end tag" do
      assert_parsed_snapshot("<% if a %><%= b # comment %><% end %>")
    end

    test "trailing comment in an opening control flow tag before a same-line end tag" do
      assert_parsed_snapshot("<% if a # comment %><% end %>")
    end

    test "trailing comment in a block tag before a same-line end tag" do
      assert_parsed_snapshot("<% items.each do |item| # comment %><%= item %><% end %>")
    end

    test "trailing comment with non-ASCII characters before a same-line end tag" do
      assert_parsed_snapshot("<% if a %><%= b # héllo 😀 %><% end %>")
    end

    test "syntax error after a same-line trailing comment keeps its location" do
      assert_parsed_snapshot("<%= a # comment %><%= b + %>")
    end

    test "hash inside a string before a same-line end tag is not a comment" do
      assert_parsed_snapshot(%(<% if a %><%= "b # c" %><% end %>))
    end

    test "incomplete multi-line erb tag points at the operator" do
      assert_parsed_snapshot("<p>ü</p><%=\n  1 +\n%>")
    end

    test "incomplete erb tag after a multibyte character points at the operator" do
      assert_parsed_snapshot(%(<%= "ü" + %>))
    end

    test "incomplete erb tag after a CRLF line ending points at the operator" do
      assert_parsed_snapshot("<%=\r\n  1 + %>")
    end

    test "unclosed call before a newline points at the closing tag" do
      assert_parsed_snapshot("<%= foo(1,\n%>")
    end

    test "unclosed call after a CRLF line ending points at the closing tag" do
      assert_parsed_snapshot("<%=\r\nfoo(1, %>")
    end

    test "ruby error after CRLF line endings in HTML counts each line once" do
      assert_parsed_snapshot("<p>\r\n</p>\r\n<%= foo) %>")
    end

    test "incomplete erb tag after multibyte characters on the same line keeps its error" do
      assert_parsed_snapshot("<p>日本語日本語</p><%= 1 + %>")
    end

    test "unclosed call after multibyte characters on the same line keeps its error" do
      assert_parsed_snapshot("<p>日本語日本語</p><%= foo(1, %>")
    end

    test "unclosed call after a lone carriage return points at the closing tag" do
      assert_parsed_snapshot("a\r<%= foo(1, %>")
    end

    test "ruby error after mixed lone carriage returns and CRLF in HTML points at the operator" do
      assert_parsed_snapshot("<p>\r</p>\r\n\r<%= 1 + %>")
    end

    test "Ruby syntax errors after non-ASCII characters" do
      assert_parsed_snapshot(<<~HTML)
        <p>é</p><% if ("é" %>
          A
        <% end %>

        <p>😀</p><% if ("😀" %>
          B
        <% end %>
      HTML
    end

    test "then keyword after non-ASCII characters" do
      assert_parsed_snapshot(%(<% if "éééé" then %>x<% end %>))
    end

    test "syntax error after non-ASCII characters" do
      assert_parsed_snapshot(%[<%= "éééé" + ) %>])
    end
  end
end
