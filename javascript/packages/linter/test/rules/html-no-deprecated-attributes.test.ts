import dedent from "dedent"
import { describe, test, expect } from "vitest"
import { HTML_ARIA_ATTRIBUTES, HTML_ELEMENT_ATTRIBUTES, HTML_GLOBAL_ATTRIBUTES, MATHML_ELEMENT_ATTRIBUTES, MATHML_GLOBAL_ATTRIBUTES, SVG_ELEMENT_ATTRIBUTES, SVG_GLOBAL_ATTRIBUTES, getHTMLElement, getMathMLElement, getSVGElement } from "@herb-tools/core"
import { HTMLNoDeprecatedAttributesRule, deprecatedAttributeReplacement } from "../../src/rules/html-no-deprecated-attributes.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(HTMLNoDeprecatedAttributesRule)

const PARTIAL = "app/views/shared/_icon.html.erb"

describe("html-no-deprecated-attributes", () => {
  describe("valid attributes", () => {
    test("passes for a table without deprecated attributes", () => {
      expectNoOffenses(dedent`
        <table class="products">
          <tr>
            <td class="price"><%= product.price %></td>
          </tr>
        </table>
      `)
    })

    test("passes for an attribute that is only deprecated on other elements", () => {
      expectNoOffenses(dedent`
        <img src="/logo.png" alt="Logo" width="100" height="50">
        <input name="email" type="email">
        <th scope="col" abbr="Price">Price per unit</th>
        <ol type="a"><li>First</li></ol>
      `)
    })

    test("passes for the attributes of an obsolete element", () => {
      expectNoOffenses(`<font color="red" size="2">Warning</font>`)
    })

    test("passes for an unknown attribute, a custom element and a data attribute", () => {
      expectNoOffenses(`<my-table bgcolor="red" data-align="left" unknown></my-table>`)
    })

    test("passes for the scoped styles of Herb", () => {
      expectNoOffenses(`<style scoped>.card { color: red; }</style>`)
    })

    test("passes for a dynamic attribute name", () => {
      expectNoOffenses(`<td data-<%= name %>="top"></td>`)
    })

    test("passes for a deprecated attribute inside an ERB comment", () => {
      expectNoOffenses(`<%# <table bgcolor="red"> %>`)
    })
  })

  describe("HTML", () => {
    test("fails for presentational attributes", () => {
      expectError("The `cellpadding` attribute is deprecated on `<table>`. Set the CSS `padding` property on the cells instead.", [1, 7])
      expectError("The `bgcolor` attribute is deprecated on `<table>`. Use the CSS `background-color` property instead.", [1, 23])
      expectError("The `valign` attribute is deprecated on `<td>`. Use the CSS `vertical-align` property instead.", [3, 8])

      assertOffenses(dedent`
        <table cellpadding="4" bgcolor="#eee">
          <tr>
            <td valign="top"><%= product.price %></td>
          </tr>
        </table>
      `)
    })

    test("fails with advice that depends on the element", () => {
      expectError("The `align` attribute is deprecated on `<table>`. Use the CSS `margin` property instead.")
      expectError("The `align` attribute is deprecated on `<td>`. Use the CSS `text-align` property instead.")
      expectError("The `align` attribute is deprecated on `<img>`. Use the CSS `float` or `vertical-align` property instead.")

      assertOffenses(`<table align="center"><tr><td align="right"><img src="/a.png" alt="A" align="left"></td></tr></table>`)
    })

    test("fails for an attribute without a replacement", () => {
      expectError("The `aria-grabbed` attribute is deprecated on `<div>`. Remove it, it has no replacement.")

      assertOffenses(`<div aria-grabbed="true"></div>`)
    })

    test("fails for uppercase names, a missing value and a dynamic value", () => {
      expectError("The `BGCOLOR` attribute is deprecated on `<TABLE>`. Use the CSS `background-color` property instead.")
      expectError("The `nowrap` attribute is deprecated on `<td>`. Set the CSS `white-space` property to `nowrap` instead.")
      expectError("The `width` attribute is deprecated on `<td>`. Use the CSS `width` property instead.")

      assertOffenses(`<TABLE BGCOLOR="red"><tr><td nowrap width="<%= width %>"></td></tr></TABLE>`)
    })

    test("fails for an attribute in a conditional", () => {
      expectError("The `align` attribute is deprecated on `<p>`. Use the CSS `text-align` property instead.")

      assertOffenses(`<p <% if centered? %>align="center"<% end %>>Text</p>`)
    })

    test("fails for another attribute on a scoped style", () => {
      expectError("The `type` attribute is deprecated on `<style>`. Remove it, styles are CSS by default.")

      assertOffenses(`<style scoped type="text/css">.card { color: red; }</style>`)
    })
  })

  describe("Action View helpers", () => {
    test("fails for an option of link_to", () => {
      expectError("The `name` attribute is deprecated on `<a>`. Use the `id` attribute instead.")

      assertOffenses(`<%= link_to "Home", root_path, name: "home" %>`)
    })

    test("fails for an option of image_tag", () => {
      expectError("The `border` attribute is deprecated on `<img>`. Use the CSS `border` property instead.")

      assertOffenses(`<%= image_tag "logo.png", alt: "Logo", border: 0 %>`)
    })

    test("passes for valid options", () => {
      expectNoOffenses(`<%= image_tag "logo.png", alt: "Logo", width: 100 %>`)
    })
  })

  describe("SVG", () => {
    test("passes for href", () => {
      expectNoOffenses(`<svg viewBox="0 0 10 10"><use href="#icon"></use></svg>`)
    })

    test("fails for xlink:href, version and xml:space", () => {
      expectError("The `version` attribute is deprecated on `<svg>`. Remove it, it has no replacement.")
      expectError("The `xml:space` attribute is deprecated on `<svg>`. Use the CSS `white-space` property instead.")
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use the `href` attribute instead.")

      assertOffenses(`<svg version="1.1" xml:space="preserve"><use xlink:href="#icon"></use></svg>`)
    })

    test("passes for attributes that are only deprecated in HTML", () => {
      expectNoOffenses(`<svg><style type="text/css">.a { fill: red; }</style><rect width="1" height="1"></rect></svg>`)
    })

    test("fails for HTML attributes inside foreignObject", () => {
      expectError("The `align` attribute is deprecated on `<p>`. Use the CSS `text-align` property instead.")

      assertOffenses(`<svg><foreignObject><p align="center">Text</p></foreignObject></svg>`)
    })

    test("fails for SVG attributes on foreignObject itself", () => {
      expectError("The `requiredFeatures` attribute is deprecated on `<foreignObject>`. Remove it, it has no replacement.")

      assertOffenses(`<svg><foreignObject requiredFeatures="x"></foreignObject></svg>`)
    })

    test("fails in a partial that is always rendered inside an svg", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use the `href` attribute instead.")

      assertOffenses(`<use xlink:href="#icon"></use>`, renderedFrom(PARTIAL, ["body", "svg"]))
    })

    test("passes in a partial whose callers disagree or are unknown", () => {
      expectNoOffenses(`<use xlink:href="#icon"></use>`, renderedFrom(PARTIAL, ["body", "svg"], ["body"]))
      expectNoOffenses(`<use xlink:href="#icon"></use>`, renderedFromNowhere(PARTIAL))
    })
  })

  describe("MathML", () => {
    test("fails for a deprecated attribute", () => {
      expectError("The `mathcolor` attribute is deprecated on `<mi>`. Use the CSS `color` property instead.")

      assertOffenses(`<math><mi mathcolor="red">x</mi></math>`)
    })

    test("fails for HTML attributes inside mtext", () => {
      expectError("The `clear` attribute is deprecated on `<br>`. Use the CSS `clear` property instead.")

      assertOffenses(`<math><mtext><br clear="all"></mtext></math>`)
    })
  })

  describe("mailers", () => {
    const template = `<table bgcolor="red"></table>`

    test.each([
      "app/views/user_mailer/welcome.html.erb",
      "app/views/user_mailer/shared/_header.html.erb",
      "app/views/devise/mailer/reset_password_instructions.html.erb",
      "app/views/layouts/mailer.html.erb",
      "app/views/layouts/email.html.erb",
    ])("passes for %s", (fileName) => {
      expectNoOffenses(template, { fileName })
    })

    test("fails for other views", () => {
      expectError("The `bgcolor` attribute is deprecated on `<table>`. Use the CSS `background-color` property instead.")

      assertOffenses(template, { fileName: "app/views/emails/index.html.erb" })
    })
  })

  describe("the replacement advice covers the registry", () => {
    test("every deprecated attribute has a replacement", () => {
      const vocabularies = [
        ["html", HTML_ELEMENT_ATTRIBUTES, HTML_GLOBAL_ATTRIBUTES, getHTMLElement],
        ["svg", SVG_ELEMENT_ATTRIBUTES, SVG_GLOBAL_ATTRIBUTES, getSVGElement],
        ["mathml", MATHML_ELEMENT_ATTRIBUTES, MATHML_GLOBAL_ATTRIBUTES, getMathMLElement],
      ] as const

      const missing = vocabularies.flatMap(([vocabulary, elements, globals, getElement]) =>
        [...elements, ["*", [...globals, ...HTML_ARIA_ATTRIBUTES]] as const]
          .filter(([element]) => !getElement(element)?.isDeprecated)
          .flatMap(([element, attributes]) => attributes
            .filter(attribute => attribute.isDeprecated && !(element === "style" && attribute.name === "scoped"))
            .filter(attribute => deprecatedAttributeReplacement(vocabulary, element, attribute.name) === null)
            .map(attribute => `${vocabulary} ${element}[${attribute.name}]`)))

      expect(missing).toEqual([])
    })
  })
})
