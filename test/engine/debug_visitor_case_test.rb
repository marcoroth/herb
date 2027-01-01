# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"
require_relative "../../lib/herb/engine/visitors/debug_visitor"

module Engine
  class DebugVisitorCaseTest < Minitest::Spec
    include SnapshotUtils

    def assert_debug_snapshot(template)
      assert_compiled_snapshot(template, visitors: [Herb::Engine::DebugVisitor.new], filename: "app/views/posts/show.html.erb")
    end

    test "wraps output in every branch of a case/when" do
      assert_debug_snapshot(<<~ERB)
        <% case @status %>
        <% when :draft %>
          <%= @draft %>
        <% when :published %>
          <%= @published %>
        <% else %>
          <%= @other %>
        <% end %>
      ERB
    end

    test "wraps output in every branch of a case/in" do
      assert_debug_snapshot(<<~ERB)
        <% case @post %>
        <% in { draft: true } %>
          <%= @draft %>
        <% in { title: } %>
          <%= title %>
        <% else %>
          <%= @other %>
        <% end %>
      ERB
    end

    test "wraps output nested inside a when branch" do
      assert_debug_snapshot(<<~ERB)
        <div>
          <% case @status %>
          <% when :draft %>
            <p><%= @draft %></p>
            <% if @author %>
              <%= @author %>
            <% end %>
            <% @tags.each do |tag| %>
              <%= tag %>
            <% end %>
          <% end %>
        </div>
      ERB
    end

    test "does not wrap output in a when branch inside an attribute value or a script" do
      assert_debug_snapshot(<<~ERB)
        <div class="<% case @status %><% when :draft %><%= @draft %><% end %>"></div>
        <script><% case @status %><% when :draft %><%= @draft %><% end %></script>
      ERB
    end
  end
end
