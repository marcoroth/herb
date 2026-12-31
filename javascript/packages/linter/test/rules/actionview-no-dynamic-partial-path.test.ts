import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoDynamicPartialPathRule } from "../../src/rules/actionview-no-dynamic-partial-path.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoDynamicPartialPathRule)

describe("actionview-no-dynamic-partial-path", () => {
  test("flags an interpolated path in the keyword form", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses('<%= render partial: "users/#{user.role}" %>')
  })

  test("flags an interpolated path in the shorthand form", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses('<%= render "components/#{name}" %>')
  })

  test("reports the offense on the path expression", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.", [1, 20])

    assertOffenses('<%= render partial: "users/#{user.role}" %>')
  })

  test("flags a variable used as an explicit partial path", () => {
    expectOffense("The partial name comes from a variable or method call, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses(`<%= render partial: partial_name %>`)
  })

  test("flags an instance variable used as an explicit partial path", () => {
    expectOffense("The partial name comes from a variable or method call, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses(`<%= render partial: @partial %>`)
  })

  test("flags a concatenated path", () => {
    expectOffense("The partial name comes from a variable or method call, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses(`<%= render partial: "users/" + kind %>`)
  })

  test("flags adjacent string literals with an interpolated part", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses('<%= render partial: "posts/" "#{kind}" %>')
  })

  test("flags three adjacent string literals with an interpolated part", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses('<%= render "posts/" "cards/" "#{kind}" %>')
  })

  test("flags a dynamic path inside markup", () => {
    expectOffense("The partial name is interpolated, so it is only known at runtime. Use a literal name, or branch between literal names, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.")

    assertOffenses(dedent`
      <div class="row">
        <%= render partial: "users/#{user.role}" %>
      </div>
    `)
  })

  test("does not flag a literal path in the shorthand form", () => {
    assertNoOffenses(`<%= render "users/card" %>`)
  })

  test("does not flag a literal path in the keyword form", () => {
    assertNoOffenses(`<%= render partial: "users/card" %>`)
  })

  test("does not flag a literal path with locals", () => {
    assertNoOffenses(`<%= render partial: "users/card", locals: { user: @user } %>`)
  })

  test("does not flag adjacent string literals in the shorthand form", () => {
    assertNoOffenses(`<%= render "posts/" "card" %>`)
  })

  test("does not flag adjacent string literals in the keyword form", () => {
    assertNoOffenses(`<%= render partial: "posts/" "card" %>`)
  })

  test("does not flag three adjacent string literals", () => {
    assertNoOffenses(`<%= render partial: "posts/" "cards/" "card" %>`)
  })

  test("does not flag a ternary between literal paths", () => {
    assertNoOffenses(`<%= render partial: current_user.admin? ? "admin/header" : "user/header" %>`)
  })

  test("does not flag a nested ternary between literal paths", () => {
    assertNoOffenses(`<%= render partial: a? ? "one" : b? ? "two" : "three" %>`)
  })

  test("does not flag an object render", () => {
    assertNoOffenses(`<%= render @products %>`)
  })

  test("does not flag a bare identifier in the shorthand form", () => {
    assertNoOffenses(`<%= render partial_name %>`)
  })

  test("does not flag a collection render with a literal path", () => {
    assertNoOffenses(`<%= render partial: "users/card", collection: @users %>`)
  })

  test("does not flag a render with no partial keyword", () => {
    assertNoOffenses(`<%= render template: "layouts/base" %>`)
  })

  test("does not flag a dynamic value in an unrelated keyword", () => {
    assertNoOffenses(`<%= render partial: "users/card", collection: @users.where(role: role) %>`)
  })

  test("does not flag a silent render, which actionview-no-silent-render owns", () => {
    assertNoOffenses('<% render partial: "users/#{user.role}" %>')
  })

  test("does not flag a trimmed silent render", () => {
    assertNoOffenses('<%- render partial: partial_name %>')
  })
})
