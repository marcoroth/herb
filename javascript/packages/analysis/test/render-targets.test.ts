import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { isERBRenderNode } from "@herb-tools/core"

import { matchesTarget, pathsForTarget, possibleRenderTargets } from "../src/render-targets"

import type { Node } from "@herb-tools/core"

function targetsOf(call: string, isPartialKnown = false): string[] {
  const document = Herb.parse(`<%= ${call} %>`, { render_nodes: true, prism_nodes: true }).value
  const render = document.children.find((node: Node) => isERBRenderNode(node))

  if (!render || !isERBRenderNode(render)) throw new Error(`No render call in ${call}`)

  return possibleRenderTargets(render.prismNode, isPartialKnown)
}

beforeAll(async () => {
  await Herb.load()
})

describe("possibleRenderTargets", () => {
  test.each([
    [`render "posts/card"`, ["posts/card"]],
    [`render "posts/#{type}"`, ["posts/*"]],
    [`render "#{type}/card"`, ["*/card"]],
    [`render partial: "posts/#{type}_card"`, ["posts/*_card"]],
    [`render partial_name`, ["*"]],
    [`render @post`, ["*"]],
    [`render partial: entry, locals: { a: 1 }`, ["*"]],
    [`render layout: "shared/box"`, ["shared/box"]],
    [`render partial: "posts/#{type}", layout: "shared/box"`, ["posts/*", "shared/box"]],
    [`render partial: entry, collection: entries, spacer_template: "shared/line"`, ["*", "shared/line"]],
    [`render layout: "shared/box", **options`, ["*"]],
    [`render partial: entry, layout: false`, ["*"]],
    [`render "posts/#{type}", layout: "shared/box"`, ["posts/*"]],
    [`render template: "posts/show", layout: nil`, []],
    [`render(*arguments)`, ["*"]],
    [`render(**options)`, ["*"]],
    [`render CardComponent.new(title: title)`, ["*/card_component"]],
    [`render Admin::HTMLCard.new`, ["*/html_card"]],
    [`render PlanBOption.new`, ["*/plan_b_option"]],
    [`render RowComponent.with_collection(rows)`, ["*/row_component"]],
    [`render plain: text`, []],
  ])("%s", (call, targets) => {
    expect(targetsOf(call)).toEqual(targets)
  })

  test("leaves out the partial when it's known", () => {
    expect(targetsOf(`render "posts/card"`, true)).toEqual([])
    expect(targetsOf(`render partial: "posts/card", layout: "shared/box"`, true)).toEqual(["shared/box"])
    expect(targetsOf(`render partial: "posts/card", layout: false`, true)).toEqual([])
    expect(targetsOf(`render "posts/card", layout: :row`, true)).toEqual([])
  })
})

describe("pathsForTarget", () => {
  test("anchors a name with a directory in every view root", () => {
    expect(pathsForTarget("posts/*", ["app/views", "engines/blog/app/views"])).toEqual(["app/views/posts/*", "engines/blog/app/views/posts/*"])
  })

  test("looks for a name without a directory in any directory", () => {
    expect(pathsForTarget("card", ["app/views"])).toEqual(["app/views/card", "app/views/*/card"])
  })

  test("looks for every name in any directory when the view root isn't known", () => {
    expect(pathsForTarget("posts/card", ["."])).toEqual(["posts/card", "*/posts/card"])
  })

  test("leaves out the template extension and a leading slash", () => {
    expect(pathsForTarget("posts/card.html.erb", ["app/views"])).toEqual(["app/views/posts/card"])
    expect(pathsForTarget("/posts/card", ["app/views"])).toEqual(["app/views/posts/card"])
  })
})

describe("matchesTarget", () => {
  const CARD = "app/views/posts/big_card"

  test.each(["app/views/posts/big_card", "app/views/*", "app/views/posts/*", "app/views/*/big_card", "app/views/posts/*_card", "app/views/*/*_*"])("%s matches", path => {
    expect(matchesTarget(path.split("*"), CARD)).toBe(true)
  })

  test.each(["app/views/posts/card", "app/views/users/*", "app/views/*/card", "app/views/posts/big_card*card", "app/views/posts/big_card/*"])("%s doesn't match", path => {
    expect(matchesTarget(path.split("*"), CARD)).toBe(false)
  })
})
