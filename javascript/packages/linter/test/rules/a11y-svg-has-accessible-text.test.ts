import { describe, test } from "vitest"
import { A11ySVGHasAccessibleTextRule } from "../../src/rules/a11y-svg-has-accessible-text.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(A11ySVGHasAccessibleTextRule)

describe("a11y-svg-has-accessible-text", () => {
  test("passes for svg with aria-label", () => {
    assertNoOffenses('<svg aria-label="A circle" height="100" width="100"><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("passes for svg with aria-labelledby", () => {
    assertNoOffenses('<svg aria-labelledby="circle_title" height="100" width="100"><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("passes for svg with nested title element", () => {
    assertNoOffenses('<svg height="100" width="100"><title>A circle</title><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("passes for svg with aria-hidden=true", () => {
    assertNoOffenses('<svg aria-hidden="true" height="100" width="100"><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("passes for svg with role=presentation", () => {
    assertNoOffenses('<svg focusable="false" role="presentation" height="30" width="32"><path d="..." /></svg>')
  })

  test("passes for svg with role=none", () => {
    assertNoOffenses('<svg role="none"><path d="..." /></svg>')
  })

  test("passes for svg with role=presentation in a different case", () => {
    assertNoOffenses('<svg role="Presentation"><path d="..." /></svg>')
  })

  test("passes for svg whose first role is presentation", () => {
    assertNoOffenses('<svg role="presentation img"><path d="..." /></svg>')
  })

  test("fails for svg whose first role is not presentation", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="img presentation"><path d="..." /></svg>')
  })

  test("fails for svg with role=img", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="img"><path d="..." /></svg>')
  })

  test("fails for focusable svg with role=presentation", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" tabindex="0"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and aria-describedby", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" aria-describedby="details"><path d="..." /></svg>')
  })

  test("fails for svg with role=none and aria-hidden=false", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="none" aria-hidden="false"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and focusable=true", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" focusable="true"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and dynamic focusable", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" focusable="<%= focusable %>"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and uppercase ARIA attribute", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" ARIA-DESCRIBEDBY="details"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and dynamic ARIA attribute name", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" aria-<%= name %>="details"><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation separated from img by a non-breaking space", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation\u00A0img"><path d="..." /></svg>')
  })

  test("passes for svg with role=presentation surrounded by whitespace", () => {
    assertNoOffenses('<svg role=" \tpresentation\nimg "><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and conditional tabindex", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" <% if interactive %>tabindex="0"<% end %>><path d="..." /></svg>')
  })

  test("fails for svg with role=presentation and ERB output in the open tag", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="presentation" <%= extra_attributes %>><path d="..." /></svg>')
  })

  test("passes for svg with role=presentation and ERB in an attribute value", () => {
    assertNoOffenses('<svg role="presentation" class="<%= icon_class %>"><path d="..." /></svg>')
  })

  test("fails for svg with dynamic role", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg role="<%= role %>"><path d="..." /></svg>')
  })

  test("fails for svg without accessible text", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg height="100" width="100"><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("fails for empty svg without accessible text", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg></svg>')
  })

  test("fails for svg with aria-hidden=false", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg aria-hidden="false" height="100" width="100"><circle cx="50" cy="50" r="40" /></svg>')
  })

  test("ignores non-svg elements", () => {
    assertNoOffenses('<div height="100" width="100"></div>')
  })

  test("fails for multiple svg elements without accessible text", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg></svg><svg></svg>')
  })

  test("passes for svg with both aria-label and title", () => {
    assertNoOffenses('<svg aria-label="A circle"><title>A circle</title></svg>')
  })

  test("passes for svg with dynamic aria-label", () => {
    assertNoOffenses('<svg aria-label="<%= label %>"><path d="..." /></svg>')
  })

  test("passes for svg with dynamic aria-labelledby", () => {
    assertNoOffenses('<svg aria-labelledby="<%= id %>"><path d="..." /></svg>')
  })

  test("passes for svg with dynamic aria-hidden=true", () => {
    assertNoOffenses('<svg aria-hidden="<%= hidden %>"><path d="..." /></svg>')
  })

  test("passes for svg with ERB title child", () => {
    assertNoOffenses('<svg><title><%= title_text %></title><path d="..." /></svg>')
  })

  test("fails for title nested inside a group", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<svg><g><title>Nested title</title></g></svg>')
  })

  test("passes for svg with aria-hidden boolean attribute", () => {
    assertNoOffenses('<svg aria-hidden><path d="..." /></svg>')
  })

  test("fails for tag.svg without accessible text", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<%= tag.svg %>')
  })

  test("passes for tag.svg with aria-label", () => {
    assertNoOffenses('<%= tag.svg "aria-label": "Icon" %>')
  })

  test("passes for tag.svg with aria-hidden", () => {
    assertNoOffenses('<%= tag.svg "aria-hidden": true %>')
  })

  test("fails for tag.svg with an underscored aria_label key", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<%= tag.svg aria_label: "Icon" %>')
  })

  test("fails for content_tag :svg without accessible text", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<%= content_tag :svg %>')
  })

  test("passes for content_tag :svg with aria-label", () => {
    assertNoOffenses('<%= content_tag :svg, nil, "aria-label": "Icon" %>')
  })

  test("passes for tag.svg with tag.title child", () => {
    assertNoOffenses('<%= tag.svg do %><%= tag.title "Icon" %><% end %>')
  })

  test("fails for tag.svg with tag.title nested in tag.g", () => {
    expectOffense('`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden="true"`.')
    assertOffenses('<%= tag.svg do %><%= tag.g do %><%= tag.title "Icon" %><% end %><% end %>')
  })
})
