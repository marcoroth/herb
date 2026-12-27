import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { relevantParserOptions } from "../src/relevant-parser-options.js"

const repositorySource = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), "utf8")

describe("relevantParserOptions", () => {
  it("turns off every transform when the source has nothing they react to", () => {
    const options = {
      action_view_helpers: true,
      transform_conditionals: true,
      render_nodes: true,
      iteration_nodes: true,
      herb_directives: true,
      strict_locals: true,
      dot_notation_tags: true,
      prism_nodes: true,
      strict: false,
    }

    expect(relevantParserOptions("<div><%= user.name %></div>", options)).toEqual({
      action_view_helpers: false,
      transform_conditionals: false,
      render_nodes: false,
      iteration_nodes: false,
      herb_directives: false,
      strict_locals: false,
      dot_notation_tags: false,
      prism_nodes: true,
      strict: false,
    })
  })

  it("keeps options the source has text for", () => {
    const options = { render_nodes: true, iteration_nodes: true, herb_directives: true, strict_locals: true, dot_notation_tags: true }

    expect(relevantParserOptions("<%= render 'a' %>", options).render_nodes).toBe(true)
    expect(relevantParserOptions("<% items.each do |item| %><% end %>", options).iteration_nodes).toBe(true)
    expect(relevantParserOptions("<%# herb:disable all %>", options).herb_directives).toBe(true)
    expect(relevantParserOptions("<%# locals: (user:) %>", options).strict_locals).toBe(true)
    expect(relevantParserOptions("<%= helper(**) %>", options).strict_locals).toBe(true)
    expect(relevantParserOptions("<Dialog.Button></Dialog.Button>", options).dot_notation_tags).toBe(true)
    expect(relevantParserOptions("<div></Dialog.Button>", options).dot_notation_tags).toBe(true)
  })

  it("does not turn on options the caller left off", () => {
    expect(relevantParserOptions("<%= render 'a' if admin? %>", {})).toEqual({})
  })

  it("keeps transform_conditionals for postfix and ternary conditionals", () => {
    expect(relevantParserOptions("<%= a if b %>", { transform_conditionals: true }).transform_conditionals).toBe(true)
    expect(relevantParserOptions("<%= a unless b %>", { transform_conditionals: true }).transform_conditionals).toBe(true)
    expect(relevantParserOptions("<%= a ? b : c %>", { transform_conditionals: true }).transform_conditionals).toBe(true)
    expect(relevantParserOptions("<%= gift.notify %>", { transform_conditionals: true }).transform_conditionals).toBe(false)
  })

  it("keeps the conditional transforms action_view_helpers turns on when it turns it off", () => {
    expect(relevantParserOptions("<%= a if b %>", { action_view_helpers: true })).toEqual({
      action_view_helpers: false,
      transform_conditionals: true,
    })
  })

  it("turns off transform_conditionals when action_view_helpers already turns them on", () => {
    expect(relevantParserOptions("<%= tag.div if b %>", { action_view_helpers: true, transform_conditionals: true })).toEqual({
      action_view_helpers: true,
      transform_conditionals: false,
    })
  })

  it("keeps action_view_helpers for every tag helper the parser transforms", () => {
    const helpers = [...repositorySource("src/analyze/action_view/registry.c").matchAll(/extern const tag_helper_handler_T (\w+)_handler;/g)].map(match => match[1])

    expect(helpers.length).toBeGreaterThan(0)

    for (const helper of helpers) {
      expect(relevantParserOptions(`<%= ${helper} %>`, { action_view_helpers: true }).action_view_helpers, helper).toBe(true)
    }
  })

  it("keeps iteration_nodes for every iteration method the parser recognizes", () => {
    for (const method of ["each_with_index", "times", "upto", "downto", "step", "flat_map", "filter_map", "reject", "cycle"]) {
      expect(relevantParserOptions(`<% items.${method} do |item| %><% end %>`, { iteration_nodes: true }).iteration_nodes, method).toBe(true)
    }
  })

  it("keeps the options whose prefix the parser matches", () => {
    const strictLocalsPrefix = repositorySource("src/analyze/strict_locals.c").match(/#define STRICT_LOCALS_PREFIX "([^"]+)"/)?.[1]
    const herbDirectivePrefix = repositorySource("src/analyze/herb_directives.c").match(/#define HERB_DIRECTIVE_PREFIX "([^"]+)"/)?.[1]

    expect(relevantParserOptions(`<%# ${strictLocalsPrefix} () %>`, { strict_locals: true }).strict_locals).toBe(true)
    expect(relevantParserOptions(`<%# ${herbDirectivePrefix}disable %>`, { herb_directives: true }).herb_directives).toBe(true)
  })
})
