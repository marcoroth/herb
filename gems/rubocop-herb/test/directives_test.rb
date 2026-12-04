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
