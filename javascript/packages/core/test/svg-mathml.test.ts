import { describe, test, expect } from "vitest"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_IN_TEXT_ELEMENTS,
  MATHML_TEXT_INTEGRATION_POINTS,
  SVG_HTML_INTEGRATION_POINTS,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
} from "../src/svg-mathml.js"

describe("getSVGElement and getMathMLElement", () => {
  test("return the element with the case it has in the DOM", () => {
    expect(getSVGElement("lineargradient")).toEqual({
      name: "linearGradient",
      description: "Linear gradient",
      docs: "https://developer.mozilla.org/docs/Web/SVG/Reference/Element/linearGradient",
      isDeprecated: false,
    })

    expect(getMathMLElement("MFRAC")?.name).toBe("mfrac")
  })

  test("return null for elements of another language", () => {
    expect(getSVGElement("div")).toBeNull()
    expect(getMathMLElement("path")).toBeNull()
  })
})

describe("integration points", () => {
  test("list the elements of SVG and MathML that hold HTML", () => {
    expect([...SVG_HTML_INTEGRATION_POINTS]).toEqual(["desc", "foreignobject", "title"])
    expect([...MATHML_TEXT_INTEGRATION_POINTS]).toEqual(["mi", "mn", "mo", "ms", "mtext"])
    expect([...MATHML_HTML_INTEGRATION_POINT_ENCODINGS]).toEqual([["annotation-xml", ["text/html", "application/xhtml+xml"]]])
  })

  test("list the elements that are still MathML inside of a text integration point", () => {
    expect([...MATHML_IN_TEXT_ELEMENTS]).toEqual(["malignmark", "mglyph"])
  })
})

describe("getSVGAttribute and getMathMLAttribute", () => {
  test("return the attribute with the case it has in the DOM", () => {
    expect(getSVGAttribute("clippath", "clippathunits")).toEqual({
      name: "clipPathUnits",
      description: "Coordinate system for the contents of the clipping path",
      docs: "https://developer.mozilla.org/docs/Web/SVG/Reference/Attribute/clipPathUnits",
      type: "enum",
      valueType: "units",
      valueDescription: null,
      values: ["userSpaceOnUse", "objectBoundingBox"],
      suggestions: [],
      isDeprecated: false,
      replacement: null,
      isExperimental: false,
    })
  })

  test("prefer the attribute of the element over the global one", () => {
    expect(getSVGAttribute("path", "fill")?.valueType).toBe("paint")
    expect(getSVGAttribute("animate", "fill")?.values).toEqual(["freeze", "remove"])
  })

  test("fall back to global and ARIA attributes", () => {
    expect(getSVGAttribute("path", "stroke-width")?.valueType).toBe("length")
    expect(getSVGAttribute("svg", "aria-labelledby")?.valueType).toBe("ids")
    expect(getMathMLAttribute("mfrac", "displaystyle")?.valueType).toBe("true_false")
    expect(getSVGAttribute("mask", "mask-type")?.suggestions).toEqual(["luminance", "alpha"])
    expect(getMathMLAttribute("math", "role")?.description).toBe("ARIA role of the element")
  })

  test("return null for attributes the element doesn't have", () => {
    expect(getSVGAttribute("circle", "viewBox")).toBeNull()
    expect(getMathMLAttribute("mi", "linethickness")).toBeNull()
  })
})
