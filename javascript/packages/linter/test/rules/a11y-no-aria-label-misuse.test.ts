import { describe, test } from "vitest"
import { A11yNoAriaLabelMisuseRule } from "../../src/rules/a11y-no-aria-label-misuse.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(A11yNoAriaLabelMisuseRule)

describe("a11y-no-aria-label-misuse", () => {
  test("passes for button with aria-label", () => {
    expectNoOffenses('<button aria-label="Close"><svg></svg></button>')
  })

  test("passes for a with aria-label", () => {
    expectNoOffenses('<a href="/about" aria-label="About us">About</a>')
  })

  test("passes for input with aria-label", () => {
    expectNoOffenses('<input aria-label="Search" type="text" />')
  })

  test("passes for select with aria-labelledby", () => {
    expectNoOffenses('<select aria-labelledby="label1"><option>A</option></select>')
  })

  test("passes for textarea with aria-label", () => {
    expectNoOffenses('<textarea aria-label="Message"></textarea>')
  })

  test("passes for span without aria-label", () => {
    expectNoOffenses("<span>Hello</span>")
  })

  test("passes for div without aria-label", () => {
    expectNoOffenses("<div>Goodbye</div>")
  })

  test("passes for h1 without aria-label", () => {
    expectNoOffenses("<h1>Page title</h1>")
  })

  test("passes for div with role=dialog and aria-labelledby", () => {
    expectNoOffenses('<div role="dialog" aria-labelledby="dialogHeading"><h1 id="dialogHeading">Heading</h1></div>')
  })

  test("passes for span with role=button and aria-label", () => {
    expectNoOffenses('<span role="button" aria-label="Close">X</span>')
  })

  test("passes for div with role=alert and aria-label", () => {
    expectNoOffenses('<div role="alert" aria-label="Warning">Warning message</div>')
  })

  test("passes for h1 with aria-label", () => {
    expectNoOffenses('<h1 aria-label="Override">Page title</h1>')
  })

  test("passes for h2 with aria-label", () => {
    expectNoOffenses('<h2 aria-label="Override">Section</h2>')
  })

  test("passes for h3 with aria-labelledby", () => {
    expectNoOffenses('<h3 aria-labelledby="ref">Heading</h3>')
  })

  test("passes for h4 with aria-label", () => {
    expectNoOffenses('<h4 aria-label="Override">Heading</h4>')
  })

  test("passes for h5 with aria-label", () => {
    expectNoOffenses('<h5 aria-label="Override">Heading</h5>')
  })

  test("passes for h6 with aria-label", () => {
    expectNoOffenses('<h6 aria-label="Override">Heading</h6>')
  })

  test("fails for strong with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<strong>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<strong aria-label="Override">Bold text</strong>')
  })

  test("fails for em with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<em>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<em aria-label="Override">Emphasis text</em>')
  })

  test("fails for i with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<i>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<i aria-label="Override">Italic text</i>')
  })

  test("fails for p with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<p>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<p aria-label="Override">Paragraph</p>')
  })

  test("fails for b with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<b>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<b aria-label="Override">Bold</b>')
  })

  test("fails for code with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<code>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<code aria-label="Override">Code</code>')
  })

  test("fails for abbr with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<abbr>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<abbr title="HyperText Markup Language" aria-label="Override">HTML</abbr>')
  })

  test("fails for bdi with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<bdi>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<bdi aria-label="Override">Username</bdi>')
  })

  test("fails for bdo with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<bdo>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<bdo dir="rtl" aria-label="Override">Text</bdo>')
  })

  test("fails for cite with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<cite>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<cite aria-label="Override">The Scream</cite>')
  })

  test("fails for del with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<del>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<del aria-label="Override">Removed</del>')
  })

  test("fails for ins with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<ins>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<ins aria-label="Override">Added</ins>')
  })

  test("fails for kbd with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<kbd>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<kbd aria-label="Override">Ctrl</kbd>')
  })

  test("fails for mark with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<mark>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<mark aria-label="Override">Highlighted</mark>')
  })

  test("fails for pre with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<pre>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<pre aria-label="Override">Preformatted</pre>')
  })

  test("fails for q with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<q>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<q aria-label="Override">Quote</q>')
  })

  test("fails for rp with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<rp>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<ruby>漢<rp aria-label="Override">(</rp><rt>kan</rt><rp>)</rp></ruby>')
  })

  test("fails for rt with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<rt>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<ruby>漢<rt aria-label="Override">kan</rt></ruby>')
  })

  test("fails for s with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<s>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<s aria-label="Override">Old price</s>')
  })

  test("fails for samp with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<samp>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<samp aria-label="Override">Output</samp>')
  })

  test("fails for small with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small aria-label="Override">Fine print</small>')
  })

  test("fails for sub with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<sub>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<sub aria-label="Override">2</sub>')
  })

  test("fails for sup with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<sup>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<sup aria-label="Override">2</sup>')
  })

  test("fails for time with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<time>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<time datetime="2026-12-20" aria-label="Override">Today</time>')
  })

  test("fails for u with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<u>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<u aria-label="Override">Underlined</u>')
  })

  test("fails for var with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<var>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<var aria-label="Override">x</var>')
  })

  test("fails for wbr with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<wbr>` element. Assistive technologies do not reliably support naming on this element. Use visible text content instead, or wrap the content in an element that supports naming.')
    assertOffenses('<wbr aria-label="Override">')
  })

  test("fails for time with aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute must not be used on the `<time>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<time datetime="2026-12-20" aria-labelledby="ref">Today</time>')
  })

  test("passes for pre with role=img and aria-label", () => {
    expectNoOffenses('<pre role="img" aria-label="ASCII Fish">ASCII art</pre>')
  })

  test("passes for small with dynamic role and aria-label", () => {
    expectNoOffenses('<small role="<%= role %>" aria-label="Label">Fine print</small>')
  })

  test("fails for small with role=generic and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<small>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<small role="generic" aria-label="Label">Fine print</small>')
  })

  test("fails for wbr with role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<wbr>` element. Assistive technologies do not reliably support naming on this element. Use visible text content instead, or wrap the content in an element that supports naming.')
    assertOffenses('<wbr role="none" aria-label="Override">')
  })

  test("fails for small with empty role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small role="" aria-label="Label">Fine print</small>')
  })

  test("fails for small with whitespace-only role and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small role="  " aria-labelledby="ref">Fine print</small>')
  })

  test("fails for small with padded role=generic and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<small>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<small role=" generic " aria-label="Label">Fine print</small>')
  })

  test("fails for small with role=generic followed by a fallback role and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<small>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-labelledby` attribute.')
    assertOffenses('<small role="generic img" aria-labelledby="ref">Fine print</small>')
  })

  test("fails for div with empty role and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<div>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<div role="" aria-label="Label">Content</div>')
  })

  test("fails for span with whitespace-only role and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<span role=" " aria-labelledby="ref">Content</span>')
  })

  test("fails for div with padded role=none and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<div>` is not allowed with ARIA role `none` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<div role=" none " aria-label="Label">Content</div>')
  })

  test("fails for small with an unknown role followed by role=generic and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<small>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-labelledby` attribute.')
    assertOffenses('<small role="foo generic" aria-labelledby="ref">Fine print</small>')
  })

  test("fails for span with an unknown role followed by role=presentation and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<span>` is not allowed with ARIA role `presentation` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<span role="foo presentation" aria-label="Label">Content</span>')
  })

  test("passes for small with role=img followed by role=generic and aria-label", () => {
    expectNoOffenses('<small role="img generic" aria-label="Label">Fine print</small>')
  })

  test("passes for small with a DPub role followed by role=generic and aria-label", () => {
    expectNoOffenses('<small role="doc-pagebreak generic" aria-label="Page 7">7</small>')
  })

  test("passes for small with an ARIA 1.3 role followed by role=generic and aria-label", () => {
    expectNoOffenses('<small role="image generic" aria-label="Label">Fine print</small>')
  })

  test("passes for pre with padded role=img and aria-label", () => {
    expectNoOffenses('<pre role=" img " aria-label="ASCII Fish">ASCII art</pre>')
  })

  test("fails for small with role=doc-pagefooter and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<small>` is not allowed with ARIA role `doc-pagefooter` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<small role="doc-pagefooter" aria-label="Footer">Page 7</small>')
  })

  test("fails for div with role=doc-pageheader and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<div>` is not allowed with ARIA role `doc-pageheader` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-labelledby` attribute.')
    assertOffenses('<div role="doc-pageheader" aria-labelledby="ref">Chapter 1</div>')
  })

  test("fails for small with only an unknown role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small role="foo" aria-label="Label">Fine print</small>')
  })

  test("fails for div with only unknown roles and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<div>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<div role="foo bar" aria-labelledby="ref">Content</div>')
  })

  test("fails for small with an uppercase role=GENERIC and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<small>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<small role="GENERIC" aria-label="Label">Fine print</small>')
  })

  test("fails for small with roles separated by a non-breaking space and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small role="img\u00a0generic" aria-label="Label">Fine print</small>')
  })

  test("fails for small with a Kelvin sign in place of the k in role=link and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<small role="lin\u212a" aria-label="Label">Fine print</small>')
  })

  test("passes for time with an uppercase role=IMG followed by role=generic and aria-label", () => {
    expectNoOffenses('<time role="IMG generic" aria-label="Label">Noon</time>')
  })

  test("passes for li inside ul with aria-label", () => {
    expectNoOffenses('<ul><li aria-label="First item">One</li></ul>')
  })

  test("passes for blockquote with aria-label", () => {
    expectNoOffenses('<blockquote aria-label="Quote from the docs">Text</blockquote>')
  })

  test("passes for address with aria-label", () => {
    expectNoOffenses('<address aria-label="Contact">Street 1</address>')
  })

  test("passes for dt and dd with aria-label", () => {
    expectNoOffenses('<dl><dt aria-label="Term">Herb</dt><dd aria-label="Definition">HTML+ERB</dd></dl>')
  })

  test("passes for dfn with aria-label", () => {
    expectNoOffenses('<dfn aria-label="Herb">Herb</dfn>')
  })

  test("passes for ruby with aria-label", () => {
    expectNoOffenses('<ruby aria-label="Kan">漢<rt>kan</rt></ruby>')
  })

  test("fails for p with aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute must not be used on the `<p>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<p aria-labelledby="ref">Paragraph</p>')
  })

  test("fails for span with aria-label and no role", () => {
    expectWarning('The `aria-label` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<span aria-label="Tooltip">Text</span>')
  })

  test("fails for div with aria-labelledby and no role", () => {
    expectWarning('The `aria-labelledby` attribute on `<div>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<div aria-labelledby="heading1">Content</div>')
  })

  test("fails for span with aria-labelledby and no role", () => {
    expectWarning('The `aria-labelledby` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<span aria-labelledby="ref">Text</span>')
  })

  test("fails for div with role=none and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<div>` is not allowed with ARIA role `none` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<div role="none" aria-label="Hidden">Content</div>')
  })

  test("fails for span with role=presentation and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<span>` is not allowed with ARIA role `presentation` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<span role="presentation" aria-label="Hidden">Content</span>')
  })

  test("fails for div with role=paragraph and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<div>` is not allowed with ARIA role `paragraph` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<div role="paragraph" aria-label="Override">Content</div>')
  })

  test("fails for div with role=generic and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<div>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<div role="generic" aria-label="Label">Content</div>')
  })

  test("fails for span with role=tooltip and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<span>` is not allowed with ARIA role `tooltip` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<span role="tooltip" aria-label="Hint">Content</span>')
  })

  test("passes for div with dynamic role and aria-label", () => {
    expectNoOffenses('<div role="<%= role %>" aria-label="Label">Content</div>')
  })

  test("passes for p with dynamic role and aria-label", () => {
    expectNoOffenses('<p role="<%= role_name %>" aria-label="Description">Text</p>')
  })

  test("fails for wbr with dynamic role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<wbr>` element. Assistive technologies do not reliably support naming on this element. Use visible text content instead, or wrap the content in an element that supports naming.')
    assertOffenses('<wbr role="<%= role_name %>" aria-label="Description">')
  })

  test("passes for h1 with dynamic role and aria-label", () => {
    expectNoOffenses('<h1 role="<%= role_name %>" aria-label="Description">Text</h1>')
  })

  test("passes for p with role=button and aria-label", () => {
    expectNoOffenses('<p role="button" aria-label="Label">Text</p>')
  })

  test("passes for strong with role=img and aria-label", () => {
    expectNoOffenses('<strong role="img" aria-label="Label">Text</strong>')
  })

  test("passes for em with role=img and aria-label", () => {
    expectNoOffenses('<em role="img" aria-label="Label">Text</em>')
  })

  test("passes for i with role=img and aria-label", () => {
    expectNoOffenses('<i role="img" aria-label="Label">Text</i>')
  })

  test("passes for b with role=img and aria-label", () => {
    expectNoOffenses('<b role="img" aria-label="Label">Text</b>')
  })

  test("passes for code with role=img and aria-label", () => {
    expectNoOffenses('<code role="img" aria-label="Label">Text</code>')
  })

  test("fails for p with role=paragraph and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<p>` is not allowed with ARIA role `paragraph` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<p role="paragraph" aria-label="Label">Text</p>')
  })

  test("fails for code with role=generic and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<code>` is not allowed with ARIA role `generic` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-labelledby` attribute.')
    assertOffenses('<code role="generic" aria-labelledby="ref">Text</code>')
  })

  test("fails for p with empty role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<p>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<p role="" aria-label="Label">Text</p>')
  })

  test("fails for i with only an unknown role and aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<i>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<i role="foo" aria-label="Label">Text</i>')
  })

  test("passes for h2 with role=tab and aria-label", () => {
    expectNoOffenses('<h2 role="tab" aria-label="Label">Text</h2>')
  })

  test("passes for h2 with role=doc-subtitle and aria-label", () => {
    expectNoOffenses('<h2 role="doc-subtitle" aria-label="Label">Text</h2>')
  })

  test("passes for h2 with role=heading and aria-label", () => {
    expectNoOffenses('<h2 role="heading" aria-label="Label">Text</h2>')
  })

  test("passes for h2 with only an unknown role and aria-label", () => {
    expectNoOffenses('<h2 role="foo" aria-label="Label">Text</h2>')
  })

  test("fails for h2 with role=none and aria-label", () => {
    expectWarning('The `aria-label` attribute on `<h2>` is not allowed with ARIA role `none` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')
    assertOffenses('<h2 role="none" aria-label="Label">Text</h2>')
  })

  test("fails for h2 with role=presentation and aria-labelledby", () => {
    expectWarning('The `aria-labelledby` attribute on `<h2>` is not allowed with ARIA role `presentation` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-labelledby` attribute.')
    assertOffenses('<h2 role="presentation" aria-labelledby="ref">Text</h2>')
  })

  test("reports offense for both aria-label and aria-labelledby on same element", () => {
    expectWarning('The `aria-label` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    expectWarning('The `aria-labelledby` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<span aria-label="Tooltip" aria-labelledby="tooltip-label"></span>')
  })

  test("passes for nav with aria-label", () => {
    expectNoOffenses('<nav aria-label="Main navigation"><a href="/">Home</a></nav>')
  })

  test("passes for section with aria-labelledby", () => {
    expectNoOffenses('<section aria-labelledby="heading"><h2 id="heading">Title</h2></section>')
  })

  test("passes for form with aria-label", () => {
    expectNoOffenses('<form aria-label="Search form"><input type="text" /></form>')
  })

  test("passes for img with aria-label", () => {
    expectNoOffenses('<img aria-label="Logo" src="logo.png" />')
  })

  test("passes for span with role=img and aria-label", () => {
    expectNoOffenses('<span role="img" aria-label="Warning"></span>')
  })

  test("passes for tag.h1 with aria-label", () => {
    expectNoOffenses('<%= tag.h1 "aria-label": "Override" %>')
  })

  test("fails for tag.p with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<p>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<%= tag.p "aria-label": "Override" %>')
  })

  test("passes for tag.p with permitted role and aria-label", () => {
    expectNoOffenses('<%= tag.p role: "button", "aria-label": "Label" %>')
  })

  test("fails for tag.small with aria-label", () => {
    expectWarning('The `aria-label` attribute must not be used on the `<small>` element without a `role` that supports naming. Use visible text content instead, or add a `role` that can be named (e.g. `role="note"` or `role="img"`).')
    assertOffenses('<%= tag.small "aria-label": "Override" %>')
  })

  test("fails for tag.span with aria-label and no role", () => {
    expectWarning('The `aria-label` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')
    assertOffenses('<%= tag.span "aria-label": "Tooltip" %>')
  })

  test("passes for tag.div with permitted role and aria-label", () => {
    expectNoOffenses('<%= tag.div role: "dialog", "aria-label": "Modal" %>')
  })

  test("passes for tag.button with aria-label", () => {
    expectNoOffenses('<%= tag.button "aria-label": "Close" %>')
  })

  test.each(["&#105;mg", "&#x69;mg", "&#X69;mg", "unknown&Tab;img"])("passes for span with character references in role=%s", (role) => {
    expectNoOffenses(`<span role="${role}" aria-label="Warning"></span>`)
  })

  test("fails for a role that cannot be named written with a character reference", () => {
    expectWarning('The `aria-label` attribute on `<span>` is not allowed with ARIA role `none` because that role cannot be named. Change the `role` to one that supports naming, or remove the `aria-label` attribute.')

    assertOffenses('<span role="&#110;one" aria-label="Warning"></span>')
  })

  test.each([
    '<%= tag.span role: "&#105;mg", "aria-label": "Warning" %>',
    '<%= tag.span "role" => "&#105;mg", "aria-label": "Warning" %>',
    '<span <%= tag.attributes role: "&#105;mg" %> aria-label="Warning"></span>',
    '<%= tag.span role: "&#105;" "mg", "aria-label": "Warning" %>',
    '<span <%= tag.attributes role: "&#105;" "mg" %> aria-label="Warning"></span>',
  ])("does not decode character references in a tag helper role %j", (source) => {
    expectWarning('The `aria-label` attribute on `<span>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role="region"`, `role="group"`, or `role="img"`), or use an interactive element like `<button>` or `<a>` instead.')

    assertOffenses(source)
  })
})
