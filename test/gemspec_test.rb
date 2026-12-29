# frozen_string_literal: true

require_relative "test_helper"

class GemspecTest < Minitest::Spec
  let(:files) { Gem::Specification.load("herb.gemspec").files }

  test "packages Prism's license with the vendored C sources" do
    assert_equal ["vendor/prism/LICENSE.md"], files.grep(%r{\Avendor/}).grep_v(/\.[ch]\z/)
  end
end
