import { describe, test, expect } from "vitest"

import { withinBounds, withinRegionRange } from "../src/markup/anchors"

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

describe("nodes that are not in the same tree", () => {
  const nodes = ["a", "b", "c"].map((name) => document.createComment(name))

  test.each(ORDERS)("are never within bounds, in the order %i, %i, %i", (start, end, node) => {
    expect(withinBounds({ start: nodes[start], end: nodes[end] }, nodes[node])).toBe(false)
  })

  test.each(ORDERS)("are never within a region range, in the order %i, %i, %i", (start, end, node) => {
    expect(withinRegionRange({ start: nodes[start], end: nodes[end], parent: null, item: null }, nodes[node])).toBe(false)
    expect(withinRegionRange({ start: nodes[start], end: null, parent: null, item: null }, nodes[node])).toBe(false)
  })
})

describe("nodes in the same detached tree", () => {
  const [before, start, inside, end, after] = ["before", "start", "inside", "end", "after"].map((name) => document.createComment(name))

  document.createDocumentFragment().append(before, start, inside, end, after)

  test("are compared by their position", () => {
    const nodes = [before, start, inside, end, after]

    expect(nodes.filter((node) => withinBounds({ start, end }, node))).toEqual([inside])
    expect(nodes.filter((node) => withinRegionRange({ start, end, parent: null, item: null }, node))).toEqual([inside])
    expect(nodes.filter((node) => withinRegionRange({ start, end: null, parent: null, item: null }, node))).toEqual([inside, end, after])
  })
})
