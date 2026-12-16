# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"

module Engine
  class ERBCommentsTest < Minitest::Spec
    include SnapshotUtils

    test "inline ruby comment on same line" do
      template = %(<% if true %><% # Comment here %><% end %>)

      assert_compiled_snapshot(template)
    end

    test "inline ruby comment with newline" do
      template = "<% if true %><% # Comment here %>\n<% end %>"

      assert_compiled_snapshot(template)
    end

    test "inline ruby comment between code" do
      template = %(<% if true %><% # Comment here %><%= "hello" %><% end %>)

      assert_compiled_snapshot(template)
    end

    test "inline ruby comment before and between code" do
      template = %(<% # Comment here %><% if true %><% # Comment here %><%= "hello" %><% end %>)

      assert_compiled_snapshot(template)
    end

    test "inline ruby comment with spaces" do
      template = %(<%  # Comment %> <% code = "test" %><%= code %>)

      assert_compiled_snapshot(template)
    end

    test "inline ruby comment multiline" do
      template = "<% # Comment\nmore %> <% code = \"test\" %><%= code %>"

      assert_compiled_snapshot(template)
    end

    test "evaluation: inline ruby comment on same line" do
      template = %(<% if true %><% # Comment here %><% end %>)

      assert_evaluated_snapshot(template)
    end

    test "evaluation: inline ruby comment with newline" do
      template = "<% if true %><% # Comment here %>\n<% end %>"

      assert_evaluated_snapshot(template)
    end

    test "evaluation: inline ruby comment between code" do
      template = %(<% if true %><% # Comment here %><%= "hello" %><% end %>)

      assert_evaluated_snapshot(template)
    end

    test "evaluation: inline ruby comment before and between code" do
      template = %(<% # Comment here %><% if true %><% # Comment here %><%= "hello" %><% end %>)

      assert_evaluated_snapshot(template)
    end

    test "evaluation: inline ruby comment with spaces" do
      template = %(<%  # Comment %> <% code = "test" %><%= code %>)

      assert_evaluated_snapshot(template)
    end

    test "evaluation: inline ruby comment multiline" do
      template = "<% # Comment\nmore %> <% code = \"test\" %><%= code %>"

      assert_evaluated_snapshot(template, { more: "ignored" })
    end

    test "trailing comment in output tag" do
      template = %(<%= value # this is a comment %>)

      assert_compiled_snapshot(template)
    end

    test "trailing comment in output tag with method call" do
      template = %(<%= helper_method arg1, arg2 # trailing comment %>)

      assert_compiled_snapshot(template)
    end

    test "evaluation: trailing comment in output tag" do
      template = %(<%= value # this is a comment %>)

      assert_evaluated_snapshot(template, { value: "Hello World" })
    end

    test "evaluation: trailing comment in output tag with debug mode" do
      template = %(<%= value # this is a comment %>)

      assert_evaluated_snapshot(template, { value: "Hello World" }, visitors: [Herb::Engine::DebugVisitor.new])
    end

    test "trailing comment in escaped output tag" do
      template = %(<%== value # this is a comment %>)

      assert_compiled_snapshot(template)
    end

    test "evaluation: trailing comment in escaped output tag" do
      template = %(<%== value # this is a comment %>)

      assert_evaluated_snapshot(template, { value: "<b>Hello</b>" })
    end

    test "evaluation: standalone erb comment trims trailing newline" do
      template = "<%# comment %>\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: erb comment before code trims trailing newline" do
      template = "<%# comment %>\n<% if true %>content<% end %>"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: multiple erb comments trim trailing newlines" do
      template = "<%# comment1 %>\n<%# comment2 %>\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "a tag whose content is only comments keeps every line" do
      template = "<%\n  # a\n  # b\n%>\n<%= x %>\n"

      assert_compiled_snapshot(template)
    end

    test "a multi-line comment closed with content after it keeps the following line" do
      template = "<%#-- a\nb\nc\n--#%><div>hi</div>\n<%= z %>\n"

      assert_compiled_snapshot(template)
    end

    test "a comment followed by text keeps the line the text was written on" do
      template = "<%# comment %>\nhi\n"

      assert_compiled_snapshot(template)
    end

    test "erb comment lines preserve line count parity with erubi" do
      template = "<%# comment 1 %>\n<%# comment 2 %>\n<% code = 1 %>\n<%= code %>"

      assert_compiled_snapshot(template)
      assert_erubi_line_parity(template)
    end

    test "evaluation: a nested output tag inside a comment is not evaluated" do
      template = %(<%# a <%= 1 + 1 %>)

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: a nested statement tag inside a comment is not evaluated" do
      template = %(<%# a <% raise "boom" %>)

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: trailing comment in an output tag before a same-line end tag" do
      assert_evaluated_snapshot(%(<% if true %><%= "a" # comment %><% end %>))
    end

    test "evaluation: trailing comment with extra whitespace before a same-line end tag" do
      assert_evaluated_snapshot(%(<% if true %><%= "a" #   herb:debug   disable %><% end %>))
    end

    test "evaluation: trailing comment in a block tag before a same-line end tag" do
      assert_evaluated_snapshot(%(<% [1, 2].each do |item| # comment %><%= item %><% end %>))
    end

    test "evaluation: trailing comment in an else tag before a same-line end tag" do
      assert_evaluated_snapshot(%(<% if false %>a<% else # comment %>b<% end %>))
    end

    test "evaluation: standalone inline ruby comment trims trailing newline" do
      template = "<% # a comment %>\nhi\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: indented standalone inline ruby comment trims leading whitespace and trailing newline" do
      template = "  <% # a comment %>\nhi\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: indented statement tag after indented erb comment trims its own line" do
      template = "  <%# a comment %>\n  <% a = 1 %>\n  hi\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: indented statement tag after indented erb comment inside block trims its own line" do
      template = "<% if true %>\n  <%# a comment %>\n  <% a = 1 %>\n  hi\n<% end %>\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: inline ruby comment before output tag does not trim following newline" do
      template = "<% # c %><%= 'x' %>\ny"

      assert_equal "x\ny", eval(Herb::Engine.new(template).src)
    end

    test "evaluation: inline ruby comment before right-trimmed output tag preserves output right trim" do
      template = "<% # c %><%= 'x' -%>\ny"

      assert_equal "xy", eval(Herb::Engine.new(template).src)
    end

    test "evaluation: adjacent inline ruby comments before statement tag preserve line numbers" do
      template = "<% # a %><% # b %><% a = 1 %>\n<%= __LINE__ %>"

      assert_equal "2", eval(Herb::Engine.new(template).src)
    end

    test "evaluation: left-trimmed standalone inline ruby comment trims trailing newline" do
      template = "<%-# a comment %>\nhi\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end

    test "evaluation: erb comment before output tag keeps the following newline" do
      template = "<%# a comment %><%= 1 %>\ny\n"

      assert_evaluated_snapshot(template, enforce_erubi_equality: true)
    end
  end
end
