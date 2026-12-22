# frozen_string_literal: true

require_relative "../test_helper"

module Extractor
  class ExtractRubyTest < Minitest::Spec
    test "basic silent" do
      ruby = Herb.extract_ruby("<h1><% RUBY_VERSION %></h1>")

      assert_equal "       RUBY_VERSION  ;     ", ruby
    end

    test "basic loud" do
      ruby = Herb.extract_ruby("<h1><%= RUBY_VERSION %></h1>")

      assert_equal "        RUBY_VERSION  ;     ", ruby
    end

    test "with newlines" do
      actual = Herb.extract_ruby(<<~HTML)
        <h1>
          <% RUBY_VERSION %>
        </h1>
      HTML

      assert_equal "    \n     RUBY_VERSION  ;\n     \n", actual
    end

    test "nested" do
      actual = Herb.extract_ruby(<<~HTML)
        <% array = [1, 2, 3] %>

        <ul>
          <% array.each do |item| %>
            <li><%= item %></li>
          <% end %>
        </ul>
      HTML

      expected = "   array = [1, 2, 3]  ;\n\n    \n     array.each do |item|  ;\n            item  ;     \n     end  ;\n     \n"

      assert_equal expected, actual
    end

    test "standalone ruby comment" do
      actual = Herb.extract_ruby("<% # test %>")

      assert_equal "   # test   ", actual
    end

    test "standalone ruby comment after newline" do
      actual = Herb.extract_ruby("<% \n# test %>")

      assert_equal "   \n# test  ;", actual
    end

    test "erb comment" do
      actual = Herb.extract_ruby(<<~HTML)
        <%# comment ' %>
      HTML

      expected = "                \n"

      assert_equal expected, actual
    end

    test "erb comment with ruby keyword" do
      actual = Herb.extract_ruby(<<~HTML)
        <%# end %>
      HTML

      expected = "          \n"

      assert_equal expected, actual
    end

    test "erb comment broken up over multiple lines" do
      actual = Herb.extract_ruby(<<~HTML)
        <%#
          end
        %>
      HTML

      expected = <<~EXPECTED
        \s\s\s
        \s\s\s\s\s
        \s\s
      EXPECTED

      assert_equal expected, actual
    end

    test "multi-line erb comment" do
      actual = Herb.extract_ruby(<<~HTML)
        <%#
          end
          end
          end
          end
        %>
      HTML

      expected = <<~EXPECTED
        \s\s\s
        \s\s\s\s\s
        \s\s\s\s\s
        \s\s\s\s\s
        \s\s\s\s\s
        \s\s
      EXPECTED

      assert_equal expected, actual
    end

    test "multi-line erb comment with comments: true" do
      actual = Herb.extract_ruby(<<~HTML, comments: true)
        <%#
          end
          end
          end
          end
        %>
      HTML

      expected = <<~EXPECTED
        #\s\s
        # end
        # end
        # end
        # end
        #\s\s
      EXPECTED

      assert_equal expected, actual
    end

    test "erb comment broken up over multiple lines with comments: true" do
      actual = Herb.extract_ruby(<<~HTML, comments: true)
        <%#
          end
        %>
      HTML

      expected = <<~EXPECTED
        #\s\s
        # end
        #\s\s
      EXPECTED

      assert_equal expected, actual
    end

    test "erb if/end and comment on same line" do
      actual = Herb.extract_ruby(<<~HTML)
        <% if %><%# comment %><% end %>
      HTML

      expected = "   if  ;                 end  ;\n"

      assert_equal expected, actual
    end

    xtest "erb if/end and Ruby comment on same line" do
      actual = Herb.extract_ruby(<<~HTML)
        <% if %><% # comment %><% end %>
      HTML

      expected = "   if  ;   # comment  ;   end  ;\n"

      assert_equal expected, actual
    end

    test "custom tag content is left out by default" do
      actual = Herb.extract_ruby(%(<%herb slot :header %><%= name %>), erb_openers: ["herb"])

      assert_equal "                     ;    name  ;", actual
    end

    test "custom tag content is extracted with custom_tags" do
      actual = Herb.extract_ruby(%(<%herb slot :header %><%= name %>), erb_openers: ["herb"], custom_tags: true)

      assert_equal "       slot :header  ;    name  ;", actual
    end

    test "custom_tags does nothing without a configured opener" do
      actual = Herb.extract_ruby(%(<%herb slot :header %>), custom_tags: true)

      assert_equal "  herb slot :header  ;", actual
    end

    test "a tag that is not a configured opener is extracted either way" do
      actual = Herb.extract_ruby(%(<%herb_helper %>), erb_openers: ["herb"])

      assert_equal "  herb_helper  ;", actual
    end

    test "nil source" do
      assert_equal "", Herb.extract_ruby(nil)
    end

    test "an empty erb opener raises before extracting" do
      error = assert_raises(ArgumentError) { Herb.extract_ruby("<% x %>", erb_openers: [""]) }

      assert_equal "erb_openers entries must not be empty", error.message
    end
  end
end
