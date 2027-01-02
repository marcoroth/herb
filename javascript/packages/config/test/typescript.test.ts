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

  function tsconfig() {
    return readFileSync(join(testDir, "tsconfig.json"), "utf-8")
  }

  function herbTsconfig() {
    const path = join(testDir, "tsconfig.herb.json")

    return existsSync(path) ? readFileSync(path, "utf-8") : null
  }

  test("creates a config that extends the one of the project", () => {
    installTypeScript("7.1.2")
    writeTsconfig("{ // ours\n}")

    expect(addTypeScriptContentMapper(testDir)).toEqual({ referenced: true })
    expect(herbTsconfig()).toMatchInlineSnapshot(`
      "{
        "extends": "./tsconfig.json",
        "compilerOptions": {
          "composite": true,
          "declaration": true,
          "incremental": true,
          "noEmit": false,
          "emitDeclarationOnly": true,
          "rootDir": ".",
          "outDir": "node_modules/.cache/herb",
          "tsBuildInfoFile": "node_modules/.cache/herb/tsconfig.tsbuildinfo"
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
    expect(tsconfig()).toBe('{ // ours\n  "references": [{ "path": "./tsconfig.herb.json" }]\n}')
  })

  test.each([
    ["an empty config", "{}", '{\n  "references": [{ "path": "./tsconfig.herb.json" }]\n}'],
    ["a config on one line", '{ "include": ["src"] }', '{ "references": [{ "path": "./tsconfig.herb.json" }], "include": ["src"] }'],
    ["a config without spaces", '{"include":["src"]}', '{"references": [{ "path": "./tsconfig.herb.json" }], "include":["src"]}'],
    [
      "comments and tabs",
      '/* Ours { */\n{\n\t// Visit https://aka.ms/tsconfig\n\t"include": ["src"], // sources\n}\n',
      '/* Ours { */\n{\n\t// Visit https://aka.ms/tsconfig\n\t"references": [{ "path": "./tsconfig.herb.json" }],\n\t"include": ["src"], // sources\n}\n'
    ],
    ["Windows line endings", '{\r\n  "include": ["src"]\r\n}\r\n', '{\r\n  "references": [{ "path": "./tsconfig.herb.json" }],\r\n  "include": ["src"]\r\n}\r\n'],
  ])("references the new config in %s", (_name, content, expected) => {
    installTypeScript("7.1.2")
    writeTsconfig(content)

    expect(addTypeScriptContentMapper(testDir)).toEqual({ referenced: true })
    expect(tsconfig()).toBe(expected)
  })

  test.each([
    ["already has references", '{ "references": [{ "path": "./packages/web" }] }'],
    ["isn't an object", "[]"],
    ["is empty", ""],
    ["can't be parsed", "{ include: [] }"],
  ])("leaves a tsconfig.json alone that %s", (_name, content) => {
    installTypeScript("7.1.2")
    writeTsconfig(content)

    expect(addTypeScriptContentMapper(testDir)).toEqual({ referenced: false })
    expect(tsconfig()).toBe(content)
    expect(herbTsconfig()).not.toBeNull()
  })

  test.each(["7.1.0", "7.10.0", "8.0.0-beta"])("supports TypeScript %s", (version) => {
    installTypeScript(version)
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toEqual({ referenced: true })
  })

  test.each(["5.9.3", "6.0.2", "7.0.4"])("skips TypeScript %s", (version) => {
    installTypeScript(version)
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toBeNull()
    expect(herbTsconfig()).toBeNull()
  })

  test("finds TypeScript 7 next to an older version", () => {
    installTypeScript("6.0.2")
    installTypeScript("7.1.2", "@typescript/native")
    writeTsconfig()

    expect(addTypeScriptContentMapper(testDir)).toEqual({ referenced: true })
  })

  test("finds TypeScript in the root of a workspace", () => {
    const packageDir = join(testDir, "packages/web")

    installTypeScript("7.1.2")
    mkdirSync(packageDir, { recursive: true })
    writeFileSync(join(packageDir, "tsconfig.json"), "{}")

    expect(addTypeScriptContentMapper(packageDir)).toEqual({ referenced: true })
    expect(existsSync(join(packageDir, "tsconfig.herb.json"))).toBe(true)
  })

  test("skips a project without TypeScript or without a tsconfig.json", () => {
    writeTsconfig()
    expect(addTypeScriptContentMapper(testDir)).toBeNull()

    rmSync(join(testDir, "tsconfig.json"))
    installTypeScript("7.1.2")
    expect(addTypeScriptContentMapper(testDir)).toBeNull()
  })

  test("skips a project that already uses the content mapper", () => {
    installTypeScript("7.1.2")
    writeTsconfig('{ "contentMappers": [{ "package": "@herb-tools/ts-content-mapper" }] }')

    expect(addTypeScriptContentMapper(testDir)).toBeNull()
  })

  test("doesn't overwrite an existing tsconfig.herb.json", () => {
    installTypeScript("7.1.2")
    writeTsconfig()
    writeFileSync(join(testDir, "tsconfig.herb.json"), "{}")

    expect(addTypeScriptContentMapper(testDir)).toBeNull()
    expect(herbTsconfig()).toBe("{}")
  })
})
