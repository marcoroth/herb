import { describe, test } from "vitest"
import { HTMLAnchorRequireHrefRule } from "../../src/rules/html-anchor-require-href.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAnchorRequireHrefRule)

describe("html-anchor-require-href", () => {
  test("passes for a with href attribute", () => {
    assertNoOffenses('<a href="http://example.com">My link</a>')
  })

  test("fails for a without href attribute", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses("<a>My link</a>")
  })

  test("fails for multiple a tags without href", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses("<a>My link</a><a>My other link</a>")
  })

  test("fails for a with href='#'", () => {
    expectOffense('Avoid `href="#"` on `<a>`. `href="#"` does not navigate anywhere, scrolls the page to the top, and adds `#` to the URL. If you need a clickable element without navigation, use a `<button>` instead.')

    assertOffenses('<a href="#">My link</a>')
  })

  test("fails for a with name attribute and no href", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a name="section1"></a>')
  })

  test("fails for a with id attribute and no href", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a id="content">anchor target</a>')
  })

  test("passes for a with ERB href attribute", () => {
    assertNoOffenses('<a href="<%= user.home_page_url %>">My Link</a>')
  })

  test("passes for a with fragment href", () => {
    assertNoOffenses('<a href="#section">Jump to section</a>')
  })

  test("passes for a with empty href", () => {
    assertNoOffenses('<a href="">Self link</a>')
  })

  test("passes for a with both name and href", () => {
    assertNoOffenses('<a name="top" href="http://example.com">My link</a>')
  })

  test("fails for a with other attributes but no href", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a class="btn">My link</a>')
  })

  test("fails for a with href='#' and other attributes", () => {
    expectOffense('Avoid `href="#"` on `<a>`. `href="#"` does not navigate anywhere, scrolls the page to the top, and adds `#` to the URL. If you need a clickable element without navigation, use a `<button>` instead.')

    assertOffenses('<a href="#" data-action="click->doSomething">My link</a>')
  })

  test("ignores non-a tags", () => {
    assertNoOffenses("<div>My div</div>")
  })

  test("handles mixed case a tags", () => {
    expectOffense("Add an `href` attribute to `<a>` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses("<A>My link</A>")
  })

  test("fails for a with href='javascript:void(0)'", () => {
    expectOffense("Avoid `javascript:void(0)` in `href` on `<a>`. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a href="javascript:void(0)">My link</a>')
  })

  test("fails for a with href='javascript:void(0)' and other attributes", () => {
    expectOffense("Avoid `javascript:void(0)` in `href` on `<a>`. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a href="javascript:void(0)" data-action="click->doSomething">My link</a>')
  })

  test("fails for a with href='javascript:void()'", () => {
    expectOffense("Avoid `javascript:void(0)` in `href` on `<a>`. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<a href="javascript:void()">My link</a>')
  })

  test("fails for link_to with href='#'", () => {
    expectOffense('Avoid `href="#"` on `<a>`. `href="#"` does not navigate anywhere, scrolls the page to the top, and adds `#` to the URL. If you need a clickable element without navigation, use a `<button>` instead.')

    assertOffenses('<%= link_to "Click me", "#" %>')
  })

  test("fails for link_to with href='#' and html options", () => {
    expectOffense('Avoid `href="#"` on `<a>`. `href="#"` does not navigate anywhere, scrolls the page to the top, and adds `#` to the URL. If you need a clickable element without navigation, use a `<button>` instead.')

    assertOffenses('<%= link_to "Click me", "#", class: "example" %>')
  })

  test("fails for link_to with href='#' block form", () => {
    expectOffense('Avoid `href="#"` on `<a>`. `href="#"` does not navigate anywhere, scrolls the page to the top, and adds `#` to the URL. If you need a clickable element without navigation, use a `<button>` instead.')

    assertOffenses('<%= link_to "#" do %>Click me<% end %>')
  })

  test("passes for link_to with path helper", () => {
    assertNoOffenses('<%= link_to "Click me", root_path %>')
  })

  test("passes for link_to with string url", () => {
    assertNoOffenses('<%= link_to "Click me", "http://example.com" %>')
  })

  test("fails for link_to with nil url", () => {
    expectOffense("Avoid passing `nil` as the URL for `link_to`. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<%= link_to "Profile", nil %>')
  })

  test("fails for link_to with nil url and html options", () => {
    expectOffense("Avoid passing `nil` as the URL for `link_to`. Links should navigate somewhere. If you need a clickable element without navigation, use a `<button>` instead.")

    assertOffenses('<%= link_to "Profile", nil, class: "btn" %>')
  })
})
