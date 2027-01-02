import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { isERBBlockNode } from "@herb-tools/core"

import { isDetachedBlock, openedBlockCall } from "../src/detached-blocks"

import type { ERBBlockNode } from "@herb-tools/core"

beforeAll(async () => {
  await Herb.load()
})

function blockIn(opening: string): ERBBlockNode {
  const block = Herb.parse(`${opening}<p>Text</p><% end %>`, { prism_nodes: true }).value.children.find(isERBBlockNode)

  if (!block) throw new Error(`No block in ${opening}`)

  return block
}

describe("openedBlockCall", () => {
  test.each([
    ["<% content_for :head do %>", "content_for"],
    ["<% body = capture do %>", "capture"],
    ["<% card = tap { 1 }.then do |value| %>", "then"],
    ["<%= card title: content_for(:title) do %>", "card"],
  ])("finds the call in %s", (opening, name) => {
    expect(openedBlockCall(blockIn(opening))?.name).toBe(name)
  })
})

describe("isDetachedBlock", () => {
  test.each([
    ["<% content_for :head do %>", true],
    ["<% body = capture do %>", true],
    ["<%= capture do %>", false],
    ["<%= card title: content_for(:title) do %>", false],
    ["<% tap do |capture| %>", false],
    ["<% helper.content_for :head do %>", false],
  ])("for %s is %s", (opening, expected) => {
    expect(isDetachedBlock(blockIn(opening))).toBe(expected)
  })
})
