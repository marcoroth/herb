import { describe, test } from "vitest"
import { TurboPermanentNoMisleadingValueRule } from "../../src/rules/turbo-permanent-no-misleading-value.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(TurboPermanentNoMisleadingValueRule)

describe("turbo-permanent-no-misleading-value", () => {
  test("passes when no explicit value is given", () => {
    assertNoOffenses('<div id="cart-counter" data-turbo-permanent>1 item</div>')
  })

  test("passes when attribute is absent", () => {
    assertNoOffenses('<div id="cart-counter">1 item</div>')
  })

  test("fails with value `true`", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent="true"` is redundant, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')

    assertOffenses('<div id="cart-counter" data-turbo-permanent="true">1 item</div>')
  })

  test("fails with value `TRUE`", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent="TRUE"` is redundant, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')

    assertOffenses('<div id="cart-counter" data-turbo-permanent="TRUE">1 item</div>')
  })

  test("fails with value `false`", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent="false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')

    assertOffenses('<div id="cart-counter" data-turbo-permanent="false">1 item</div>')
  })

  test("fails with arbitrary value", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent="foo"` still makes the element permanent, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')

    assertOffenses('<div id="cart-counter" data-turbo-permanent="foo">1 item</div>')
  })

  test("fails with empty string value", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent=""` still makes the element permanent, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')

    assertOffenses('<div id="cart-counter" data-turbo-permanent="">1 item</div>')
  })

  test("fails with an ERB value, since the attribute is present either way", () => {
    expectOffense('Attribute `data-turbo-permanent` should not have a value. `data-turbo-permanent="<%= flag %>"` still makes the element permanent, because Turbo only checks whether the attribute is present. Use `data-turbo-permanent` instead.')
    assertOffenses('<div id="cart-counter" data-turbo-permanent="<%= flag %>">1 item</div>')
  })

  describe("ActionView tag helpers", () => {
    test("passes when no `turbo_permanent` key is given", () => {
      assertNoOffenses('<%= tag.div id: "cart", class: "counter" %>')
    })

    test("passes with `turbo_permanent: true`, because tag helpers always render a value", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: true } %>')
    })

    test("passes with `turbo_permanent: \"true\"`", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "true" } %>')
    })

    test("passes with an empty string value, which renders an empty attribute", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "" } %>')
    })

    test("passes with `turbo_permanent: 1`, which doesn't read as off", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 1 } %>')
    })

    test("passes with `turbo_permanent: 0x10`, which renders `16`", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 0x10 } %>')
    })

    test("passes with `turbo_permanent: \"0x0\"`, which renders as written", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "0x0" } %>')
    })

    test("passes with an array value joined to `0x0`, which renders as written", () => {
      assertNoOffenses('<%= tag.div id: "cart", "data-turbo-permanent": ["0x0"] %>')
    })

    test("passes with an arbitrary value, which doesn't read as off", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "foo" } %>')
    })

    test("passes with a dasherized string key set to `true`", () => {
      assertNoOffenses('<%= tag.div id: "cart", "data-turbo-permanent": true %>')
    })

    test("passes with a hash rocket string key set to an empty string", () => {
      assertNoOffenses('<%= tag.div id: "cart", "data-turbo-permanent" => "" %>')
    })

    test("passes for `content_tag` with `turbo_permanent: true`", () => {
      assertNoOffenses('<%= content_tag :div, "1 item", id: "cart", data: { turbo_permanent: true } %>')
    })

    test("passes for `link_to` with `turbo_permanent: true`", () => {
      assertNoOffenses('<%= link_to "Cart", cart_path, id: "cart", data: { turbo_permanent: true } %>')
    })

    test("passes for `turbo_permanent: nil`, which ActionView omits entirely", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: nil } %>')
    })

    test("passes for a dynamic value, which can't be resolved statically", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: permanent? } %>')
    })

    test("passes for an interpolated value, which can't be resolved statically", () => {
      assertNoOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "#{flag}" } %>')
    })

    test("fails with `turbo_permanent: false`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: false } %>')
    })

    test("fails with `turbo_permanent: \"false\"`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "false" } %>')
    })

    test("fails with `turbo_permanent: :false`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: :false } %>')
    })

    test("fails with `turbo_permanent: \"FALSE\"`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "FALSE"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "FALSE" } %>')
    })

    test("fails with `turbo_permanent: 0`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "0"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 0 } %>')
    })

    test("fails with `turbo_permanent: 0x0`, which renders `0`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "0"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 0x0 } %>')
    })

    test("fails with `turbo_permanent: 00`, which renders `0`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "0"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 00 } %>')
    })

    test("fails with `turbo_permanent: -0`, which renders `0`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "0"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: -0 } %>')
    })

    test("fails with `turbo_permanent: 0b0`, which renders `0`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "0"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: 0b0 } %>')
    })

    test("fails with `turbo_permanent: \"no\"`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "no"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "no" } %>')
    })

    test("fails with `turbo_permanent: \"off\"`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "off"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", data: { turbo_permanent: "off" } %>')
    })

    test("fails for `content_tag`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= content_tag :div, "1 item", data: { turbo_permanent: false } %>')
    })

    test("fails for `tag.span`", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.span id: "cart", data: { turbo_permanent: false } %>')
    })

    test("fails alongside other attributes", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", class: "counter", data: { turbo_permanent: false, controller: "cart" } %>')
    })

    test("fails for the block form", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div(id: "cart", data: { turbo_permanent: false }) do %>1 item<% end %>')
    })

    test("fails for a dasherized string key", () => {
      expectOffense('Attribute `data-turbo-permanent` has a misleading value. `data-turbo-permanent: "false"` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.')

      assertOffenses('<%= tag.div id: "cart", "data-turbo-permanent": "false" %>')
    })
  })
})
