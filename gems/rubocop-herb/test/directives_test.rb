# frozen_string_literal: true

require_relative "test_helper"

class RuboCopHerbDirectivesTest < Minitest::Spec
  include RuboCopHerbTestHelpers

  test "honors disable and enable directives in ERB comments" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = <<~ERB
      <p>Caf\u00e9</p><%# rubocop:disable Layout/SpaceAroundOperators %>
      <%= x=1 %>
      <%# rubocop:enable Layout/SpaceAroundOperators %>
      <%= y=2 %>
    ERB
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub("y=2", "y = 2"), read("example.html.erb")
  end

  test "does not let a same-line directive hide later Ruby tags" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Style/StringLiterals:
        Enabled: true
    YAML
    template = "<%# rubocop:todo Layout/SpaceAroundOperators %><%= x=1 %><%= \"hello\" %>\n<%= y=2 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub('"hello"', "'hello'").sub("y=2", "y = 2"), read("example.html.erb")
  end

  test "honors directives in Ruby comment tags" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = "<% # rubocop:disable Layout/SpaceAroundOperators %>\n<%= x=1 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template, read("example.html.erb")
  end

  test "honors Ruby comment directives after a local assignment in an earlier tag" do
    write_config(<<~YAML)
      Style/StringLiterals:
        Enabled: true
    YAML
    template = <<~ERB
      <% x = 4 %>
      <% x /2; puts "hello" # rubocop:disable Style/StringLiterals %>
      <%= "world" %>
    ERB
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub('"world"', "'world'"), read("example.html.erb")
  end

  test "finds a Ruby comment directive after another Ruby comment on the same line" do
    write_config(<<~YAML)
      Style/StringLiterals:
        Enabled: true
    YAML
    template = "<% # note %><%= \"hello\" # rubocop:disable Style/StringLiterals %>\n<%= \"world\" %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub('"world"', "'world'"), read("example.html.erb")
  end

  test "honors disable-next directives without losing the following statement" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = "<%# rubocop:disable-next Layout/SpaceAroundOperators %>\n<%= x=1 %>\n<%= y=2 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub("y=2", "y = 2"), read("example.html.erb")
  end

  test "reports redundant disable directives in ERB comments without corrupting the tag" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Lint/RedundantCopDisableDirective:
        Enabled: true
    YAML
    template = <<~ERB
      <%# rubocop:disable Layout/SpaceAroundOperators %>
      <%= x = 1 %>
      <%= y = 2 %> <%# rubocop:disable Layout/SpaceAroundOperators %>
    ERB
    write("example.html.erb", template)

    output, error, status = run_rubocop("example.html.erb")

    refute_equal 0, status
    assert_empty error
    assert_includes output, "Lint/RedundantCopDisableDirective"
    assert_includes output, "example.html.erb:1:"
    assert_includes output, "example.html.erb:3:"

    _output, error, status = run_rubocop("-a", "example.html.erb")

    refute_equal 0, status
    assert_empty error
    assert_equal template, read("example.html.erb")
  end

  test "honors inline disable directives in ERB comments" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = "<%= x=1 %> <%# rubocop:disable Layout/SpaceAroundOperators %>\n<%= y=2 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub("y=2", "y = 2"), read("example.html.erb")
  end

  test "honors directives in multi-line and trim ERB comments" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = <<~ERB
      <%#
        # rubocop:disable Layout/SpaceAroundOperators
      %>
      <%= x=1 %>
      <%#- rubocop:enable Layout/SpaceAroundOperators -%>
      <%= y=2 %>
    ERB
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub("y=2", "y = 2"), read("example.html.erb")
  end

  test "reports redundant enable and pop directives in ERB comments without corrupting the tag" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Lint/RedundantCopEnableDirective:
        Enabled: true
    YAML
    template = "<%# rubocop:enable Layout/SpaceAroundOperators %>\n<%# rubocop:pop %>\n<%= x = 1 %>\n"
    write("example.html.erb", template)

    output, error, status = run_rubocop("example.html.erb")

    refute_equal 0, status
    assert_empty error
    assert_includes output, "Lint/RedundantCopEnableDirective"
    assert_includes output, "example.html.erb:1:"
    assert_includes output, "example.html.erb:2:"

    _output, error, status = run_rubocop("-a", "example.html.erb")

    refute_equal 0, status
    assert_empty error
    assert_equal template, read("example.html.erb")
  end

  test "reports exact cop name columns for redundant enable directives without a Ruby AST" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Lint/RedundantCopEnableDirective:
        Enabled: true
    YAML
    template = <<~ERB
      <p>Café</p>
      <%#- rubocop:enable Layout/SpaceAroundOperators -%>
      <%#
        # rubocop:enable Layout/SpaceAroundOperators
        rubocop:enable Layout/SpaceAroundOperators
      rubocop:enable Layout/SpaceAroundOperators
      rubocop:pop
      %>
    ERB
    write("example.html.erb", template.gsub("\n", "\r\n"))

    output, error, status = run_rubocop("--format", "simple", "example.html.erb")

    assert_equal 1, status, output
    assert_empty error
    [[2, 21], [4, 20], [5, 18], [6, 16], [7, 1]].each do |line, column|
      assert_match(%r{#{line}: *#{column}: .*Lint/RedundantCopEnableDirective}, output)
    end
  end

  test "reports redundant disable directives in comment-only Ruby" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
      Lint/RedundantCopDisableDirective:
        Enabled: true
    YAML
    write("example.html.erb", "<% # rubocop:disable Layout/SpaceAroundOperators %>\n")

    output, error, status = run_rubocop("example.html.erb")

    assert_equal 1, status, output
    assert_empty error
    assert_includes output, "Lint/RedundantCopDisableDirective"
  end

  test "ignores directives in strings markup and escaped tags" do
    write_config(<<~YAML)
      Layout/SpaceAroundOperators:
        Enabled: true
    YAML
    template = <<~ERB
      <p># rubocop:disable Layout/SpaceAroundOperators</p>
      <%%# rubocop:disable Layout/SpaceAroundOperators %>
      <%= '# rubocop:disable Layout/SpaceAroundOperators' %>
      <%= x=1 %>
    ERB
    write("example.html.erb", template)

    output, error, status = run_rubocop("-a", "example.html.erb")

    assert_equal 0, status, output
    assert_empty error
    assert_equal template.sub("x=1", "x = 1"), read("example.html.erb")
  end
end
