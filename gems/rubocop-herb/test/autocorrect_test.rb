# frozen_string_literal: true

require_relative "test_helper"
require "erb"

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

  test "rejects conflicting edits but keeps other safe corrections" do
    write_config(<<~YAML)
      Custom/RemoveSeparators:
        Enabled: true
      Layout/SpaceAroundOperators:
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
      end
    RUBY
    template = "<%= '%ab>' %><%= x=1 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-A", "--require", "./custom_cop.rb", "example.html.erb")

    assert_equal 1, status, output
    assert_empty error
    assert_equal "<%= '%ab>' %><%= x = 1 %>\n", read("example.html.erb")
    assert_equal "%ab>1\n", ERB.new(read("example.html.erb")).result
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
