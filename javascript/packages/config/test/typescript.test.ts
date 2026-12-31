import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs"
import { join } from "path"
import { tmpdir } from "os"

import { addTypeScriptContentMapper } from "../src/typescript.js"

describe("addTypeScriptContentMapper", () => {
  let testDir: string

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "herb-typescript-test-"))
  })

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true })
  })

  function installTypeScript(version: string, name = "typescript") {
    const directory = join(testDir, "node_modules", name)

    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, "package.json"), JSON.stringify({ version }))
  }

  function writeTsconfig(content = "{}") {
    writeFileSync(join(testDir, "tsconfig.json"), content)
  }

  function herbTsconfig() {
    const path = join(testDir, "tsconfig.herb.json")

    return existsSync(path) ? readFileSync(path, "utf-8") : null
  }

  test("creates a config that extends the one of the project", () => {
    installTypeScript("7.1.2")
    writeTsconfig("{ // ours\n}")

    expect(addTypeScriptContentMapper(testDir)).toBe(true)
    expect(herbTsconfig()).toMatchInlineSnapshot(`
      "{
        "extends": "./tsconfig.json",
        "compilerOptions": {
          "noEmit": true
        },
        "contentMappers": [
          {
            "package": "@herb-tools/ts-content-mapper"
          }
        ],
        "files": [],
        "include": [
          "**/*.html.erb",
          "**/*.html.herb"
        ]
      }
      "
    `)
    expect(readFileSync(join(testDir, "tsconfig.json"), "utf-8")).toBe("{ // ours\n}")
  })

  test.each(["7.1.0", "7.10.0", "8.0.0-beta"])("supports TypeScript %s", (version) => {
    installTypeScript(version)
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toBe(true)
  })

  test.each(["5.9.3", "6.0.2", "7.0.4"])("skips TypeScript %s", (version) => {
    installTypeScript(version)
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toBe(false)
    expect(herbTsconfig()).toBeNull()
  })

  test("finds TypeScript 7 next to an older version", () => {
    installTypeScript("6.0.2")
    installTypeScript("7.1.2", "@typescript/native")
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toBe(true)
  })

  test("finds TypeScript in the root of a workspace", () => {
    const packageDir = join(testDir, "packages/web")

    installTypeScript("7.1.2")
    mkdirSync(packageDir, { recursive: true })
    writeFileSync(join(packageDir, "tsconfig.json"), "{}")

    expect(addTypeScriptContentMapper(packageDir)).toBe(true)
    expect(existsSync(join(packageDir, "tsconfig.herb.json"))).toBe(true)
  })

  test("skips a project without TypeScript or without a tsconfig.json", () => {
    writeTsconfig()
    expect(addTypeScriptContentMapper(testDir)).toBe(false)

    rmSync(join(testDir, "tsconfig.json"))
    installTypeScript("7.1.2")
    expect(addTypeScriptContentMapper(testDir)).toBe(false)
  })

  test("skips a project that already uses the content mapper", () => {
    installTypeScript("7.1.2")
    writeTsconfig('{ "contentMappers": [{ "package": "@herb-tools/ts-content-mapper" }] }')

    expect(addTypeScriptContentMapper(testDir)).toBe(false)
  })

  test("doesn't overwrite an existing tsconfig.herb.json", () => {
    installTypeScript("7.1.2")
    writeTsconfig()
    writeFileSync(join(testDir, "tsconfig.herb.json"), "{}")

    expect(addTypeScriptContentMapper(testDir)).toBe(false)
    expect(herbTsconfig()).toBe("{}")
  })
})
