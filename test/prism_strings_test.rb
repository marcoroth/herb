# frozen_string_literal: true

require_relative "test_helper"

class PrismStringsTest < Minitest::Spec
  test "static_value joins the parts of a string with no dynamic part" do
    values = ['"a"', '"a" "b"', '%q(a) \'b\' "c"', '"" ""', '"a" "b#{c}"', '"a#@b"', ":a", "nil"].to_h { |source|
      [source, Herb::PrismStrings.static_value(Prism.parse(source).value.statements.body.first)]
    }

    assert_equal(
      { '"a"' => "a", '"a" "b"' => "ab", '%q(a) \'b\' "c"' => "abc", '"" ""' => "", '"a" "b#{c}"' => nil, '"a#@b"' => nil, ":a" => nil, "nil" => nil },
      values
    )
  end
end
