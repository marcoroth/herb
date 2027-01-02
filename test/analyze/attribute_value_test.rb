# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/engine"

module Analyze
  class AttributeValueTest < Minitest::Spec
    include SnapshotUtils

    test "unquoted attribute value with an if without an else" do
      assert_parsed_snapshot("<div class=<% if active? %>active<% end %>></div>")
    end

    test "unquoted attribute value with an if without an else before another attribute" do
      assert_parsed_snapshot("<div class=<% if active? %>active<% end %> id=card></div>")
    end

    {
      "an unless without an else" => "<% unless active? %>inactive<% end %>",
      "an elsif without an else" => "<% if active? %>active<% elsif pending? %>pending<% end %>",
      "an empty if branch" => "<% if active? %><% else %>inactive<% end %>",
      "an empty else branch" => "<% if active? %>active<% else %><% end %>",
      "a nested if without an else" => "<% if active? %><% if large? %>large<% end %><% else %>inactive<% end %>",
      "a case without an else" => "<% case state %><% when :active %>active<% end %>",
      "a case with an empty pattern" => "<% case state %><% in :active %><% end %>",
      "an each block" => "<% states.each do |state| %>active<% end %>",
      "a while loop" => "<% while active? %>active<% end %>",
      "a begin with an empty rescue" => "<% begin %>active<% rescue %><% end %>",
      "only a comment" => "<%# active %>",
    }.each do |description, value|
      test "unquoted attribute value with #{description} can render empty" do
        errors = Herb.parse("<div class=#{value}></div>").errors

        assert_equal [Herb::Errors::PossiblyEmptyAttributeValueError], errors.map(&:class)
        assert_equal ["class"], errors.map(&:attribute_name)
      end

      test "quoted attribute value with #{description} is allowed" do
        assert_empty Herb.parse(%(<div class="#{value}"></div>)).errors
      end
    end

    {
      "an if with an else" => "<% if active? %>active<% else %>inactive<% end %>",
      "an elsif with an else" => "<% if active? %>active<% elsif pending? %>pending<% else %>inactive<% end %>",
      "an unless with an else" => "<% unless active? %>inactive<% else %>active<% end %>",
      "a case with an else" => "<% case state %><% when :active %>active<% else %>inactive<% end %>",
      "a case with patterns" => "<% case state %><% in :active %>active<% end %>",
      "a begin with a rescue" => "<% begin %>active<% rescue %>inactive<% end %>",
      "static text before an if" => "btn<% if active? %>-active<% end %>",
      "static text after an if" => "<% if active? %>active-<% end %>btn",
      "an output" => "<%= state %>",
      "an output with a statement modifier" => %(<%= "active" if active? %>),
      "an output in an if without an else" => "<% if active? %><%= state %><% end %>",
    }.each do |description, value|
      test "unquoted attribute value with #{description} is allowed" do
        assert_empty Herb.parse("<div class=#{value}></div>").errors
        assert_empty Herb.parse("<div class=#{value}></div>", action_view_helpers: true, transform_conditionals: true).errors
      end
    end

    test "engine raises for an unquoted attribute value that can render empty" do
      error = assert_raises(Herb::Engine::ParseError) do
        Herb::Engine.new("<div class=<% if active? %>active<% end %>></div>")
      end

      assert_equal "[source]:1:12: Attribute `class` at (1:11) has an unquoted value that can render empty.", error.message.lines.first.chomp
    end
  end
end
