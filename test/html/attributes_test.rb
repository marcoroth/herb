# frozen_string_literal: true

require_relative "../test_helper"

require "yaml"

module HTML
  class AttributesTest < Minitest::Spec
    test "find returns the attribute of the element" do
      attribute = Herb::HTML::Attributes.find("a", "referrerpolicy")

      assert_equal "referrerpolicy", attribute.name
      assert_equal :enum, attribute.type
      assert_equal :referrer_policy, attribute.value_type
      assert_equal ["", "no-referrer", "no-referrer-when-downgrade", "origin", "origin-when-cross-origin", "same-origin", "strict-origin", "strict-origin-when-cross-origin", "unsafe-url"], attribute.values
      assert_equal "https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/a#referrerpolicy", attribute.docs
      refute_predicate attribute, :deprecated?
    end

    test "find falls back to global and ARIA attributes" do
      assert_equal :language, Herb::HTML::Attributes.find("div", "lang").value_type
      assert_equal :ids, Herb::HTML::Attributes.find("my-element", "aria-describedby").value_type
    end

    test "find prefers the attribute of the element over the global one" do
      assert_equal :link_relation, Herb::HTML::Attributes.find("a", "rel").value_type
      assert_equal :string, Herb::HTML::Attributes.find("div", "rel").value_type
    end

    test "find is case insensitive" do
      assert_equal "disabled", Herb::HTML::Attributes.find("INPUT", "Disabled").name
    end

    test "find returns nil for unknown attributes" do
      assert_nil Herb::HTML::Attributes.find("div", "href")
      assert_nil Herb::HTML::Attributes.find("div", "data-controller")
    end

    test "attributes know whether they are boolean or deprecated" do
      assert_predicate Herb::HTML::Attributes.find("audio", "loop"), :boolean?
      refute_predicate Herb::HTML::Attributes.find("marquee", "loop"), :boolean?
      assert_predicate Herb::HTML::Attributes.find("table", "bgcolor"), :deprecated?
    end

    test "deprecated attributes have a replacement" do
      assert_equal "Use the CSS `margin` property instead.", Herb::HTML::Attributes.find("table", "align").replacement
      assert_equal "Use the CSS `text-align` property instead.", Herb::HTML::Attributes.find("td", "align").replacement
      assert_nil Herb::HTML::Attributes.find("img", "width").replacement
    end

    test "find marks experimental attributes" do
      assert_predicate Herb::HTML::Attributes.find("iframe", "credentialless"), :experimental?
      refute_predicate Herb::HTML::Attributes.find("iframe", "src"), :experimental?
    end

    YAML.load_file(File.expand_path("../fixtures/validate_attributes.yml", __dir__)).fetch("attributes").each do |example|
      test "check_attribute: #{example.fetch("name")}" do
        warning = Herb::HTML::Attributes.check_attribute(*example.values_at("tag_name", "attribute_name", "value"))

        if example.fetch("warning")
          assert_equal example.fetch("warning"), warning.to_hash.transform_keys(&:to_s)
        else
          assert_nil warning
        end
      end
    end

    test "check_attribute only takes strings" do
      error = assert_raises(TypeError) { Herb::HTML::Attributes.check_attribute("td", "colspan", 2) }

      assert_equal "wrong argument type Integer (expected String)", error.message
    end

    test "a checked attribute can be turned into a diagnostic" do
      diagnostic = Herb::HTML::Attributes.check_attribute("td", "colspan", "two").to_diagnostic(template: "a.html.erb")

      assert_nil diagnostic.location
      assert_equal "`two` isn't a valid value for `colspan` on `<td>`. Use a whole number.", diagnostic.message
    end

    test "boolean_attribute? follows HTML and not Action View" do
      ["allowpaymentrequest", "checked", "customelementregistry", "disabled", "hidden", "Muted", "seamless", "sortable", "webkitdirectory"].each do |name|
        assert Herb::HTML::Util.boolean_attribute?(name), "Expected '#{name}' to be a boolean attribute"
      end

      ["class", "download", "indeterminate"].each do |name|
        refute Herb::HTML::Util.boolean_attribute?(name), "Expected '#{name}' to not be a boolean attribute"
      end
    end
  end
end
