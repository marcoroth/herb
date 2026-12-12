# frozen_string_literal: true

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"

module Engine
  module Slots
    class TrimmingTest < Minitest::Spec
      include SnapshotUtils

      LOCALS = { "@name" => "Ada", "@shown" => true, "@hidden" => false, "@items" => [1, 2], "@none" => [] }.freeze

      TEMPLATES = {
        "a right-trimmed output tag" => "<p>\n  <%= @name -%>\n</p>\n",
        "a right-trimmed output tag on the last line" => "<p>x</p>\n<%= @name -%>\n",
        "a conditional on its own lines" => "<p>\n  <% if @shown %>\n    yes\n  <% end %>\n</p>\n",
        "a right-trimmed conditional" => "<p>\n  <% if @shown -%>\n    yes\n  <% end -%>\n</p>\n",
        "a left- and right-trimmed conditional" => "<p>\n  <%- if @shown -%>\n    yes\n  <%- end -%>\n</p>\n",
        "an else branch" => "<p>\n  <% if @hidden %>\n    yes\n  <% else %>\n    no\n  <% end %>\n</p>\n",
        "an elsif branch" => "<p>\n  <% if @hidden %>\n    a\n  <% elsif @shown %>\n    b\n  <% end %>\n</p>\n",
        "an unless" => "<p>\n  <% unless @hidden %>\n    yes\n  <% end %>\n</p>\n",
        "a case" => "<p>\n  <% case 1 %>\n  <% when 1 %>\n    one\n  <% end %>\n</p>\n",
        "a collection" => "<ul>\n  <% @items.each do |item| %>\n    <li><%= item %></li>\n  <% end %>\n</ul>\n",
        "an empty collection" => "<ul>\n  <% @none.each do |item| %>\n    <li><%= item %></li>\n  <% end %>\n</ul>\n",
        "a collection keyed by `herb-key`" => "<ul>\n  <% @items.each do |item| %>\n    <li herb-key=\"<%= item %>\"><%= item %></li>\n  <% end %>\n</ul>\n",
        "a collection keyed by a `herb:key` directive" => "<ul>\n  <% @items.each do |item| %>\n    <%# herb:key item %>\n    <li><%= item %></li>\n  <% end %>\n</ul>\n",
        "a collection inside a conditional" => "<div>\n  <% if @shown %>\n    <% @items.each do |item| %>\n      <i><%= item %></i>\n    <% end %>\n  <% end %>\n</div>\n",
        "a conditional inside a pre" => "<pre>\n  <% if @shown %>\n    yes\n  <% end %>\n</pre>\n",
        "tab indentation" => "<p>\n\t<% if @shown %>\n\t\tyes\n\t<% end %>\n</p>\n",
        "CRLF line endings" => "<p>\r\n  <% if @shown %>\r\n    yes\r\n  <% end %>\r\n</p>\r\n",
      }.freeze

      MODES = [:server, :client].freeze
      TRIMS = [true, false].freeze

      def render(template, mode:, trim:)
        options = { trim: trim }

        if mode
          options[:visitors] = [Herb::Engine::Slots::Visitor.new(mode: mode)]
          options[:filename] = "app/views/test.html.erb"
        end

        output = evaluate_herb_source(Herb::Engine.new(template, **options).src, LOCALS)

        output.sub(/<template.*\z/m, "").gsub(/<!--[^>]*-->/, "").gsub(/ data-herb-slot="[^"]*"/, "")
      end

      TEMPLATES.each do |name, template|
        MODES.each do |mode|
          TRIMS.each do |trim|
            test "renders #{name} with the same whitespace as without slots in #{mode} mode with trim #{trim ? "on" : "off"}" do
              assert_equal render(template, mode: nil, trim: trim), render(template, mode: mode, trim: trim)
            end
          end
        end
      end
    end
  end
end
