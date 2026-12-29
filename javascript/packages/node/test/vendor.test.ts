import fs from "fs"
import os from "os"
import path from "path"
import dedent from "dedent"
import { spawnSync } from "child_process"
import { describe, test, expect, beforeEach, afterEach } from "vitest"

const vendorScript = path.resolve(__dirname, "../bin/vendor.cjs")

const vendoredFiles = [
  "libherb/herb.c",
  "libherb/herb.h",
  "libherb/include/herb.h",
  "prism/LICENSE.md",
  "prism/include/prism.h",
  "prism/src/prism.c",
]

describe("vendor script", () => {
  let root: string
  let prismPath: string
  let packagePath: string
  let extensionPath: string

  function write(filePath: string, content = "") {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content)
  }

  function vendor(...nodeArguments: string[]) {
    const binPath = path.join(root, "bin")

    return spawnSync(
      process.execPath,
      [...nodeArguments, path.join(packagePath, "bin/vendor.cjs")],
      {
        env: {
          ...process.env,
          PATH: `${binPath}${path.delimiter}${process.env.PATH}`,
        },
      },
    ).status
  }

  function extensionFiles() {
    return fs
      .readdirSync(extensionPath, { recursive: true, encoding: "utf-8" })
      .filter((file) => fs.statSync(path.join(extensionPath, file)).isFile())
      .sort()
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "herb-node-vendor-"))
    prismPath = path.join(root, "prism")
    packagePath = path.join(root, "javascript/packages/node")
    extensionPath = path.join(packagePath, "extension")

    write(path.join(prismPath, "LICENSE.md"), "Prism license")
    write(path.join(prismPath, "include/prism.h"))
    write(path.join(prismPath, "src/prism.c"))
    write(path.join(root, "src/herb.c"))
    write(path.join(root, "src/include/herb.h"))
    write(path.join(root, "bin/bundle"), `#!/bin/sh\necho "${prismPath}"\n`)
    write(
      path.join(packagePath, "bin/vendor.cjs"),
      fs.readFileSync(vendorScript, "utf-8"),
    )

    fs.chmodSync(path.join(root, "bin/bundle"), 0o755)
  })

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  test("copies Prism, its license and libherb", () => {
    expect(vendor()).toBe(0)
    expect(extensionFiles()).toEqual(vendoredFiles)
  })

  test("starts over after a run that failed to copy the license", () => {
    fs.rmSync(path.join(prismPath, "LICENSE.md"))
    expect(vendor()).toBe(1)

    write(path.join(prismPath, "LICENSE.md"), "Prism license")
    expect(vendor()).toBe(0)
    expect(extensionFiles()).toEqual(vendoredFiles)
  })

  test("starts over after a run that stopped while writing the license", () => {
    const interruptPath = path.join(root, "interrupt.cjs")

    write(
      interruptPath,
      dedent`
        const fs = require("fs")
        const path = require("path")
        const { writeFileSync } = fs

        fs.writeFileSync = (target, content) => {
          if (path.basename(target).startsWith("LICENSE.md")) {
            writeFileSync(target, "")
            throw new Error("No space left on device")
          }

          writeFileSync(target, content)
        }
      `,
    )

    expect(vendor("--require", interruptPath)).toBe(1)
    expect(vendor()).toBe(0)
    expect(extensionFiles()).toEqual(vendoredFiles)
    expect(
      fs.readFileSync(path.join(extensionPath, "prism/LICENSE.md"), "utf-8"),
    ).toBe("Prism license")
  })

  test("fails when the Prism license is not a file", () => {
    fs.rmSync(path.join(prismPath, "LICENSE.md"))
    fs.mkdirSync(path.join(prismPath, "LICENSE.md"))

    expect(vendor()).toBe(1)
  })

  test("replaces vendored files that have no Prism license", () => {
    write(path.join(extensionPath, "prism/src/removed.c"))
    write(path.join(extensionPath, "libherb/removed.c"))

    expect(vendor()).toBe(0)
    expect(extensionFiles()).toEqual(vendoredFiles)
  })

  test("skips when everything is already vendored", () => {
    expect(vendor()).toBe(0)
    write(path.join(extensionPath, "prism/src/local.c"))

    expect(vendor()).toBe(0)
    expect(extensionFiles()).toEqual(
      [...vendoredFiles, "prism/src/local.c"].sort(),
    )
  })
})
