import fs from "fs"
import path from "path"
import { describe, test, expect } from "vitest"

const packagePath = path.resolve(__dirname, "..")
const libherbPath = path.resolve(packagePath, "../../../src")
const extensionPath = path.join(packagePath, "extension")

const ONLY_FOR_THE_EXECUTABLE = ["main.c"]

const bindingGyp = fs.readFileSync(path.join(packagePath, "binding.gyp"), "utf-8")

function listedSources(directory: string): string[] {
  const prefix = `./extension/${directory}`

  return [...bindingGyp.matchAll(/^\s*"([^"]+\.c(?:pp)?)",?$/gm)]
    .map(([, source]) => source)
    .filter((source) => source.startsWith(prefix))
    .map((source) => source.slice(prefix.length))
    .sort()
}

function sourcesIn(directory: string): string[] {
  return fs
    .readdirSync(directory, { recursive: true, encoding: "utf-8" })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => file.endsWith(".c"))
    .sort()
}

describe("binding.gyp", () => {
  test("lists every libherb source", () => {
    const sources = sourcesIn(libherbPath).filter((source) => !ONLY_FOR_THE_EXECUTABLE.includes(source))

    expect(listedSources("libherb/")).toEqual(sources)
  })

  test("lists every Prism source", () => {
    expect(listedSources("prism/src/")).toEqual(sourcesIn(path.join(extensionPath, "prism/src")))
  })

  test("lists every source of the extension", () => {
    const listed = listedSources("").filter((source) => source.endsWith(".cpp"))
    const sources = fs.readdirSync(extensionPath).filter((file) => file.endsWith(".cpp")).sort()

    expect(listed).toEqual(sources)
  })
})
