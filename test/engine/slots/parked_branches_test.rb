# frozen_string_literal: true

require "json"

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"

module Engine
  module Slots
    class ParkedBranchesTest < Minitest::Spec
      include SnapshotUtils

      def parked(template, mode: :client)
        visitor = Herb::Engine::Slots::Visitor.new(mode: mode)
        Herb::Engine.new(template, visitors: [visitor], filename: "app/views/comments/_comment.html.erb")

        visitor.parked_branches
      end

      def assert_parked_snapshot(template)
        entries = parked(template).map { |branch|
          branch.to_entry(template).merge(
            picked_on_server: branch.picked_on_server?,
            static: branch.static?,
            display: branch.display
          )
        }

        assert_snapshot_matches(JSON.pretty_generate(entries), template)
      end

      test "records every branch of a conditional the server picks" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <% if comment.editable_by?(current_user) %>
            <a href="/comments/<%= comment.id %>/edit">Edit</a>
          <% elsif current_user %>
            <span>Reply</span>
          <% else %>
            <a href="/login">Sign in</a>
          <% end %>
        ERB
      end

      test "marks a conditional that reads herb:state" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <%# herb:state (open: false) %>
          <% if open %>
            <p>Replies</p>
          <% else %>
            <button>Show replies</button>
          <% end %>
        ERB
      end

      test "records the arms of a case and marks one with no static markup" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <% case comment.status %>
          <% when "flagged" %>
            <em>Flagged by moderators</em>
          <% when "hidden" %>
            <%= comment.reason %>
          <% end %>
        ERB
      end

      test "records the else branch of an unless" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <% unless current_user %>
            <a href="/login">Sign in</a>
          <% else %>
            <a href="/logout">Sign out</a>
          <% end %>
        ERB
      end

      test "records a nested conditional on its own and marks its place in the outer branch" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <% if current_user %>
            <span>Signed in</span>
            <% if current_user.admin? %>
              <button>Ban user</button>
            <% end %>
          <% end %>
        ERB
      end

      test "records the item markup of a collection" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <ul>
            <% comment.replies.each do |reply| %>
              <li><b><%= reply.author %></b> <button>Delete</button></li>
            <% end %>
          </ul>
        ERB
      end

      test "records the item markup of a keyed element" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <ul>
            <% comment.replies.each do |reply| %>
              <li herb-key="<%= reply.id %>"><button>Delete</button></li>
            <% end %>
          </ul>
        ERB
      end

      test "records nothing for conditionals in attributes" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <div class="<%= "active" if current_user %>"></div>
        ERB
      end

      test "records the fallback of a deferred block and leaves out its content" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <Async>
            <p id="stats"><%= @stats %></p>
            <Fallback><p class="pulse">Loading</p></Fallback>
          </Async>
        ERB
      end

      test "records nothing in server mode" do
        assert_equal [], parked("<% if current_user %><b>Hi</b><% end %>", mode: :server)
      end

      test "strips the slot attribute after a newline in the open tag" do
        assert_parked_snapshot("<%# herb:slots client %>\n<% if flag %><p\n><%= name %></p><% end %>\n")
      end

      test "keeps a literal ellipsis as static markup" do
        assert_parked_snapshot("<%# herb:slots client %>\n<% if flag %>…<% end %>\n")
      end

      test "records the content and fallback of a fragment" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <Fragment>
            <p id="stats"><%= @stats %></p>
            <Fallback><p class="pulse">Loading</p></Fallback>
          </Fragment>
        ERB
      end

      test "records a fallback inside a conditional" do
        assert_parked_snapshot(<<~ERB)
          <%# herb:slots client %>
          <% if admin %>
            <Lazy>
              <p><%= @revenue %></p>
              <Fallback><p>Loading revenue for admins</p></Fallback>
            </Lazy>
          <% end %>
        ERB
      end

      test "reads excerpts and markup from a template with bare carriage returns" do
        assert_parked_snapshot("<%# herb:slots client %>\r<% if admin %>\r<div class=\"tools\">\r<p>Edit</p>\r</div>\r<% end %>\r")
      end
    end
  end
end
