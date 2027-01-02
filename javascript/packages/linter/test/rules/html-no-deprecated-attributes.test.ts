import dedent from "dedent"
import { describe, test } from "vitest"
import { MAX_ANCESTOR_CHAINS, RenderGraph } from "@herb-tools/analysis"
import { HTMLNoDeprecatedAttributesRule } from "../../src/rules/html-no-deprecated-attributes.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { LAYOUT, renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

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
      expectError("The `cellpadding` attribute is deprecated on `<table>`. Set `padding: 4px` on the cells with CSS instead.", [1, 7])
      expectError("The `bgcolor` attribute is deprecated on `<table>`. Set `background-color: #eee` with CSS instead.", [1, 23])
      expectError("The `valign` attribute is deprecated on `<td>`. Set `vertical-align: top` with CSS instead.", [3, 8])

      assertOffenses(dedent`
        <table cellpadding="4" bgcolor="#eee">
          <tr>
            <td valign="top"><%= product.price %></td>
          </tr>
        </table>
      `)
    })

    test("fails with advice that depends on the element", () => {
      expectError("The `align` attribute is deprecated on `<table>`. Set `margin-inline: auto` with CSS instead.")
      expectError("The `align` attribute is deprecated on `<td>`. Set `text-align: right` with CSS instead.")
      expectError("The `align` attribute is deprecated on `<img>`. Set `float: left` with CSS instead.")

      assertOffenses(`<table align="center"><tr><td align="right"><img src="/a.png" alt="A" align="left"></td></tr></table>`)
    })

    test("fails without a hint for a nested table that has its own alignment", () => {
      expectError("The `align` attribute is deprecated on `<div>`. Set `text-align: center` with CSS instead.")
      expectError("The `align` attribute is deprecated on `<table>`. Set `float: left` with CSS instead.")

      assertOffenses(`<div align="center"><table align="left"></table></div>`)
    })

    test("fails for an attribute without a replacement", () => {
      expectError("The `aria-grabbed` attribute is deprecated on `<div>`. Remove it, it has no replacement.")

      assertOffenses(`<div aria-grabbed="true"></div>`)
    })

    test("fails for uppercase names, a missing value and a dynamic value", () => {
      expectError("The `BGCOLOR` attribute is deprecated on `<TABLE>`. Set `background-color: red` with CSS instead.")
      expectError("The `nowrap` attribute is deprecated on `<td>`. Set the CSS `white-space` property to `nowrap` instead.")
      expectError("The `width` attribute is deprecated on `<td>`. Use the CSS `width` property instead.")

      assertOffenses(`<TABLE BGCOLOR="red"><tr><td nowrap width="<%= width %>"></td></tr></TABLE>`)
    })

    test("fails for an attribute in a conditional", () => {
      expectError("The `align` attribute is deprecated on `<p>`. Set `text-align: center` with CSS instead.")

      assertOffenses(`<p <% if centered? %>align="center"<% end %>>Text</p>`)
    })

    test("fails for another attribute on a scoped style", () => {
      expectError("The `type` attribute is deprecated on `<style>`. Remove it, styles are CSS by default.")

      assertOffenses(`<style scoped type="text/css">.card { color: red; }</style>`)
    })
  })

  describe("suggestions for the value in the template", () => {
    test.each([
      [`<a name="top">Top</a>`, "name", "a", "Use `id=\"top\"` instead."],
      [`<a name="top" id="top">Top</a>`, "name", "a", "Remove it, the `id` attribute already has the same value."],
      [`<a name="top" id="other">Top</a>`, "name", "a", "Use the `id` attribute instead."],
      [`<a name="<%= anchor %>">Top</a>`, "name", "a", "Use the `id` attribute instead."],
      [`<a name="two words">Top</a>`, "name", "a", "Use the `id` attribute instead."],
      [`<a name="two&#32;words">Top</a>`, "name", "a", "Use the `id` attribute instead."],
      [`<a name="q&amp;a">Top</a>`, "name", "a", "Use `id=\"q&amp;a\"` instead."],
      [`<a name="top" id="t&#111;p">Top</a>`, "name", "a", "Remove it, the `id` attribute already has the same value."],
      [`<%= link_to "Home", root_path, name: anchor %>`, "name", "a", "Use the `id` attribute instead."],
      [`<td scope="row">Name</td>`, "scope", "td", "Use `<th scope=\"row\">` instead."],
      [`<td scope="unknown">Name</td>`, "scope", "td", "Use a `<th>` element for header cells instead."],
      [`<th width="20%">Name</th>`, "width", "th", "Set `width: 20%` with CSS instead."],
      [`<th width="200">Name</th>`, "width", "th", "Set `width: 200px` with CSS instead."],
      [`<th width="0">Name</th>`, "width", "th", "Use the CSS `width` property instead."],
      [`<table width="<%= width %>%"></table>`, "width", "table", "Use the CSS `width` property instead."],
      [`<pre width="80">Text</pre>`, "width", "pre", "Use the CSS `width` property instead."],
      [`<td valign="TOP">Name</td>`, "valign", "td", "Set `vertical-align: top` with CSS instead."],
      [`<td align="char">Name</td>`, "align", "td", "Use the CSS `text-align` property instead."],
      [`<legend align="center">Name</legend>`, "align", "legend", "Set `justify-self: center` with CSS instead."],
      [`<table align="right"></table>`, "align", "table", "Set `float: right` with CSS instead."],
      [`<img src="/a.png" alt="A" align="middle">`, "align", "img", "Use `vertical-align: middle` with CSS for the closest match instead."],
      [`<img src="/a.png" alt="A" align="absmiddle">`, "align", "img", "Set `vertical-align: middle` with CSS instead."],
      [`<img src="/a.png" alt="A" align="texttop">`, "align", "img", "Set `vertical-align: text-top` with CSS instead."],
      [`<img src="/a.png" alt="A" align="unknown">`, "align", "img", "Use the CSS `float` or `vertical-align` property instead."],
      [`<img src="/a.png" alt="A" align="constructor">`, "align", "img", "Use the CSS `float` or `vertical-align` property instead."],
      [`<img src="/a.png" alt="A" align="bottom">`, "align", "img", "Set `vertical-align: bottom` with CSS instead."],
      [`<input type="IMAGE" src="/a.png" alt="A" align="left">`, "align", "input", "Set `float: left` with CSS instead."],
      [`<input type="text" align="left">`, "align", "input", "Use the CSS `float` or `vertical-align` property instead."],
      [`<input type="<%= type %>" align="left">`, "align", "input", "Use the CSS `float` or `vertical-align` property instead."],
      [`<input align="left">`, "align", "input", "Use the CSS `float` or `vertical-align` property instead."],
      [`<p align=" center ">Text</p>`, "align", "p", "Use the CSS `text-align` property instead."],
      [`<th width=" 20% ">Name</th>`, "width", "th", "Set `width: 20%` with CSS instead."],
      [`<table bgcolor=" red "></table>`, "bgcolor", "table", "Set `background-color: red` with CSS instead."],
      [`<td axis="category">Name</td>`, "axis", "td", "Use a `<th>` with the `scope` attribute if the cell is a header, or remove the attribute otherwise."],
      [`<svg><a href="/" xlink:show="new"></a></svg>`, "xlink:show", "a", "Use the `target` attribute instead."],
      [`<svg><image href="/a.png" xlink:show="embed"></image></svg>`, "xlink:show", "image", "Remove it, it has no replacement."],
      [`<img src="/a.png" alt="A" border="2">`, "border", "img", "Set `border: 2px solid` with CSS instead."],
      [`<iframe src="/a" frameborder="0"></iframe>`, "frameborder", "iframe", "Set `border: 0` with CSS instead."],
      [`<iframe src="/a" frameborder="1"></iframe>`, "frameborder", "iframe", "Use the CSS `border` property instead."],
      [`<iframe src="/a" mozallowfullscreen></iframe>`, "mozallowfullscreen", "iframe", "Use the `allowfullscreen` attribute instead."],
      [`<iframe src="/a" allowfullscreen mozallowfullscreen></iframe>`, "mozallowfullscreen", "iframe", "Remove it, the `<iframe>` already has the `allowfullscreen` attribute."],
      [`<table cellspacing="0"></table>`, "cellspacing", "table", "Set `border-spacing: 0` with CSS instead."],
      [`<table border="0"></table>`, "border", "table", "Remove it, tables have no border by default."],
      [`<table border="1"></table>`, "border", "table", "Set the CSS `border` property on the table and its cells instead."],
      [`<br clear="both">`, "clear", "br", "Set `clear: both` with CSS instead."],
      [`<hr align="left">`, "align", "hr", "Set `margin-left: 0` with CSS instead."],
      [`<hr align="center">`, "align", "hr", "Remove it, an `<hr>` is centered by default."],
      [`<iframe src="/a" marginwidth="0"></iframe>`, "marginwidth", "iframe", "Set `margin-inline: 0` on the `<body>` of the page with CSS instead."],
      [`<iframe src="/a" marginheight="10"></iframe>`, "marginheight", "iframe", "Set `margin-block: 10px` on the `<body>` of the page with CSS instead."],
      [`<iframe src="/a" scrolling="no"></iframe>`, "scrolling", "iframe", "Set `overflow: hidden` with CSS in the embedded page instead, or remove it if the content fits."],
      [`<iframe src="/a" scrolling="auto"></iframe>`, "scrolling", "iframe", "Remove it, an `<iframe>` scrolls by default."],
      [`<iframe src="/a" scrolling="0"></iframe>`, "scrolling", "iframe", "Use the CSS `overflow` property in the embedded page instead."],
      [`<svg xml:space="default"></svg>`, "xml:space", "svg", "Remove it, or set `white-space: normal` with CSS if an element around it preserves whitespace."],
      [`<div align="middle">Text</div>`, "align", "div", "Set `text-align: center` with CSS instead."],
      [`<div align="center"><table></table></div>`, "align", "div", "Set `text-align: center` with CSS instead. Also set `margin-inline: auto` on the nested table."],
      [`<div align="right"><% if items? %><section><table></table></section><% end %></div>`, "align", "div", "Set `text-align: right` with CSS instead. Also set `margin-left: auto` on the nested table."],
      [`<div align="left"><table></table></div>`, "align", "div", "Set `text-align: left` with CSS instead."],
      [`<% if wrapped %><div align="center"><% end %><table></table><% if wrapped %></div><% end %>`, "align", "div", "Set `text-align: center` with CSS instead. Also set `margin-inline: auto` on the nested table."],
      [`<%= tag.div align: "center" do %><table></table><% end %>`, "align", "div", "Set `text-align: center` with CSS instead. Also set `margin-inline: auto` on the nested table."],
      [`<table bgcolor="fff"></table>`, "bgcolor", "table", "Use the CSS `background-color` property instead."],
      [`<svg><use href="#a" xlink:href="#a"></use></svg>`, "xlink:href", "use", "Remove it, the `<use>` already has the `href` attribute."],
      [`<svg><use xlink:href="<%= icon %>"></use></svg>`, "xlink:href", "use", "Use the `href` attribute instead."],
    ])("fails for %s", (template, attributeName, tagName, advice) => {
      expectError(`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`. ${advice}`)

      assertOffenses(template)
    })
  })

  describe("Action View helpers", () => {
    test("fails for an option of link_to", () => {
      expectError("The `name` attribute is deprecated on `<a>`. Use `id: \"home\"` instead.")

      assertOffenses(`<%= link_to "Home", root_path, name: "home" %>`)
    })

    test("fails for an option of image_tag", () => {
      expectError("The `border` attribute is deprecated on `<img>`. Remove it, images have no border by default.")

      assertOffenses(`<%= image_tag "logo.png", alt: "Logo", border: 0 %>`)
    })

    test.each([
      `<%= link_to "Home", root_path, name: '#{section}' %>`,
      `<%= link_to "Home", root_path, name: '#@section' %>`,
      `<%= link_to "Home", root_path, name: 'first\\second' %>`,
    ])("fails with general advice for a value that differs in double quotes in %s", (template) => {
      expectError("The `name` attribute is deprecated on `<a>`. Use the `id` attribute instead.")

      assertOffenses(template)
    })

    test("fails with a suggestion for a value with a plain hash sign", () => {
      expectError("The `name` attribute is deprecated on `<a>`. Use `id: \"#1\"` instead.")

      assertOffenses(`<%= link_to "Home", root_path, name: "#1" %>`)
    })

    test.each([
      [`<svg><%= tag.use href: nil, "xlink:href": "#icon" %></svg>`, "Use the `href` attribute instead."],
      [`<svg><%= tag.use href: icon, "xlink:href": "#icon" %></svg>`, "Use the `href` attribute instead."],
      [`<svg><%= tag.use href: "#icon", "xlink:href": "#icon" %></svg>`, "Remove it, the `<use>` already has the `href` attribute."],
    ])("fails with advice that depends on whether the replacement is rendered in %s", (template, advice) => {
      expectError(`The \`xlink:href\` attribute is deprecated on \`<use>\`. ${advice}`)

      assertOffenses(template)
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
      expectError("The `xml:space` attribute is deprecated on `<svg>`. Remove it, or set `white-space: pre` with CSS if the text depends on its whitespace.")
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.")

      assertOffenses(`<svg version="1.1" xml:space="preserve"><use xlink:href="#icon"></use></svg>`)
    })

    test("passes for attributes that are only deprecated in HTML", () => {
      expectNoOffenses(`<svg><style type="text/css">.a { fill: red; }</style><rect width="1" height="1"></rect></svg>`)
    })

    test("fails for HTML attributes inside foreignObject", () => {
      expectError("The `align` attribute is deprecated on `<p>`. Set `text-align: center` with CSS instead.")

      assertOffenses(`<svg><foreignObject><p align="center">Text</p></foreignObject></svg>`)
    })

    test("fails for SVG attributes on foreignObject itself", () => {
      expectError("The `requiredFeatures` attribute is deprecated on `<foreignObject>`. Remove it, it has no replacement.")

      assertOffenses(`<svg><foreignObject requiredFeatures="x"></foreignObject></svg>`)
    })

    test("fails inside of a conditional svg element", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.", [4, 7])

      assertOffenses(dedent`
        <% if icon? %>
          <svg>
        <% end %>
          <use xlink:href="#icon"></use>
        <% if icon? %>
          </svg>
        <% end %>
        <use xlink:href="#icon"></use>
      `)
    })

    test("fails once for each tag in a shared opening conditional", () => {
      expectError("The `version` attribute is deprecated on `<svg>`. Remove it, it has no replacement.", [1, 21])
      expectError("The `xlink:href` attribute is deprecated on `<a>`. Use `href=\"/\"` instead.", [1, 38])
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.", [2, 7])

      assertOffenses(dedent`
        <% if wrapped %><svg version="1.1"><a xlink:href="/"><% end %>
          <use xlink:href="#icon"></use>
        <% if wrapped %></a></svg><% end %>
      `)
    })

    test("fails inside of an svg element whose open tag depends on a condition", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.", [3, 7])

      assertOffenses(dedent`
        <% if large? %><svg class="large"><% else %><svg class="small"><% end %>
          <style type="text/css">.a { fill: red; }</style>
          <use xlink:href="#icon"></use>
        </svg>
      `)
    })

    test("fails inside of an svg element in a branch of a conditional open tag", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.")

      assertOffenses(dedent`
        <% if large? %>
          <svg class="large"><use xlink:href="#icon" />
        <% else %>
          <svg class="small">
        <% end %>
        </svg>
      `)
    })

    test("fails for HTML in a content_for block inside of an svg", () => {
      expectError("The `type` attribute is deprecated on `<style>`. Remove it, styles are CSS by default.", [2, 35])
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.", [3, 7])

      assertOffenses(dedent`
        <svg>
          <% content_for :head do %><style type="text/css"></style><% end %>
          <use xlink:href="#icon"></use>
        </svg>
      `)
    })

    test("fails for an svg inside of a content_for block", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.")

      assertOffenses(`<div><% content_for :icons do %><svg><use xlink:href="#icon"></use></svg><% end %></div>`)
    })

    test("fails for HTML after svg elements whose open tag depends on a condition", () => {
      expectError("The `name` attribute is deprecated on `<a>`. Use `id=\"top\"` instead.")

      assertOffenses(dedent`
        <% if large? %><svg class="large"><% else %><svg class="small"><% end %>
          <path d="M0 0"></path>
        </svg>
        <a name="top">Top</a>
      `)
    })

    test("fails for HTML in a conditional foreignObject element", () => {
      expectError("The `align` attribute is deprecated on `<p>`. Set `text-align: center` with CSS instead.")

      assertOffenses(dedent`
        <svg>
          <% if wrapped %><foreignObject><% end %>
            <p align="center">Text</p>
          <% if wrapped %></foreignObject><% end %>
        </svg>
      `)
    })

    test("fails in a partial that is always rendered inside an svg", () => {
      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.")

      assertOffenses(`<use xlink:href="#icon"></use>`, renderedFrom(PARTIAL, ["body", "svg"]))
    })

    test("passes in a partial whose callers disagree or are unknown", () => {
      expectNoOffenses(`<use xlink:href="#icon"></use>`, renderedFrom(PARTIAL, ["body", "svg"], ["body"]))
      expectNoOffenses(`<use xlink:href="#icon"></use>`, renderedFromNowhere(PARTIAL))
    })

    test("passes in a partial with more callers than the render graph keeps", () => {
      const callers = Array.from({ length: 40 }, (_, index) => ["body", ...Array.from({ length: index }, () => "div"), "svg"])

      expectNoOffenses(`<use xlink:href="#icon"></use>`, renderedFrom(PARTIAL, ...callers))
    })

    test("fails in a partial with exactly as many callers as the render graph keeps", () => {
      const callSites = Array.from({ length: MAX_ANCESTOR_CHAINS }, (_, index) => (
        { caller: "app/views/shared/_logo.html.erb", locals: [], ancestors: [...Array.from({ length: index }, () => "div"), "svg"] }
      ))

      const partialCallers = new RenderGraph(new Map([[PARTIAL, callSites]]), new Map(), new Set([LAYOUT]), new Map(), new Set())

      expectError("The `xlink:href` attribute is deprecated on `<use>`. Use `href=\"#icon\"` instead.")

      assertOffenses(`<use xlink:href="#icon"></use>`, { fileName: PARTIAL, partialCallers })
    })

    test("fails in a partial whose callers disagree for an attribute that is deprecated everywhere", () => {
      expectError("The `aria-grabbed` attribute is deprecated on `<a>`. Remove it, it has no replacement.")

      assertOffenses(`<a aria-grabbed="true"></a>`, renderedFrom(PARTIAL, ["body", "svg"], ["body"]))
    })
  })

  describe("MathML", () => {
    test("fails for a deprecated attribute", () => {
      expectError("The `mathcolor` attribute is deprecated on `<mi>`. Use the CSS `color` property instead.")

      assertOffenses(`<math><mi mathcolor="red">x</mi></math>`)
    })

    test("fails for HTML attributes inside mtext", () => {
      expectError("The `clear` attribute is deprecated on `<br>`. Set `clear: both` with CSS instead.")

      assertOffenses(`<math><mtext><br clear="all"></mtext></math>`)
    })
  })

  describe("MathML integration points", () => {
    const mathcolor = "The `mathcolor` attribute is deprecated on `<mi>`. Use the CSS `color` property instead."
    const align = "The `align` attribute is deprecated on `<p>`. Set `text-align: center` with CSS instead."

    test("fails for MathML in an annotation without an HTML encoding", () => {
      expectError(mathcolor)
      expectError(mathcolor)

      assertOffenses(dedent`
        <math>
          <annotation-xml><mi mathcolor="red">x</mi></annotation-xml>
          <annotation-xml encoding="MathML-Content"><mi mathcolor="red">x</mi></annotation-xml>
        </math>
      `)
    })

    test("fails for HTML in an annotation with an HTML encoding", () => {
      expectError(align)

      assertOffenses(`<math><annotation-xml encoding="TEXT/html"><p align="center">Text</p></annotation-xml></math>`)
    })

    test("passes in an annotation whose encoding depends on a condition, unless it's deprecated for every encoding", () => {
      expectError("The `aria-grabbed` attribute is deprecated on `<a>`. Remove it, it has no replacement.", [3, 16])

      assertOffenses(dedent`
        <math>
          <% if html? %><annotation-xml encoding="text/html"><% else %><annotation-xml encoding="MathML-Content"><% end %>
            <a href="/" aria-grabbed="true" name="top">Top</a>
          </annotation-xml>
        </math>
      `)
    })

    test("passes for obsolete MathML elements directly inside of a MathML text element", () => {
      expectNoOffenses(`<math><mtext><mglyph aria-grabbed="true"></mglyph></mtext></math>`)
    })

    test("fails for HTML around the obsolete MathML elements of a MathML text element", () => {
      expectError("The `aria-grabbed` attribute is deprecated on `<mglyph>`. Remove it, it has no replacement.")

      assertOffenses(`<math><mtext><b><mglyph aria-grabbed="true"></mglyph></b></mtext></math>`)
    })

    test("depends on the encoding of the annotation that renders a partial", () => {
      const annotation = (attributes: Record<string, string>) => ({
        fileName: PARTIAL,
        partialCallers: new RenderGraph(
          new Map([[PARTIAL, [{ caller: LAYOUT, locals: [], ancestors: ["math", "annotation-xml"], ancestorAttributes: [{}, attributes] }]]]),
          new Map(), new Set([LAYOUT]), new Map(), new Set(),
        ),
      })

      expectNoOffenses(`<p align="center">Text</p>`, annotation({}))

      expectError(align)
      assertOffenses(`<p align="center">Text</p>`, annotation({ encoding: "text/html" }))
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
      expectError("The `bgcolor` attribute is deprecated on `<table>`. Set `background-color: red` with CSS instead.")

      assertOffenses(template, { fileName: "app/views/emails/index.html.erb" })
    })
  })
})
