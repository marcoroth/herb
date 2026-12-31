import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoEvalRule } from "../../src/rules/erb-no-eval.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoEvalRule)

describe("erb-no-eval", () => {
  test("flags eval", () => {
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", { line: 1, column: 20, endLine: 1, endColumn: 51 })

    assertOffenses('<%= link_to "Back", eval("#{controller_name}_path") %>')
  })

  test.each([
    ["eval code", "eval"],
    ["self.eval(code)", "eval"],
    ["Kernel.eval(code)", "eval"],
    ["Kernel::eval(code)", "eval"],
    ["::Kernel.eval(code)", "eval"],
    ["binding.eval(code)", "eval"],
    ["Kernel.binding.eval(code)", "eval"],
    ["TOPLEVEL_BINDING.eval(code)", "eval"],
    ["eval(code, binding)", "eval"],
    ["instance_eval(code)", "instance_eval"],
    ["@product.instance_eval(code)", "instance_eval"],
    ["@product&.instance_eval(code)", "instance_eval"],
    ["Product.class_eval(code)", "class_eval"],
    ["Helpers.module_eval(code)", "module_eval"],
  ])("flags %s", (code, method) => {
    expectOffense(`Avoid using \`${method}\` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.`, [1, 4])

    assertOffenses(`<%= ${code} %>`)
  })

  test("flags eval in silent tags, control flow, blocks and attribute values", () => {
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [1, 3])
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [2, 6])
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [6, 6])
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [8, 16])

    assertOffenses(dedent`
      <% eval(code) %>
      <% if eval(condition) %>
        <p>Active</p>
      <% end %>
      <% products.each do |product| %>
        <%= eval(product.template) %>
      <% end %>
      <div class="<%= eval(name) %>"></div>
    `)
  })

  test("flags a nested eval separately", () => {
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [1, 4])
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [1, 9])

    assertOffenses("<%= eval(eval(code)) %>")
  })

  test("reports the location after a multi-byte character", () => {
    expectOffense("Avoid using `eval` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.", [2, 8])

    assertOffenses(dedent`
      <%# é %>
      <p>é<%= eval(code) %></p>
    `)
  })

  test("does not flag calls that take a block", () => {
    assertNoOffenses(dedent`
      <% builder.instance_eval { title "Products" } %>
      <% builder.instance_eval(&block) %>
      <% builder.instance_eval(*arguments) { title "Products" } %>
      <% builder.instance_eval(*arguments, &block) %>
      <% Product.class_eval do %>
        <p>Products</p>
      <% end %>
    `)
  })

  test("does not flag eval on another object", () => {
    assertNoOffenses(dedent`
      <%= redis.eval(script) %>
      <%= Calculator.eval("1 + 1") %>
      <%= Calculator::Kernel.eval("1 + 1") %>
    `)
  })

  test("does not flag locals, longer names, comments, strings and text", () => {
    assertNoOffenses(dedent`
      <% eval = @product.evaluation %>
      <%= eval %>
      <%= method(:eval) %>
      <%= evaluate(code) %>
      <%= instance_exec(product, &block) %>
      <%# eval(code) %>
      <%= "eval(code)" %>
      <p>eval(code)</p>
      <script>eval("1 + 1")</script>
    `)
  })

  test("does not flag url_for", () => {
    assertNoOffenses('<%= link_to "Back", url_for(action: :index) %>')
  })
})
