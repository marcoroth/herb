# frozen_string_literal: true

require_relative "../test_helper"

module HTML
  class SVGMathMLTest < Minitest::Spec
    SVG = Herb::HTML::SVG
    MathML = Herb::HTML::MathML

    test "find_element returns the element with the case it has in the DOM" do
      expected = Herb::HTML::ForeignElement.new("linearGradient", "Linear gradient", "https://developer.mozilla.org/docs/Web/SVG/Reference/Element/linearGradient", false)

      assert_equal expected, SVG.find_element("linearGradient")
      assert_equal expected, SVG.find_element("lineargradient")
      assert_equal "mfrac", MathML.find_element("MFRAC").name
    end

    test "find_element returns nil for elements of another language" do
      assert_nil SVG.find_element("div")
      assert_nil SVG.find_element("mfrac")
      assert_nil MathML.find_element("path")
    end

    test "integration points are the elements that hold HTML" do
      assert_equal ["desc", "foreignobject", "title"], SVG::HTML_INTEGRATION_POINTS
      assert_equal ["mi", "mn", "mo", "ms", "mtext"], MathML::TEXT_INTEGRATION_POINTS
    end

    test "elements know whether they are deprecated" do
      assert_predicate SVG.find_element("tref"), :deprecated?
      refute_predicate SVG.find_element("path"), :deprecated?
      assert_predicate MathML.find_element("mfenced"), :deprecated?
    end

    test "find_attribute returns the attribute with the case it has in the DOM" do
      attribute = SVG.find_attribute("svg", "viewbox")

      assert_equal "viewBox", attribute.name
      assert_equal :view_box, attribute.value_type
      assert_equal "https://developer.mozilla.org/docs/Web/SVG/Reference/Attribute/viewBox", attribute.docs
      assert_equal "clipPathUnits", SVG.find_attribute("clippath", "CLIPPATHUNITS").name
    end

    test "find_attribute prefers the attribute of the element over the global one" do
      assert_equal :paint, SVG.find_attribute("path", "fill").value_type
      assert_equal ["freeze", "remove"], SVG.find_attribute("animate", "fill").values
    end

    test "find_attribute returns what the attribute means for the element" do
      assert_equal ["matrix", "saturate", "hueRotate", "luminanceToAlpha"], SVG.find_attribute("feColorMatrix", "type").values
      assert_equal ["fractalNoise", "turbulence"], SVG.find_attribute("feTurbulence", "type").values
      assert_equal :mime_type, SVG.find_attribute("style", "type").value_type
    end

    test "find_attribute falls back to global and ARIA attributes" do
      assert_equal :length, SVG.find_attribute("path", "stroke-width").value_type
      assert_equal :ids, SVG.find_attribute("svg", "aria-labelledby").value_type
      assert_equal :true_false, MathML.find_attribute("mfrac", "displaystyle").value_type
      assert_equal ["luminance", "alpha"], SVG.find_attribute("mask", "mask-type").suggestions
      assert_equal "ARIA role of the element", MathML.find_attribute("math", "role").description
    end

    test "find_attribute returns nil for attributes the element doesn't have" do
      assert_nil SVG.find_attribute("circle", "viewBox")
      assert_nil MathML.find_attribute("mi", "linethickness")
    end

    test "attributes know whether they are deprecated or experimental" do
      assert_predicate SVG.find_attribute("use", "xlink:href"), :deprecated?
      assert_predicate SVG.find_attribute("image", "fetchpriority"), :experimental?
      assert_predicate MathML.find_attribute("mfrac", "numalign"), :deprecated?
    end

    test "deprecated attributes have a replacement" do
      assert_equal "Use the `href` attribute instead.", SVG.find_attribute("use", "xlink:href").replacement
      assert_nil SVG.find_attribute("use", "href").replacement
    end

    test "attributes of HTML don't include the ones of SVG and MathML" do
      assert_nil Herb::HTML::Attributes.find("svg", "viewBox")
    end
  end
end
