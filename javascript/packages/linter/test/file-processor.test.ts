import { describe, test, expect, beforeAll, vi } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import * as analysis from "@herb-tools/analysis/node"

import { FileProcessor } from "../src/cli/file-processor.js"

describe("FileProcessor", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("skips building both indexes when cross-file analysis is disabled", async () => {
    const buildPartialIndex = vi.spyOn(analysis, "buildPartialIndex")
    const buildRenderGraph = vi.spyOn(analysis, "buildRenderGraph")

    try {
      const processor = new FileProcessor()
      const files = ["test/fixtures/multiple-rule-offenses.html.erb"]

      await processor.processFiles(files, "json", { crossFile: false })

      expect(buildPartialIndex).not.toHaveBeenCalled()
      expect(buildRenderGraph).not.toHaveBeenCalled()

      await processor.processFiles(files, "json")

      expect(buildPartialIndex).toHaveBeenCalledOnce()
      expect(buildRenderGraph).toHaveBeenCalledOnce()
    } finally {
      buildPartialIndex.mockRestore()
      buildRenderGraph.mockRestore()
    }
  })

  test("builds only the indexes the enabled rules need", async () => {
    const buildPartialIndex = vi.spyOn(analysis, "buildPartialIndex")
    const buildRenderGraph = vi.spyOn(analysis, "buildRenderGraph")
    const files = ["test/fixtures/multiple-rule-offenses.html.erb"]

    try {
      await new FileProcessor().processFiles(files, "json", { only: ["html-no-duplicate-ids"] })

      expect(buildPartialIndex).not.toHaveBeenCalled()
      expect(buildRenderGraph).not.toHaveBeenCalled()

      await new FileProcessor().processFiles(files, "json", { only: ["actionview-no-mistyped-locals"] })

      expect(buildPartialIndex).toHaveBeenCalledOnce()
      expect(buildRenderGraph).not.toHaveBeenCalled()

      await new FileProcessor().processFiles(files, "json", { only: ["html-no-nested-links"] })

      expect(buildPartialIndex).toHaveBeenCalledTimes(2)
      expect(buildRenderGraph).toHaveBeenCalledOnce()
    } finally {
      buildPartialIndex.mockRestore()
      buildRenderGraph.mockRestore()
    }
  })

  test("doesn't inline file content into offenses", async () => {
    const processor = new FileProcessor()
    const result = await processor.processFiles(["test/fixtures/multiple-rule-offenses.html.erb"], "simple")

    expect(result.allOffenses.length).toBeGreaterThan(0)

    for (const offense of result.allOffenses) {
      expect(offense.content).toBeUndefined()
    }
  })
})
