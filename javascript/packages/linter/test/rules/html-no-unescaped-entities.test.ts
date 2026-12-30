import { describe, test } from "vitest"
import { HTMLNoUnescapedEntitiesRule } from "../../src/rules/html-no-unescaped-entities.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoUnescapedEntitiesRule)

describe("html-no-unescaped-entities", () => {
  describe("attribute values - no offenses", () => {
    test("allows normal attribute values", () => {
      assertNoOffenses('<div class="hello"></div>')
    })

    test("allows properly escaped entities", () => {
      assertNoOffenses('<div data-html="&lt;br&gt;"></div>')
    })

    test("allows valid named character references", () => {
      assertNoOffenses('<a href="/path?a=1&amp;b=2">Link</a>')
    })

    test("allows numeric character references", () => {
      assertNoOffenses('<div data-char="&#60;&#62;"></div>')
    })

    test("allows hex character references", () => {
      assertNoOffenses('<div data-char="&#x3C;&#x3E;"></div>')
    })

    test("allows single quotes inside double-quoted values", () => {
      assertNoOffenses(`<div data-msg="it's fine"></div>`)
    })

    test("allows double quotes inside single-quoted values", () => {
      assertNoOffenses(`<div data-msg='she said "hi"'></div>`)
    })

    test("allows empty attribute values", () => {
      assertNoOffenses('<div data-value=""></div>')
    })

    test("allows attribute values with only escaped content", () => {
      assertNoOffenses('<div data-html="&lt;div class=&quot;test&quot;&gt;content&lt;/div&gt;"></div>')
    })
  })

  describe("attribute values - ERB content", () => {
    test("does not flag ERB output in attribute values", () => {
      assertNoOffenses('<div class="<%= value %>"></div>')
    })

    test("does not flag ERB output with method call containing quotes", () => {
      assertNoOffenses('<div data-something="<%= hello("hello") %>"></div>')
    })

    test("does not flag ERB output mixed with static text", () => {
      assertNoOffenses('<div data-value="prefix-<%= value %>-suffix"></div>')
    })

    test("does not flag > inside ERB in attribute value", () => {
      assertNoOffenses('<div data-value="<%= a > b ? "yes" : "no" %>"></div>')
    })

    test("does not flag & inside ERB in attribute value", () => {
      assertNoOffenses('<div data-value="<%= a & b %>"></div>')
    })

    test("does not flag angle brackets in ERB with surrounding static text", () => {
      assertNoOffenses('<div data-value="start-<%= items.select { |i| i > 0 } %>-end"></div>')
    })
  })

  describe("attribute values - no offenses for unescaped characters", () => {
    test("allows < in double-quoted attribute value", () => {
      assertNoOffenses('<div data-html="<br>"></div>')
    })

    test("allows < in single-quoted attribute value", () => {
      assertNoOffenses("<div data-html='<br>'></div>")
    })

    test("allows > in double-quoted attribute value", () => {
      assertNoOffenses('<div data-expr="a > b"></div>')
    })

    test("allows > in single-quoted attribute value", () => {
      assertNoOffenses("<div data-expr='a > b'></div>")
    })

    test("allows & in double-quoted attribute value", () => {
      assertNoOffenses('<a href="/path?a=1&b=2">Link</a>')
    })

    test("allows & in single-quoted attribute value", () => {
      assertNoOffenses("<a href='/path?a=1&b=2'>Link</a>")
    })

    test("allows multiple unescaped characters in attribute value", () => {
      assertNoOffenses('<div data-html="<b>bold & italic</b>"></div>')
    })

    test("allows Stimulus data-action syntax", () => {
      assertNoOffenses('<div data-action="click->controller#method"></div>')
    })

    test("allows Tailwind arbitrary value syntax", () => {
      assertNoOffenses('<div class="[&>p:not(:first-of-type)]:pt-4"></div>')
    })

    test("allows unescaped characters with dynamic attribute name", () => {
      assertNoOffenses('<div data-<%= key %>="<br>"></div>')
    })

    test("allows unescaped characters in mixed attribute value", () => {
      assertNoOffenses('<div data-html="<b><%= content %></b>"></div>')
    })

    test("allows bare & in mixed attribute value", () => {
      assertNoOffenses('<a href="/path?a=1&b=<%= value %>">Link</a>')
    })
  })

  describe("text content - no offenses", () => {
    test("allows normal text content", () => {
      assertNoOffenses('<div>Hello world</div>')
    })

    test("allows escaped ampersand in text content", () => {
      assertNoOffenses('<div>Tom &amp; Jerry</div>')
    })

    test("allows numeric references in text content", () => {
      assertNoOffenses('<div>&#60;hello&#62;</div>')
    })

    test("allows hex references in text content", () => {
      assertNoOffenses('<div>&#x3C;hello&#x3E;</div>')
    })

    test("allows hex references with an uppercase X in text content", () => {
      assertNoOffenses('<div>&#X3C;hello&#X3E;</div>')
    })
  })

  describe("text content - unescaped &", () => {
    test("flags bare & in text content", () => {
      expectOffense("Text content contains an unescaped `&` character. Use `&amp;` instead.")

      assertOffenses('<div>Tom & Jerry</div>')
    })

    test("flags bare & in text with valid entities nearby", () => {
      expectOffense("Text content contains an unescaped `&` character. Use `&amp;` instead.")

      assertOffenses('<div>a &amp; b & c</div>')
    })
  })

  describe("text content - unescaped < and >", () => {
    test("flags unescaped < in text content", () => {
      expectOffense("Text content contains an unescaped `<` character. Use `&lt;` instead.")

      assertOffenses('<p>Hello this is < content hello</p>')
    })

    test("flags unescaped > in text content", () => {
      expectOffense("Text content contains an unescaped `>` character. Use `&gt;` instead.")

      assertOffenses('<p>a > b</p>')
    })

    test("flags both < and > in text content", () => {
      expectOffense("Text content contains an unescaped `<` character. Use `&lt;` instead.")
      expectOffense("Text content contains an unescaped `>` character. Use `&gt;` instead.")

      assertOffenses('<p>a < b > c</p>')
    })
  })

  describe("raw text elements - script and style", () => {
    test("does not flag bare & inside script text content", () => {
      assertNoOffenses('<script>var x = a & b;</script>')
    })

    test("does not flag bare & inside style text content", () => {
      assertNoOffenses('<style>.foo { content: "a & b"; }</style>')
    })

    test("allows unescaped characters in script attribute values", () => {
      assertNoOffenses('<script data-config="a=1&b=2"></script>')
    })

    test("allows unescaped characters in style attribute values", () => {
      assertNoOffenses('<style data-config="a=1&b=2"></style>')
    })
  })

  describe("raw text elements - javascript_tag helper", () => {
    test("does not flag bare & inside javascript_tag text content", () => {
      assertNoOffenses('<%= javascript_tag do %>var x = a & b;<% end %>')
    })

    test("does not flag bare & inside javascript_tag with nonce", () => {
      assertNoOffenses('<%= javascript_tag nonce: true do %>var x = a & b;<% end %>')
    })
  })

  describe("escapable raw text elements - textarea and title", () => {
    test("flags bare & inside textarea text content", () => {
      expectOffense("Text content contains an unescaped `&` character. Use `&amp;` instead.")

      assertOffenses('<textarea>Tom & Jerry</textarea>')
    })

    test("flags bare & inside title text content", () => {
      expectOffense("Text content contains an unescaped `&` character. Use `&amp;` instead.")

      assertOffenses('<title>Tom & Jerry</title>')
    })
  })
})
