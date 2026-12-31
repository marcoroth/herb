import { describe, test, expect } from "vitest"

import { getSVGElement, getSVGAttribute, getMathMLElement, getMathMLAttribute } from "../src/svg-mathml.js"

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
