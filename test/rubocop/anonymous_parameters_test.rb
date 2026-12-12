# frozen_string_literal: true

# TODO: Go back to `require_relative "../test_helper"` and drop the `test` alias below once https://github.com/rubocop/rubocop-ast/pull/420 is released.
require "maxitest/autorun"
require "rubocop"
require_relative "../../rubocop/cop/herb/anonymous_parameters"

Minitest::Spec::DSL.send(:alias_method, :test, :it)

class AnonymousParametersCopTest < Minitest::Spec
  test "registers an offense for an anonymous block parameter" do
    offenses = investigate(<<~RUBY)
      def channel(name, &)
        report.channel(name, &)
      end
    RUBY

    assert_equal 1, offenses.size
    assert_equal "Name the `&` parameter. Tapioca before v0.20.0 generates invalid RBIs for anonymous parameters.", offenses.first.message
    assert_equal 1, offenses.first.line
    assert_equal "&", offenses.first.location.source
  end

  test "registers an offense for an anonymous rest parameter" do
    offenses = investigate(<<~RUBY)
      def add_scope(kind, *)
      end
    RUBY

    assert_equal 1, offenses.size
    assert_equal "Name the `*` parameter. Tapioca before v0.20.0 generates invalid RBIs for anonymous parameters.", offenses.first.message
  end

  test "registers an offense for an anonymous keyword rest parameter" do
    offenses = investigate(<<~RUBY)
      def parse(_source, **)
      end
    RUBY

    assert_equal 1, offenses.size
    assert_equal "Name the `**` parameter. Tapioca before v0.20.0 generates invalid RBIs for anonymous parameters.", offenses.first.message
  end

  test "registers an offense for every anonymous parameter" do
    offenses = investigate(<<~RUBY)
      def new(*, **, &)
        super
      end
    RUBY

    assert_equal(["*", "**", "&"], offenses.map { |offense| offense.location.source })
  end

  test "registers an offense on a singleton method" do
    offenses = investigate(<<~RUBY)
      def self.parse(_source, **)
      end
    RUBY

    assert_equal 1, offenses.size
  end

  test "does not register an offense for named parameters" do
    offenses = investigate(<<~RUBY)
      def new(*args, **options, &block)
        super
      end

      def parse(_source, **_options)
      end
    RUBY

    assert_empty offenses
  end

  test "does not register an offense for argument forwarding" do
    offenses = investigate(<<~RUBY)
      def render(...)
        super
      end
    RUBY

    assert_empty offenses
  end

  test "does not register an offense for anonymous parameters in blocks" do
    offenses = investigate(<<~RUBY)
      items.each { |item, *| puts item }
    RUBY

    assert_empty offenses
  end

  private

  def investigate(source)
    config = RuboCop::Config.new({ "Herb/AnonymousParameters" => { "Enabled" => true } })
    cop = RuboCop::Cop::Herb::AnonymousParameters.new(config)
    processed_source = RuboCop::ProcessedSource.new(source, 3.2)
    commissioner = RuboCop::Cop::Commissioner.new([cop], [], raise_error: true)

    commissioner.investigate(processed_source).offenses
  end
end
