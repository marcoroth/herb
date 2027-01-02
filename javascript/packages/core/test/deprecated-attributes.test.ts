import { describe, test, expect } from "vitest"

import { getRenamedAttribute } from "../src/deprecated-attributes.js"
import { HTML_ARIA_ATTRIBUTES, HTML_ELEMENT_ATTRIBUTES, HTML_GLOBAL_ATTRIBUTES, getHTMLAttribute } from "../src/html-attributes.js"
import { getHTMLElement } from "../src/html-elements.js"
import { MATHML_ELEMENT_ATTRIBUTES, MATHML_GLOBAL_ATTRIBUTES, SVG_ELEMENT_ATTRIBUTES, SVG_GLOBAL_ATTRIBUTES, getMathMLElement, getSVGAttribute, getSVGElement } from "../src/svg-mathml.js"

describe("replacement", () => {
  test("depends on the element", () => {
    expect(getHTMLAttribute("table", "align")?.replacement).toBe("Use the CSS `margin` property instead.")
    expect(getHTMLAttribute("td", "align")?.replacement).toBe("Use the CSS `text-align` property instead.")
    expect(getSVGAttribute("use", "xlink:href")?.replacement).toBe("Use the `href` attribute instead.")
  })

  test("is null for attributes that aren't deprecated", () => {
    expect(getHTMLAttribute("img", "width")?.replacement).toBeNull()
  })

  test("is set for every deprecated attribute, except for the ones of obsolete elements and scoped styles", () => {
    const vocabularies = [
      [HTML_ELEMENT_ATTRIBUTES, [...HTML_GLOBAL_ATTRIBUTES, ...HTML_ARIA_ATTRIBUTES], getHTMLElement],
      [SVG_ELEMENT_ATTRIBUTES, SVG_GLOBAL_ATTRIBUTES, getSVGElement],
      [MATHML_ELEMENT_ATTRIBUTES, MATHML_GLOBAL_ATTRIBUTES, getMathMLElement],
    ] as const

    const missing = vocabularies.flatMap(([elements, globals, getElement]) =>
      [...elements, ["*", globals] as const]
        .filter(([element]) => !getElement(element)?.isDeprecated)
        .flatMap(([element, attributes]) => attributes
          .filter(attribute => attribute.isDeprecated && attribute.replacement === null)
          .map(attribute => `${element}[${attribute.name}]`)))

    expect(missing).toEqual(["style[scoped]"])
  })
})

describe("getRenamedAttribute", () => {
  test("returns the attribute that takes the same value", () => {
    expect(getRenamedAttribute("use", "xlink:href")).toBe("href")
    expect(getRenamedAttribute("IFRAME", "MozAllowFullscreen")).toBe("allowfullscreen")
    expect(getRenamedAttribute("iframe", "webkitallowfullscreen")).toBe("allowfullscreen")
    expect(getRenamedAttribute("a", "name")).toBe("id")
  })

  test("returns null without such an attribute", () => {
    expect(getRenamedAttribute("img", "name")).toBeNull()
    expect(getRenamedAttribute("td", "align")).toBeNull()
    expect(getRenamedAttribute("td", "constructor")).toBeNull()
  })
})
