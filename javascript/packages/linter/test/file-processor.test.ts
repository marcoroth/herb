import { describe, test, expect, beforeAll, vi } from "vitest"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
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

  test("rebuilds the linter when the rule selection changes", async () => {
    const buildRenderGraph = vi.spyOn(analysis, "buildRenderGraph")
    const processor = new FileProcessor()
    const files = ["test/fixtures/multiple-rule-offenses.html.erb"]

    try {
      await processor.processFiles(files, "json", { only: ["html-no-duplicate-ids"] })

      expect(buildRenderGraph).not.toHaveBeenCalled()

      await processor.processFiles(files, "json", { only: ["html-no-nested-links"] })

      expect(buildRenderGraph).toHaveBeenCalledOnce()
    } finally {
      buildRenderGraph.mockRestore()
    }
  })

  describe("with a custom rule that declares no index", () => {
    function projectWithRule(check: string): string {
      const root = mkdtempSync(join(tmpdir(), "herb-file-processor-"))

      mkdirSync(join(root, ".herb/rules"), { recursive: true })
      mkdirSync(join(root, "app/views/posts"), { recursive: true })
      writeFileSync(join(root, "app/views/posts/index.html.erb"), "<p>Posts</p>\n")
      writeFileSync(join(root, ".herb/rules/custom.mjs"), `export default class CustomRule {\n  static ruleName = "custom-rule"\n  static introducedIn = "0.1.0"\n  check(_result, context) { ${check} }\n}\n`)

      return root
    }

    test("builds both indexes", async () => {
      const buildPartialIndex = vi.spyOn(analysis, "buildPartialIndex")
      const buildRenderGraph = vi.spyOn(analysis, "buildRenderGraph")
      const root = projectWithRule("return []")

      try {
        await new FileProcessor().processFiles(["app/views/posts/index.html.erb"], "json", { projectPath: root, loadCustomRules: true, only: ["custom-rule"] })

        expect(buildPartialIndex).toHaveBeenCalledOnce()
        expect(buildRenderGraph).toHaveBeenCalledOnce()
      } finally {
        buildPartialIndex.mockRestore()
        buildRenderGraph.mockRestore()
        rmSync(root, { recursive: true, force: true })
      }
    })

    test("raises when the rule reads an index", async () => {
      const root = projectWithRule("context.partials.lookup(\"posts/card\"); return []")

      try {
        await expect(new FileProcessor().processFiles(["app/views/posts/index.html.erb"], "json", { projectPath: root, loadCustomRules: true, only: ["custom-rule"] })).rejects.toThrow(
          "Rule `custom-rule` reads `context.partials` but doesn't declare `static needsPartialIndex = true`."
        )
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })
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
