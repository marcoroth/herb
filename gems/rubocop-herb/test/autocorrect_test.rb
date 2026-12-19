# frozen_string_literal: true

require_relative "test_helper"
require "erb"
require "json"

class RuboCopHerbAutocorrectTest < Minitest::Spec
  include RuboCopHerbTestHelpers

  test "autocorrects only the embedded Ruby" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    write("example.html.erb", "<div>Café <%= x=1 %></div>\n")

    _output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status
    assert_empty error
    assert_equal "<div>Café <%= x = 1 %></div>\n", read("example.html.erb")
  end

  test "never autocorrects markup between ERB tags" do
    write_config(<<~YAML)
      Layout/ExtraSpacing:
        Enabled: true
    YAML
    write("example.html.erb", "<p>Café</p> <%= a %>   <%= b %>\n<%= c  + d %>\n")

    run_rubocop("-A", "example.html.erb")

    assert_equal "<p>Café</p> <%= a %>   <%= b %>\n<%= c + d %>\n", read("example.html.erb")
  end

  test "rejects corrections that create a closing delimiter but still corrects other Ruby" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Style/RedundantStringEscape:
        Enabled: true
    YAML
    template = "<p>Café</p><%= \"%\\>\" %><%= x=1 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-A", "example.html.erb")

    assert_equal 1, status, output
    assert_empty error
    assert_includes output, "Style/RedundantStringEscape"
    assert_equal template.sub("x=1", "x = 1"), read("example.html.erb")
  end

  test "reports Ruby offenses at the correct coordinates in CRLF templates" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    write("example.html.erb", "#{"\r\n" * 5}<%= x=1 %>\r\n")

    output, error, status = run_rubocop("example.html.erb")

    assert_equal 1, status, output
    assert_empty error
    assert_includes output, "example.html.erb:6:6:"
    assert_includes output, "Layout/SpaceAroundOperators"
  end

  test "reports a correction as applied even when its diagnostic overlaps rejected edits" do
    write_config(<<~YAML)
      Custom/RemoveSeparators:
        Enabled: true
      Custom/NormalizeQuotes:
        Enabled: true
    YAML
    write("custom_cop.rb", <<~RUBY)
      module RuboCop::Cop::Custom
        class RemoveSeparators < RuboCop::Cop::Base
          extend RuboCop::Cop::AutoCorrector
          MSG = "Remove separator."

          def on_str(node)
            range = node.source_range
            [2, 3].each do |offset|
              first = range.begin_pos + offset
              letter = range.with(begin_pos: first, end_pos: first + 1)
              add_offense(letter) { |corrector| corrector.remove(letter) }
            end
          end
        end

        class NormalizeQuotes < RuboCop::Cop::Base
          extend RuboCop::Cop::AutoCorrector
          MSG = "Use double quotes."

          def on_str(node)
            range = node.source_range
            return unless range.source.start_with?("'")

            add_offense(node) do |corrector|
              corrector.replace(range.begin.resize(1), '"')
              corrector.replace(range.end.adjust(begin_pos: -1), '"')
            end
          end
        end
      end
    RUBY
    write("example.html.erb", "<%= '%ab>' %>\n")

    output, error, status = run_rubocop("-A", "--format", "json", "--require", "./custom_cop.rb", "example.html.erb")

    assert_empty error
    assert_equal 1, status, output
    assert_equal "<%= \"%ab>\" %>\n", read("example.html.erb")
    offenses = JSON.parse(output).fetch("files").first.fetch("offenses").group_by { |offense| offense.fetch("cop_name") }
    quotes = offenses.fetch("Custom/NormalizeQuotes").map { |offense| offense.fetch("corrected") }
    separators = offenses.fetch("Custom/RemoveSeparators").map { |offense| offense.values_at("corrected", "correctable") }
    assert_equal [true], quotes
    assert_equal [[false, false], [false, false]], separators
  end

  test "rejects whole conflicting corrections without changing rendered output" do
    write_config(<<~YAML)
      Custom/RemovePairedSeparators:
        Enabled: true
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    write("custom_cop.rb", <<~RUBY)
      module RuboCop::Cop::Custom
        class RemovePairedSeparators < RuboCop::Cop::Base
          extend RuboCop::Cop::AutoCorrector
          MSG = "Remove separator from both strings."

          def on_send(node)
            receiver, method, argument = *node
            return unless method == :delete
            return unless ["%ab>", "%abc>"].include?(receiver.value)

            width = receiver.value.length - 3

            2.times do |index|
              first = receiver.source_range.begin.adjust(begin_pos: 2 + index, end_pos: 2 + index + width)
              argument_offset = 1 + index * width
              letter = argument.source_range.begin.adjust(begin_pos: argument_offset, end_pos: argument_offset + 1)
              add_offense(letter) do |corrector|
                corrector.remove(first)
                corrector.remove(letter)
              end
            end
          end
        end
      end
    RUBY
    # With three separators, the overlapping receiver deletions coalesce during collation.
    ["ab", "abc"].each do |letters|
      template = "<%= '%#{letters}>'.delete('#{letters}') %><%= x=1 %>\n"
      write("example.html.erb", template)

      output, error, status = run_rubocop("-A", "--require", "./custom_cop.rb", "example.html.erb")

      assert_empty error
      assert_equal 1, status, output
      corrected = read("example.html.erb")
      assert_equal template.sub("x=1", "x = 1"), corrected
      assert_equal ERB.new(template).result, ERB.new(corrected).result
    end
  end

  test "does not remove returns before template output" do
    write_config(<<~YAML)
      Style/RedundantReturn:
        Enabled: true
    YAML
    template = "<% greeting = lambda do %><% return 'Hi' %>ignored<% end %><%= greeting.call %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template, read("example.html.erb")
    assert_equal "Hi\n", ERB.new(read("example.html.erb")).result
  end

  test "still corrects redundant returns in ordinary Ruby" do
    write_config(<<~YAML)
      Style/RedundantReturn:
        Enabled: true
    YAML
    write("example.rb", "def greeting\n  return 'Hi'\nend\n")

    output, error, status = run_rubocop("-a", "example.rb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal "def greeting\n  'Hi'\nend\n", read("example.rb")
  end

  test "does not remove assignments consumed by output tags" do
    write_config(<<~YAML)
      Style/RedundantAssignment:
        Enabled: true
    YAML
    template = "<% def greeting %><% x = 'Hi' %><%= x %><% end %><%= greeting %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template, read("example.html.erb")
    assert_equal "HiHi\n", ERB.new(read("example.html.erb"), eoutvar: "@output").result(Object.new.instance_eval { binding })
  end

  test "does not remove begin and end across template tags" do
    write_config(<<~YAML)
      Style/RedundantBegin:
        Enabled: true
    YAML
    template = "<% begin %>Hi<%= 'there' %><% end %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template, read("example.html.erb")
    assert_equal "Hithere\n", ERB.new(read("example.html.erb")).result
  end
end
