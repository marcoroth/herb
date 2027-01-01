# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"
require_relative "../../lib/herb/engine/inline_render/visitor"
require_relative "../../lib/herb/engine/visitors/instrumentation_visitor"

module Engine
  class DebugModeTest < Minitest::Spec
    include SnapshotUtils

    LINK_SOURCE = %(<li><%= link_to "Abc", "" %></li>)
    STATIC_SOURCE = %(<div><a href="">Abc</a></div>)
    FILENAME = "app/views/posts/_card.html.erb"

    class ZeroLocationInjector < Herb::Visitor
      def visit_document_node(node)
        super

        node.children << Herb::AST::ERBContentNode.build(
          tag_opening: Herb::Token.from("TOKEN_ERB_START", "<%="),
          content: Herb::Token.from("TOKEN_ERB_CONTENT", " generated "),
          tag_closing: Herb::Token.from("TOKEN_ERB_END", "%>"),
          valid: true
        )
      end

      def inspect
        "#<ZeroLocationInjector>"
      end
    end

    test "debug mode disabled by default" do
      template = "<h1>Hello <%= @name %>!</h1>"

      assert_compiled_snapshot(template)
    end

    test "debug mode enabled" do
      template = "<h1>Hello <%= @name %>!</h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug mode options" do
      template = "<div>Test</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/test.html.erb")
    end

    test "visible erb expression gets debug span" do
      template = "<h1>Welcome <%= @user.name %>!</h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "multiple visible erb expressions get debug spans" do
      template = "<h1>Hello <%= @name %> on <%= Date.today %>!</h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "attribute erb expressions do NOT get debug spans" do
      template = '<div class="<%= css_class %>" data-id="<%= @user.id %>">Content</div>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "script content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <script>
          var userId = <%= @user.id %>;
          var name = "<%= @user.name %>";
        </script>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "style content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <style>
          .user-color { color: <%= @user.color %>; }
          .theme { background: <%= theme_color %>; }
        </style>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "render calls get outline boundaries" do
      template = '<%= render "shared/header" %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "partial render calls get partial outline boundaries" do
      template = '<%= render partial: "user_card", locals: { user: @user } %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "top-level element with only ERB output as child" do
      template = "<h1><%= hello %></h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "top-level element with only ERB output as child for partial" do
      template = "<h1><%= hello %></h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_test.html.erb")
    end

    test "collection render calls get outline boundaries" do
      template = "<%= render @posts %>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "erb control flow does NOT get debug markup" do
      template = <<~ERB
        <% if @user.present? %>
          <p>User found</p>
        <% else %>
          <p>No user</p>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "erb comments do NOT get debug markup" do
      template = <<~ERB
        <p>Content</p>
        <%# This is a comment %>
        <p>More content</p>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "block expressions get debug spans" do
      template = <<~ERB
        <%= content_for :sidebar do %>
          <div>Sidebar content</div>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "render block expressions get outline boundaries" do
      template = <<~ERB
        <%= render "layout" do %>
          <div>Block content</div>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "mixed content and attributes" do
      template = <<~ERB
        <div class="<%= container_class %>">
          <h1>Hello <%= @name %>!</h1>
          <p data-id="<%= @user.id %>">Today is <%= Date.today.strftime('%A') %></p>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "nested erb expressions with render calls" do
      template = <<~ERB
        <div class="container">
          <h1>Welcome <%= @user.name %>!</h1>
          <%= render "shared/navigation" %>
          <main>
            <%= render partial: "content", locals: { data: @data } %>
          </main>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/welcome.html.erb")
    end

    test "debug mode with escape enabled" do
      template = "<p>User input: <%= user_content %></p>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], escape: true, filename: "test.html.erb")
    end

    test "debug mode with escape disabled" do
      template = "<p>Safe content: <%= safe_html %></p>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], escape: false, filename: "test.html.erb")
    end

    test "erb yield expressions get debug spans" do
      template = "<div><%= yield :sidebar %></div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "layout.erb")
    end

    test "complex nested template with all features" do
      template = <<~ERB
        <!DOCTYPE html>
        <html>
          <head>
            <title><%= @page_title %></title>
            <style>
              body { background-color: <%= theme_color %>; }
            </style>
          </head>
          <body class="<%= body_classes %>">
            <%= render "shared/header" %>

            <main>
              <% if @user.present? %>
                <h1>Welcome back, <%= @user.name %>!</h1>
                <%= render partial: "user_dashboard", locals: { user: @user } %>
              <% else %>
                <h1>Welcome, guest!</h1>
                <%= render "auth/login_form" %>
              <% end %>
            </main>

            <script>
              window.userId = <%= @user&.id || 'null' %>;
            </script>
          </body>
        </html>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/layouts/application.html.erb")
    end

    test "zero overhead when debug disabled" do
      template = "<h1>Hello <%= @name %>!</h1>"

      engine_without_debug = Herb::Engine.new(template)
      engine_with_debug = Herb::Engine.new(template, debug: false)

      assert_equal engine_without_debug.src, engine_with_debug.src
    end

    test "turbo_frame_tag does NOT get erb-output outline type" do
      template = '<%= turbo_frame_tag "posts" do %><p>Content</p><% end %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "content_for with block does NOT get erb-output outline type" do
      template = "<%= content_for :sidebar do %><div>Sidebar content</div><% end %>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "content_tag with block does NOT get erb-output outline type" do
      template = '<%= content_tag :div, class: "wrapper" do %>Content<% end %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "link_to with block does NOT get erb-output outline type" do
      template = '<%= link_to "/users" do %>View Users<% end %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "tag helper with block does NOT get erb-output outline type" do
      template = '<%= tag.div class: "container" do %>Content<% end %>'

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "form_with block does NOT get erb-output outline type" do
      template = "<%= form_with model: @user do |f| %>Form content<% end %>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "yield expressions get NOT erb-output outline type" do
      template = "<h1><%= yield :title %></h1>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "layout.html.erb")
    end

    test "if with elements" do
      template = <<~HTML
        <div class="text-gray-500 text-center flex-grow flex flex-col">
          <% if event.static_metadata && event.static_metadata.location != "Earth" %>
            <%= event.static_metadata.location %>
          <% end %>

          <%= event.formatted_dates %>

          <% if event.static_metadata.last_edition? %>
            <div class="flex items-center justify-center mt-auto -mb-0.5 text-gray-400">
              <%= fa "box-archive", size: :xs, style: :regular, class: "fill-gray-400" %>
              <span class="text-sm mt-0.5 ml-1">Final Edition</span>
            </div>
          <% end %>
        </div>
      HTML

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "layout.html.erb")
    end

    test "gets view and erb output view type for just output tag" do
      assert_compiled_snapshot("<%= hello %>", visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "puts debug span on parent if HTMLTextContent is only spaces" do
      assert_compiled_snapshot(" <h1>           <%= hello %>              </h1>", { visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb" })
    end

    test "puts debug span on parent if HTMLTextContent is only whitespace" do
      assert_compiled_snapshot(<<~HTML, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
        <h1>
          <%= hello %>
        </h1>
      HTML
    end

    test "mulitple top-level elements should be wrapped in type=view div" do
      assert_compiled_snapshot(<<~HTML, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
        <h1>Hello</h1>
        <p>World</p>
      HTML
    end

    test "non HTML-element top-level node should be wrapped in type=view div" do
      assert_compiled_snapshot(<<~HTML, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
        <%= content_tag :div do %>
          Content
        <% end %>
      HTML
    end

    test "head content erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <head>
          <title><%= @page_title %></title>
          <meta name="description" content="<%= @meta_description %>">
        </head>
      ERB
    end

    test "textarea content erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <textarea>
          <%= @user_input %>
          Default text with <%= @placeholder %>
        </textarea>
      ERB
    end

    test "pre content erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <pre>
          Code block:
          <%= @code_sample %>

          More code: <%= @another_sample %>
        </pre>
      ERB
    end

    test "nested excluded contexts do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <div>
          <script>
            var nested = <%= @nested_value %>;
          </script>
          <style>
            .nested { color: <%= @nested_color %>; }
          </style>
        </div>
      ERB
    end

    test "html comment erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <!-- Comment with <%= @dynamic_content %> -->
        <!-- Another comment: <%= @more_content %> -->
      ERB
    end

    test "html doctype erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "<%= @dtd_url %>">
        <!DOCTYPE html <%= @some_attr %>>
      ERB
    end

    test "complex erb with control flow and fa helper calls" do
      template = <<~ERB
        <div class="flex items-center gap-2 font-light">
          <% speakers_count = talk.speakers.size %>
          <% if speakers_count > 1 %>
            <%= fa("users", size: :sm, style: :light, class: "shrink-0 grow-0 my-1") %>
          <% elsif speakers_count == 1 %>
            <%= fa("user", size: :sm, style: :regular, class: "shrink-0 grow-0 my-1") %>
          <% end %>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "regular div content still gets debug spans after excluded context tests" do
      assert_compiled_snapshot("<div><%= @content %></div>", visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "javascript_tag content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <%= javascript_tag do %>
          var userId = <%= @user.id %>;
          var name = "<%= @user.name %>";
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "svg content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="<%= @radius %>" />
          <text x="50" y="50"><%= @label %></text>
        </svg>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "svg with defs and style erb expressions do NOT get debug spans" do
      template = <<~ERB
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29">
          <defs>
            <style>
              .cls-1 {fill:none;stroke:<%= @stroke_color %>}
            </style>
          </defs>
          <g transform="rotate(<%= @angle %> 50 50)">
            <line x1="50" y1="10" x2="50" y2="50" stroke="red" />
          </g>
        </svg>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "nested svg inside div erb expressions do NOT get debug spans inside svg" do
      template = <<~ERB
        <div class="chart-container">
          <h2><%= @chart_title %></h2>
          <svg viewBox="0 0 100 100">
            <rect width="<%= @width %>" height="<%= @height %>" />
            <text><%= @value %></text>
          </svg>
          <p><%= @description %></p>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "math content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <math>
          <mrow>
            <mi><%= @variable %></mi>
            <mo>=</mo>
            <mn><%= @value %></mn>
          </mrow>
        </math>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "nested math inside div erb expressions do NOT get debug spans inside math" do
      template = <<~ERB
        <div class="equation">
          <p><%= @equation_name %></p>
          <math>
            <msup>
              <mi><%= @base %></mi>
              <mn><%= @exponent %></mn>
            </msup>
          </math>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "test.html.erb")
    end

    test "sidecar component displays component name instead of component.html.erb" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/example/component.html.erb")
    end

    test "sidecar component with snake_case name converts to PascalCase" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/user_card/component.html.erb")
    end

    test "sidecar component with nested namespace" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/admin/user_card/component.html.erb")
    end

    test "sidecar component with deeply nested namespace" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/admin/settings/user_card/component.html.erb")
    end

    test "regular component file converts to PascalCase" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/button_component.html.erb")
    end

    test "sidecar component with erb extension" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/example/component.erb")
    end

    test "sidecar component with herb extension" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/example/component.herb")
    end

    test "sidecar component with html.herb extension" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/example/component.html.herb")
    end

    test "namespaced regular component includes namespace" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/components/ui/avatar_component.html.erb")
    end

    test "regular view keeps original basename" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/users/show.html.erb")
    end

    test "partial keeps original basename with underscore" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/users/_card.html.erb")
    end

    test "partial in components subfolder is not treated as component" do
      template = "<div>Hello</div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/page/components/_dropdowns.html.erb")
    end

    test "block without debug disable comment content erb expressions get debug spans" do
      template = <<~ERB
        <%= content_for :sidebar do %>
          <div><%= "Sidebar content" %></div>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "block with debug disable comment content erb expressions do NOT get debug spans" do
      template = <<~ERB
        <%= content_for :sidebar do # herb:debug disable %>
          <div><%= "Sidebar content" %></div>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "block with debug disable comment suppresses debug spans for multiple expressions" do
      template = <<~ERB
        <%= content_for :title do # herb:debug disable %>
          <%= [t('app_title.text', app_name: AppSettings.app_name), breadcrumb_trail&.first&.name].compact.join(" | ") %>
          <%= :subtitle %>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "block with debug disable comment suppresses debug spans in nested html" do
      template = <<~ERB
        <%= content_for :sidebar do # herb:debug disable %>
          <div><%= "First" %></div>
          <p><%= "Second" %></p>
          <span><%= "Third" %></span>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment works on non-content_for blocks" do
      template = <<~ERB
        <%= some_helper do # herb:debug disable %>
          <div><%= "Hello" %></div>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment with extra whitespace" do
      template = <<~ERB
        <%= content_for :title do #   herb:debug   disable %>
          <%= "Title" %>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "standalone title content erb expressions do NOT get debug spans" do
      assert_compiled_snapshot(<<~ERB, visitors: [Herb::Engine::DebugVisitor.new])
        <title><%= @page_title %></title>
      ERB
    end

    test "annotates a generated node with the first line rather than line zero" do
      compiled = Herb::Engine.new(
        "<div>Hello</div>",
        filename: "app/views/test.html.erb",
        visitors: [ZeroLocationInjector.new, Herb::Engine::DebugVisitor.new]
      ).src

      assert_snapshot_matches(compiled, "debug_mode_test-0")
    end

    test "output tag followed by a debug disable comment does NOT get debug span" do
      template = <<~ERB
        <%= tag.td "Ada", id: "cell_1" %><%# herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/_cell.html.erb")
    end

    test "debug disable comment leaves the other output tags on the line wrapped" do
      template = <<~ERB
        <p><%= @first %><%= @name %><%# herb:debug disable %><%= @last %></p>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment after spaces on the same line" do
      template = <<~ERB
        <%= @name %>  <%#   herb:debug   disable   %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment on the next line keeps the debug span" do
      template = <<~ERB
        <%= @name %>
        <%# herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment after other content keeps the debug span" do
      template = <<~ERB
        <%= @name %> and <%# herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "raw output tag followed by a debug disable comment does NOT get debug span" do
      template = <<~ERB
        <%== @name %><%# herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment before the end of a conditional" do
      template = <<~ERB
        <% if @name %><%= @name %><%# herb:debug disable %><% else %><%= @other %><% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment with trim markers" do
      template = <<~ERB
        <%= @name -%><%#- herb:debug disable -%>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "comment that only mentions debug disable keeps the debug span" do
      template = <<~ERB
        <%= @name %><%# herb:debug disable later %>
        <%= @name %><%# no herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "Ruby comment inside an output tag keeps the debug span" do
      template = <<~ERB
        <%= @name # herb:debug disable %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable text inside a string keeps the debug span" do
      template = <<~ERB
        <%= foo("# herb:debug disable") %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment right after a block opening" do
      template = <<~ERB
        <%= content_for :head do %><%# herb:debug disable %>
          <%= @name %>
          <% if @title %><%= @title %><% end %>
        <% end %>
        <%= @outside %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment on the first line of a block" do
      template = <<~ERB
        <%= content_for :head do %>
          <%# herb:debug disable %>
          <%= @name %>
        <% end %>
        <%= @outside %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment later in a block keeps the debug spans" do
      template = <<~ERB
        <%= content_for :head do %>
          <%= @name %>
          <%# herb:debug disable %>
          <%= @title %>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment is read when directives are parsed as nodes" do
      template = <<~ERB
        <%= @first %><%# herb:debug disable %>
        <%= content_for :head do %>
          <%# herb:debug disable %>
          <%= @name %>
        <% end %>
        <%= @outside %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { herb_directives: true })
    end

    test "debug disable comment at the start of a tag helper block with action_view_helpers" do
      template = <<~ERB
        <%= tag.div do %>
          <%# herb:debug disable %>
          <%= @name %>
        <% end %>
        <p><%= @outside %></p>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { action_view_helpers: true })
    end

    test "output tag directly inside a table row does NOT get debug span" do
      assert_compiled_snapshot(%(<table><tr><%= @cells %></tr></table>), visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "output tag in a loop directly inside a table body does NOT get debug span" do
      template = <<~ERB
        <table>
          <tbody>
            <% @rows.each do |row| %>
              <%= tag.tr row %>
            <% end %>
          </tbody>
        </table>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "output tag inside a table cell keeps the debug span" do
      assert_compiled_snapshot(%(<table><tr><td><%= @name %></td></tr></table>), visitors: [Herb::Engine::DebugVisitor.new])
    end

    describe "marking which render a tag came from" do
      def visitors_for(node:, instrument: true)
        visitors = [Herb::Engine::DebugVisitor.new(node: node)]
        visitors << Herb::Engine::InstrumentationVisitor.new if instrument

        visitors
      end

      def compiled(node:, instrument: true, source: LINK_SOURCE)
        Herb::Engine.new(source, filename: FILENAME, visitors: visitors_for(node: node, instrument: instrument)).src
      end

      def linking_object
        Object.new.tap do |object|
          object.define_singleton_method(:link_to) { |text, href| %(<a href="#{href}">#{text}</a>) }
        end
      end

      def assert_rendered_snapshot(name, renders: 1, **options)
        source = compiled(**options)
        object = linking_object

        html = [] #: Array[String]

        Herb::Engine::Runtime::Session.capture do
          renders.times { html << object.instance_eval(source) }
        end

        assert_snapshot_matches(html.join("\n"), name, options)
      end

      test "says nothing about the render unless asked" do
        assert_compiled_snapshot(LINK_SOURCE, filename: FILENAME, visitors: visitors_for(node: false))
      end

      test "compiles the marker as a tag the session fills in" do
        assert_compiled_snapshot(LINK_SOURCE, filename: FILENAME, visitors: visitors_for(node: true))
      end

      test "keeps the marker on the element the tag produced" do
        assert_rendered_snapshot("one render", node: true)
      end

      test "tells two renders of one tag apart" do
        assert_rendered_snapshot("two renders", renders: 2, node: true)
      end

      test "still says which render markup that came from no tag belongs to" do
        assert_rendered_snapshot("static markup", renders: 2, node: true, source: STATIC_SOURCE)
      end

      test "leaves the marker empty when nothing is instrumenting the render" do
        assert_rendered_snapshot("no instrumentation", node: true, instrument: false)
      end
    end

    test "escapes quotes in the file name of debug attributes" do
      compiled = Herb::Engine.new(
        "<div><%= 1 %></div>",
        filename: %(app/views/x" onmouseover="alert(1).html.erb),
        visitors: [Herb::Engine::DebugVisitor.new]
      ).src

      _buf = nil

      assert_snapshot_matches(eval(compiled), "debug_mode_test-1")
    end

    test "debug disable comment on a tag helper block with action_view_helpers" do
      template = <<~ERB
        <%= tag.div do # herb:debug disable %>
          <%= @name %>
          <p><%= @title %></p>
        <% end %>
        <p><%= @outside %></p>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { action_view_helpers: true })
    end

    test "tag helper block without a debug disable comment keeps the debug spans with action_view_helpers" do
      template = <<~ERB
        <%= tag.div do %>
          <%= @name %>
        <% end %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { action_view_helpers: true })
    end

    test "debug disable comment on the first line of a block with CRLF line endings" do
      template = "<%= content_for :head do %>\r\n  <%# herb:debug disable %>\r\n  <%= @name %>\r\n<% end %>\r\n"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment at the top of the file turns off all debug markup" do
      template = <<~ERB
        <%# herb:debug disable %>
        <div>
          <%= @name %>
          <% @rows.each do |row| %><%= row %><% end %>
        </div>
        <%= @outside %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment at the top of the file after strict locals and other comments" do
      template = <<~ERB
        <%# locals: (name:) %>
        <%# A note. %>

        <%# herb:debug disable %>
        <div><%= name %></div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment at the top of the file after parsed strict locals and directives" do
      template = <<~ERB
        <%# locals: (name:) %>
        <%# herb:slots %>
        <%# herb:debug disable %>
        <div><%= name %></div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { strict_locals: true, herb_directives: true })
    end

    test "debug disable comment after the first element keeps the debug markup" do
      template = <<~ERB
        <div><%= @name %></div>
        <%# herb:debug disable %>
        <%= @outside %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "debug disable comment at the top of an inlined partial only covers that partial" do
      Dir.mktmpdir do |directory|
        views = File.join(directory, "app", "views", "people")
        FileUtils.mkdir_p(views)
        File.write(File.join(views, "_cell.html.erb"), "<%# herb:debug disable %>\n<b><%= @inside %></b>\n")

        engine = Herb::Engine.new(
          %(<div><%= render "people/cell" %><%= @outside %></div>),
          filename: File.join(views, "index.html.erb"),
          project_path: directory,
          visitors: [Herb::Engine::InlineRender::Visitor.new, Herb::Engine::DebugVisitor.new]
        )

        assert_equal ["&lt;%= @outside %&gt;"], engine.src.scan(/data-herb-debug-erb="([^"]*)"/).flatten
        assert_equal 1, engine.src.scan("(@inside)").size
      end
    end

    test "debug disable comment inside a block opening reports a deprecation" do
      template = <<~ERB
        <div>
          <%= content_for :head do # herb:debug disable %>
            <%= @name %>
          <% end %>
        </div>
      ERB

      visitor = Herb::Engine::DebugVisitor.new
      engine = Herb::Engine.new(template, visitors: [visitor], filename: FILENAME)
      diagnostic = visitor.diagnostics.first

      assert_equal 1, visitor.diagnostics.size
      assert_equal :warning, diagnostic.severity
      assert_equal "debug-disable-inside-tag", diagnostic.code
      assert_equal "A `# herb:debug disable` comment inside a block's opening tag is deprecated and will stop working in a future version.", diagnostic.message
      assert_equal "Move it into its own `<%# herb:debug disable %>` tag at the top of the block.", diagnostic.suggestion
      assert_equal [2, 2], [diagnostic.location.start.line, diagnostic.location.start.column]
      assert_equal [2, 50], [diagnostic.location.end.line, diagnostic.location.end.column]
      assert_equal 0, engine.src.scan("<span").size
    end

    test "debug disable comment inside a tag helper block opening reports a deprecation with action_view_helpers" do
      visitor = Herb::Engine::DebugVisitor.new
      Herb::Engine.new("<%= tag.div do # herb:debug disable %>\n  <%= @name %>\n<% end %>", visitors: [visitor], parser_options: { action_view_helpers: true })

      assert_equal ["debug-disable-inside-tag"], visitor.diagnostics.map(&:code)
    end

    test "debug disable comment in its own tag reports nothing" do
      template = <<~ERB
        <%= content_for :head do %>
          <%# herb:debug disable %>
          <%= @name %>
        <% end %>
        <%= @outside %><%# herb:debug disable %>
      ERB

      visitor = Herb::Engine::DebugVisitor.new
      Herb::Engine.new(template, visitors: [visitor])

      assert_equal [], visitor.diagnostics
    end

    test "debug disable comment does not change the output without the debug visitor" do
      with_comment = %(<p><%= @name %><%# herb:debug disable %></p>)
      without_comment = %(<p><%= @name %></p>)

      assert_equal Herb::Engine.new(without_comment).src, Herb::Engine.new(with_comment).src
    end

    test "partial with a table row root does NOT get a debug span around its cells" do
      assert_compiled_snapshot(%(<tr id="row_1"><%= tag.td "Ada" %></tr>), visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/_row.html.erb")
    end

    test "partial with a table cell root keeps the debug span around its value" do
      assert_compiled_snapshot(%(<td><%= @value %></td>), visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/_cell.html.erb")
    end

    test "partial that renders a table cell from a helper keeps the debug span without a debug disable comment" do
      assert_compiled_snapshot(%(<%= tag.td "Ada", id: "cell_1" %>), visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/_cell.html.erb")
    end

    test "partial that renders a table row from a helper does NOT get debug span with a debug disable comment" do
      assert_compiled_snapshot(%(<%= tag.tr tag.td("Ada"), id: "row_1" %><%# herb:debug disable %>), visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/_row.html.erb")
    end

    test "output tag with a debug disable comment inside a div does NOT get debug span" do
      assert_compiled_snapshot(%(<div><%= @x %><%# herb:debug disable %></div>), visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/people/show.html.erb")
    end

    test "head partial with a debug disable comment at the top of the file does NOT get debug markup" do
      template = <<~ERB
        <%# herb:debug disable %>
        <title><%= @page_title %></title>
        <%= vite_stylesheet_tag "application", "data-turbo-track": "reload" %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/layouts/_head.html.erb")
    end

    test "debug disable text inside a multi-line string of a block opening keeps the debug spans" do
      template = <<~ERB
        <%= some_helper("first
        # herb:debug disable
        last") do %>
          <%= @name %>
        <% end %>
      ERB

      visitor = Herb::Engine::DebugVisitor.new
      engine = Herb::Engine.new(template, visitors: [visitor])

      assert_equal [], visitor.diagnostics
      assert_equal ["&lt;%= @name %&gt;"], engine.src.scan(/data-herb-debug-erb="([^"]*)"/).flatten
    end

    test "debug disable comment on an earlier line of a block opening still works" do
      template = <<~ERB
        <%= some_helper "first", # herb:debug disable
              id: 1 do |item| %>
          <%= @name %>
        <% end %>
      ERB

      visitor = Herb::Engine::DebugVisitor.new
      engine = Herb::Engine.new(template, visitors: [visitor])

      assert_equal ["debug-disable-inside-tag"], visitor.diagnostics.map(&:code)
      assert_equal 0, engine.src.scan("<span").size
    end

    test "debug disable comment with a dash after the argument keeps the debug span" do
      template = <<~ERB
        <%= @first %><%# herb:debug disable- %>
        <%= @name %><%# herb:debug disable--%>
        <%= @last %><%# herb:debug disable -%>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new])
      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], parser_options: { herb_directives: true })
    end

    test "head helpers in a partial do NOT get debug spans" do
      template = <<~ERB
        <%= csrf_meta_tags %>
        <%= javascript_include_tag "application", defer: true %>
        <%= stylesheet_link_tag "application" %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_head.html.erb")
    end

    test "more head helpers in a partial do NOT get debug spans" do
      template = <<~ERB
        <%= csp_meta_tag %>
        <%= javascript_importmap_tags %>
        <%= javascript_inline_importmap_tag %>
        <%= javascript_import_module_tag "application" %>
        <%= favicon_link_tag %>
        <%= auto_discovery_link_tag(:rss, articles_url) %>
        <%= preload_link_tag "fonts/inter.woff2" %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_head.html.erb")
    end

    test "tag helper head elements in a partial do NOT get debug spans" do
      template = <<~ERB
        <%= tag.meta charset: "utf-8" %>
        <%= tag.title %>
        <%= tag.link rel: "canonical", href: canonical_url %>
        <%= tag.base href: "/" %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_head.html.erb")
    end

    test "ordinary body output in a partial still gets debug span" do
      template = "<div><%= @name %></div>"

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_card.html.erb")
    end

    test "content_for reads in a partial do NOT get debug spans" do
      template = <<~ERB
        <%= content_for(:head) %>
        <%= content_for :meta_tags %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_head.html.erb")
    end

    test "output that only starts with a head helper still gets debug spans" do
      template = <<~ERB
        <%= javascript_include_tag("application") + raw("<div>") %>
        <%= @page.csrf_meta_tags %>
        <%= tag.div "content" %>
        <%= builder.tag.meta %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_card.html.erb")
    end

    test "turbo and action cable head helpers in a partial do NOT get debug spans" do
      template = <<~ERB
        <%= action_cable_meta_tag %>
        <%= turbo_refreshes_with method: :morph, scroll: :preserve %>
        <%= turbo_refresh_method_tag :morph %>
        <%= turbo_page_requires_reload_tag %>
        <%= turbo_include_tags %>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_head.html.erb")
    end

    test "adds debug attributes to the open tag in every branch of a conditional open tag" do
      template = <<~ERB
        <% if @featured %>
          <div class="featured">
        <% elsif @archived %>
          <div class="archived">
        <% else %>
          <div class="regular">
        <% end %>
          <%= @name %>
        </div>
      ERB

      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "_card.html.erb")
    end
  end
end
