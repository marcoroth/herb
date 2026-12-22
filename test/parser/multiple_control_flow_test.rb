# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class MultipleControlFlowTest < Minitest::Spec
    include SnapshotUtils

    test "two blocks in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          list.each do |rows|
            rows.each_with_index do |row, row_index| %>
            <% snip %>
          <% end %>
        <% end %>
      ERB
    end

    test "two if blocks in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% if true; if true %>
          <p>content</p>
        <% end; end %>
      ERB
    end

    test "block and case in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.each do |item| case item.type %>
          <% when :a %>a<% when :b %>b<% end; end %>
      ERB
    end

    test "while and if in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% while running; if condition %>
          <span>processing</span>
        <% end; end %>
      ERB
    end

    test "closed blocks in same ERB tag should not error" do
      assert_parsed_snapshot(<<~ERB)
        <% if true; if true; puts "hello"; end; end; %>
      ERB
    end

    test "single block does not trigger error" do
      assert_parsed_snapshot(<<~ERB)
        <% list.each do |item| %>
          <%= item %>
        <% end %>
      ERB
    end

    test "until and if in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% until done; if ready %>
          <span>waiting</span>
        <% end; end %>
      ERB
    end

    test "for and block in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% for i in items; items.each do |item| %>
          <%= item %>
        <% end; end %>
      ERB
    end

    test "begin and if in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% begin; if condition %>
          <p>content</p>
        <% end; end %>
      ERB
    end

    test "unless and block in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% unless skip; items.each do |item| %>
          <%= item %>
        <% end; end %>
      ERB
    end

    test "case and block in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% case type; items.each do |item| %>
          <% when :a %>a
        <% end; end %>
      ERB
    end

    test "three unclosed blocks in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% if a; if b; if c %>
          <p>nested</p>
        <% end; end; end %>
      ERB
    end

    test "block with brace and do in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.map { |x| x.each do |y| %>
          <%= y %>
        <% end } %>
      ERB
    end

    test "two blocks closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.each do |item|; item.parts.each do |part|; puts part; end; end %>
      ERB
    end

    test "block and if closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.each do |item|; if item.valid?; puts item; end; end %>
      ERB
    end

    test "while and if closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% while running; if ready; process; end; end %>
      ERB
    end

    test "until and for closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% until done; for i in items; process(i); end; end %>
      ERB
    end

    test "case with when closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% case type; when :a; puts "a"; when :b; puts "b"; end %>
      ERB
    end

    test "begin with rescue closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% begin; risky_operation; rescue => e; handle(e); end %>
      ERB
    end

    test "unless and if closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% unless skip; if ready; process; end; end %>
      ERB
    end

    test "three blocks closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% if a; if b; if c; puts "deep"; end; end; end %>
      ERB
    end

    test "nested case inside block closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.each do |item|; case item.type; when :a; puts "a"; end; end %>
      ERB
    end

    test "begin with ensure closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% begin; do_work; ensure; cleanup; end %>
      ERB
    end

    test "block with brace closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% items.map { |x| x * 2 }; other.each { |y| puts y } %>
      ERB
    end

    test "postfix if does not trigger error" do
      assert_parsed_snapshot(<<~ERB)
        <% puts "hello" if condition %>
      ERB
    end

    test "postfix unless does not trigger error" do
      assert_parsed_snapshot(<<~ERB)
        <% puts "hello" unless skip %>
      ERB
    end

    test "ternary does not trigger error" do
      assert_parsed_snapshot(<<~ERB)
        <%= condition ? "yes" : "no" %>
      ERB
    end

    test "multi-line nested blocks closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          list.each do |rows|
            rows.each_with_index do |row, row_index|

            end
          end
        %>
      ERB
    end

    test "multi-line if with block closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          if condition
            items.each do |item|
              process(item)
            end
          end
        %>
      ERB
    end

    test "multi-line unless with block closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          unless skip
            items.each do |item|
              process(item)
            end
          end
        %>
      ERB
    end

    test "multi-line case closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          case type
          when :a
            handle_a
          when :b
            handle_b
          else
            handle_default
          end
        %>
      ERB
    end

    test "multi-line while closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          while running
            process
            check_condition
          end
        %>
      ERB
    end

    test "multi-line until closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          until done
            process
            increment
          end
        %>
      ERB
    end

    test "multi-line for closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          for item in items
            process(item)
          end
        %>
      ERB
    end

    test "multi-line begin rescue closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          begin
            risky_operation
          rescue StandardError => e
            handle_error(e)
          end
        %>
      ERB
    end

    test "multi-line begin rescue ensure closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          begin
            risky_operation
          rescue StandardError => e
            handle_error(e)
          ensure
            cleanup
          end
        %>
      ERB
    end

    test "multi-line begin rescue else ensure closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          begin
            risky_operation
          rescue StandardError => e
            handle_error(e)
          else
            success
          ensure
            cleanup
          end
        %>
      ERB
    end

    test "multi-line nested if elsif else closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          if condition_a
            handle_a
          elsif condition_b
            handle_b
          else
            handle_default
          end
        %>
      ERB
    end

    test "multi-line deeply nested blocks closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          if condition
            items.each do |item|
              case item.type
              when :a
                process_a(item)
              when :b
                process_b(item)
              end
            end
          end
        %>
      ERB
    end

    test "multi-line block with brace closed in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <%
          items.map { |item|
            item.transform
          }.each { |result|
            output(result)
          }
        %>
      ERB
    end

    test "case and when in same ERB tag" do
      template = <<~ERB
        <% case variable when "a" %>
          A
        <% when "b" %>
          B
        <% end %>
      ERB

      assert_parsed_snapshot(template, strict: true)
      assert_parsed_snapshot(template, strict: false)
    end

    test "case in pattern in same ERB tag" do
      template = <<~ERB
        <% case value in 1 %>
          One
        <% in 2 %>
          Two
        <% end %>
      ERB

      assert_parsed_snapshot(template, strict: true)
      assert_parsed_snapshot(template, strict: false)
    end

    test "case and when on newline in same ERB tag" do
      template = <<~ERB
        <% case variable
           when "a" %>
          A
        <% when "b" %>
          B
        <% end %>
      ERB

      assert_parsed_snapshot(template, strict: true)
      assert_parsed_snapshot(template, strict: false)
    end

    test "case in pattern on newline in same ERB tag" do
      template = <<~ERB
        <% case value
           in 1 %>
          One
        <% in 2 %>
          Two
        <% end %>
      ERB

      assert_parsed_snapshot(template, strict: true)
      assert_parsed_snapshot(template, strict: false)
    end

    test "case and when with a then keyword in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% case variable when "a" then %>
          A
        <% end %>
      ERB
    end

    test "case and when in separate ERB tags" do
      assert_parsed_snapshot(<<~ERB)
        <% case variable %>
        <% when "a" %>
          A
        <% end %>
      ERB
    end
    test "else and end in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% if a %>
          x
        <%
        else
          y
        end
        %>
      ERB
    end

    test "elsif and end in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% if a %>
          x
        <% elsif b
          y
        end %>
      ERB
    end

    test "when and end in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% case t %>
        <% when 1
          a
        end %>
      ERB
    end

    test "rescue and end in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% begin %>
          x
        <% rescue
          y
        end %>
      ERB
    end

    test "ensure and end in same ERB tag" do
      assert_parsed_snapshot(<<~ERB)
        <% begin %>
          x
        <% ensure
          y
        end %>
      ERB
    end
    test "escaped ERB tag with a continuation and an end" do
      assert_parsed_snapshot(<<~ERB)
        <%% if a %>x<%% else
          y
        end %>
      ERB
    end

    test "in after case and when in same ERB tag" do
      assert_parsed_snapshot(<<~ERB, strict: false)
        <% case variable when "a" %>
          A
        <% in "b" %>
          B
        <% end %>
      ERB
    end

    test "when after case in pattern in same ERB tag" do
      assert_parsed_snapshot(<<~ERB, strict: false)
        <% case value in 1 %>
          A
        <% when 2 %>
          B
        <% end %>
      ERB
    end

    test "else after case and when in same ERB tag" do
      assert_parsed_snapshot(<<~ERB, strict: false)
        <% case variable when "a" %>
          A
        <% else %>
          B
        <% end %>
      ERB
    end

    test "if/else inside case and when in same ERB tag" do
      assert_parsed_snapshot(<<~ERB, strict: false)
        <% case variable when "a" %>
          <% if condition %>
            A
          <% else %>
            B
          <% end %>
        <% when "c" %>
          C
        <% end %>
      ERB
    end

    test "else and end split across CRLF line endings in the same ERB tag" do
      assert_parsed_snapshot("<% if a %>x<% else\r\n  y\r\n end %>")
    end
  end
end
