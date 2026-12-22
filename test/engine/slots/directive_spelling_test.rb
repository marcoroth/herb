# frozen_string_literal: true

require_relative "../../test_helper"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"

module Engine
  module Slots
    class DirectiveSpellingTest < Minitest::Spec
      def compile(source)
        Herb::Engine.new(source, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/items/index.html.erb").src
      end

      test "compiles a template with misspelled directives that don't affect rendering" do
        canonical = "<p><%= @name %></p><%# herb:disable all %><%# herb:formatter ignore:content %>"
        misspelled = "<p><%= @name %></p><%#herb:disable  all%><%#  herb:formatter ignore:content  %>"

        assert_equal compile(canonical), compile(misspelled)
      end

      test "reads a misspelled slots directive" do
        canonical = "<%# herb:slots client %><p><%= @name %></p>"
        misspelled = "<%#herb:slots   client%><p><%= @name %></p>"

        assert_equal compile(canonical).gsub(/:\h{8}:/, ":version:"), compile(misspelled).gsub(/:\h{8}:/, ":version:")
      end
    end
  end
end
