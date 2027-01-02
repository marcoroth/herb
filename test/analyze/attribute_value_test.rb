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
      "only a Ruby comment" => "<% # active %>",
      "only an assignment" => "<% state = :active %>",
      "an assignment in a branch" => "<% if active? %><% state = :active %><% else %>inactive<% end %>",
      "an instance variable assignment in a branch" => "<% if active? %><% @state ||= :active %><% else %>inactive<% end %>",
      "multiple assignments in a branch" => "<% if active? %><% a, b = 1, 2; c = a %><% else %>inactive<% end %>",
      "a Ruby comment in a branch" => "<% if active? %><% # active %><% else %>inactive<% end %>",
      "a begin with an empty ensure" => "<% begin %><% if active? %>active<% end %><% ensure %><% end %>",
      "a begin with an if without an else in the ensure" => "<% begin %><% ensure %><% if active? %>active<% end %><% end %>",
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
      "a begin with an ensure" => "<% begin %><% if active? %>active<% end %><% ensure %>btn<% end %>",
      "an assignment before static text" => "<% if active? %><% state = :active %>active<% else %>inactive<% end %>",
      "a method call in a branch" => %(<% if active? %><% concat "active" %><% else %>inactive<% end %>),
      "an append to the output buffer" => %(<% _buf += "active" %>),
      "an assignment of an appended output buffer" => %(<% _buf = _buf + "active" %>),
      "an append to an instance variable output buffer in a branch" => %(<% if active? %><% @output_buffer += "active" %><% else %>inactive<% end %>),
      "an assignment of a method call" => %(<% state = concat("active") %>),
      "an assignment of a nested method call in a branch" => %(<% if active? %><% @state ||= [concat("active")] %><% else %>inactive<% end %>),
      "multiple assignments of a method call" => %(<% first, second = concat("active"), 1 %>),
      "a method call after an assignment in a branch" => "<% if active? %><% state = :active; concat state %><% else %>inactive<% end %>",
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

    {
      "a space after the equals sign" => "class= ",
      "spaces around the equals sign" => "class = ",
      "a newline after the equals sign" => "class=\n  ",
    }.each do |description, attribute|
      test "unquoted attribute value after #{description} can render empty" do
        errors = Herb.parse("<div #{attribute}<% if active? %>active<% end %> id=card></div>").errors

        assert_equal [Herb::Errors::PossiblyEmptyAttributeValueError], errors.map(&:class)
      end

      test "unquoted attribute value after #{description} with an else is allowed" do
        assert_empty Herb.parse("<div #{attribute}<% if active? %>active<% else %>inactive<% end %> id=card></div>").errors
      end

      test "quoted attribute value after #{description} is allowed" do
        assert_empty Herb.parse(%(<div #{attribute}"<% if active? %>active<% end %>" id=card></div>)).errors
      end
    end

    {
      "inside the if branch" => "<% if active? %>btn active<% else %>inactive<% end %>",
      "at the start of the if branch" => "<% if active? %> active<% else %>inactive<% end %>",
      "at the end of the if branch" => "<% if active? %>active <% else %>inactive<% end %>",
      "inside the else branch" => "<% if active? %>active<% else %>btn inactive<% end %>",
      "at the start of the else branch" => "<% if active? %>active<% else %> inactive<% end %>",
      "at the end of the else branch" => "<% if active? %>active<% else %>inactive <% end %>",
      "in an if without an else" => "<% if active? %> active<% end %>",
      "in an unless" => "<% unless active? %> inactive<% end %>",
      "in a case" => "<% case state %><% when :active %> active<% end %>",
      "in a case with patterns" => "<% case state %><% in :active %> active<% end %>",
      "in an each block" => "<% states.each do |state| %> active<% end %>",
      "in a while loop" => "<% while active? %> active<% end %>",
      "in a begin" => "<% begin %> active<% rescue %>inactive<% end %>",
    }.each do |description, value|
      test "unquoted attribute value with a space #{description} reports the unclosed tag" do
        errors = Herb.parse("<div class=#{value}></div>").errors.map(&:class).uniq

        assert_equal [Herb::Errors::MissingERBEndTagError, Herb::Errors::ERBControlFlowScopeError], errors
      end

      test "quoted attribute value with a space #{description} is allowed" do
        assert_empty Herb.parse(%(<div class="#{value}"></div>)).errors
      end
    end

    test "unquoted attribute value followed by a conditional attribute is allowed" do
      assert_empty Herb.parse("<div class=btn <% if active? %>active<% end %>></div>").errors
    end

    test "engine raises for an unquoted attribute value that can render empty" do
      error = assert_raises(Herb::Engine::ParseError) do
        Herb::Engine.new("<div class=<% if active? %>active<% end %>></div>")
      end

      assert_equal "[source]:1:12: Attribute `class` at (1:11) has an unquoted value that can render empty.", error.message.lines.first.chomp
    end
  end
end
