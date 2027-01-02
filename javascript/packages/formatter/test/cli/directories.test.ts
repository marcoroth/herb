import dedent from "dedent"
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import { dirname, join, relative, resolve } from "path"

import { execBinary, expectExitCode } from "./cli-helpers"

describe("CLI directory arguments", () => {
  let directory: string

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "herb-format-")))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  const createProject = async (files: string[], config = "") => {
    await writeFile(join(directory, ".herb.yml"), `formatter:\n  enabled: true\n${config}`)

    for (const file of files) {
      await mkdir(dirname(join(directory, file)), { recursive: true })
      await writeFile(join(directory, file), "<div><p>Not formatted</p></div>")
    }
  }

  const unformattedFiles = (...args: string[]) => unformattedFilesFrom(directory, ...args)

  const unformattedFilesFrom = async (cwd: string, ...args: string[]): Promise<string[]> => {
    const result = await execBinary(["--check", ...args], undefined, { cwd, stdin: "ignore" })

    expectExitCode(result, 1)

    return result.stdout
      .split("\n")
      .map(line => line.trim())
      .filter(line => line.endsWith(".erb"))
      .map(file => relative(directory, resolve(cwd, file)))
      .sort()
  }

  const projectArguments: [string, () => string[]][] = [
    ["no argument", () => []],
    [".", () => ["."]],
    ["./", () => ["./"]],
    ["the absolute path", () => [directory]],
  ]

  it.each(projectArguments)("checks every file in the project with %s", async (_name, args) => {
    await createProject(["index.html.erb", "app/views/show.html.erb"])

    expect(await unformattedFiles(...args())).toEqual(["app/views/show.html.erb", "index.html.erb"])
  })

  it.each(projectArguments)("checks a project with templates only in its root with %s", async (_name, args) => {
    await createProject(["index.html.erb"])

    expect(await unformattedFiles(...args())).toEqual(["index.html.erb"])
  })

  it.each(projectArguments)("checks included files of an excluded directory with %s", async (_name, args) => {
    await createProject(["vendor/keep/show.html.erb", "vendor/other/show.html.erb"], dedent`
      files:
        include:
          - "vendor/keep/**/*.html.erb"
        exclude:
          - "vendor/**"
    `)

    expect(await unformattedFiles(...args())).toEqual(["vendor/keep/show.html.erb"])
  })

  it.each([
    ["its directory and the file", () => [".", "index.html.erb"]],
    ["the file and its directory", () => ["index.html.erb", "."]],
    ["two spellings of a relative path", () => ["index.html.erb", "./index.html.erb"]],
    ["a glob and the absolute path", () => ["*.html.erb", join(directory, "index.html.erb")]],
  ])("checks a file once when given as %s", async (_name, args) => {
    await createProject(["index.html.erb"])

    expect(await unformattedFiles(...args())).toEqual(["index.html.erb"])
  })

  it.each([
    [["index.text.erb"]],
    [["*.text.erb"]],
    [[".", "index.text.erb"]],
    [["index.text.erb", "."]],
  ])("matches include patterns against the project when run from a subdirectory with %j", async (args) => {
    await createProject(["app/views/index.text.erb"], dedent`
      files:
        include:
          - "app/views/*.text.erb"
    `)

    expect(await unformattedFilesFrom(join(directory, "app/views"), ...args)).toEqual(["app/views/index.text.erb"])
  })

  it("doesn't match include patterns against the working directory", async () => {
    await createProject(["app/views/index.text.erb"], dedent`
      files:
        include:
          - "index.text.erb"
    `)

    const result = await execBinary(["--check", "index.text.erb"], undefined, { cwd: join(directory, "app/views"), stdin: "ignore" })

    expect(result.stderr).toContain("Skipped 1 file that doesn't match the configured file patterns")
  })

  it("checks a file outside of the project", async () => {
    await createProject(["project/.keep", "outside/index.html.erb"])
    await writeFile(join(directory, "project/.herb.yml"), "formatter:\n  enabled: true\n")

    const configFile = join(directory, "project/.herb.yml")

    expect(await unformattedFilesFrom(join(directory, "project"), "--config-file", configFile, "../outside/index.html.erb")).toEqual(["outside/index.html.erb"])
  })

  it.each(["app", "app/", "./app"])("checks files directly in a subdirectory and below it with %s", async (argument) => {
    await createProject(["index.html.erb", "app/index.html.erb", "app/views/show.html.erb", "app/node_modules/package/show.html.erb"])

    expect(await unformattedFiles(argument)).toEqual(["app/index.html.erb", "app/views/show.html.erb"])
  })
})
