import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { writeFile, mkdir, mkdtemp, rm, readFile } from "fs/promises"
import { tmpdir } from "os"
import { join } from "path"

import { execBinary, expectExitCode } from "./cli-helpers"

const UNFORMATTED = "<div><p>   Not formatted   </p></div>\n"

describe("CLI exclude patterns", () => {
  let project: string
  let mail: string
  let excluded: string
  let other: string

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), "herb-format-exclude-"))
    mail = join(project, "mail")
    excluded = join(mail, "notice.html.erb")
    other = join(mail, "other.html.erb")

    await mkdir(mail)
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  exclude:\n    - "mail/notice.html.erb"\n')
    await writeFile(excluded, UNFORMATTED)
    await writeFile(other, UNFORMATTED)
  })

  afterEach(async () => {
    await rm(project, { recursive: true, force: true })
  })

  it.each([
    ["a relative path", () => "notice.html.erb"],
    ["an absolute path", () => excluded],
  ])("skips an excluded file given as %s from a subdirectory", async (_description, file) => {
    const result = await execBinary([file()], undefined, { cwd: mail })

    expectExitCode(result, 0)
    expect(result.stderr).toContain("is excluded by configuration patterns")
    expect(await readFile(excluded, "utf-8")).toBe(UNFORMATTED)
  })

  it.each([
    ["a glob from a subdirectory", ["*.erb"], "mail"],
    ["the current directory from a subdirectory", ["."], "mail"],
    ["no arguments from a subdirectory", [], "mail"],
    ["a directory from the project root", ["mail"], "."],
  ])("skips only the excluded file for %s", async (_description, args, cwd) => {
    const result = await execBinary(args, undefined, { cwd: join(project, cwd), stdin: "ignore" })

    expectExitCode(result, 0)
    expect(await readFile(excluded, "utf-8")).toBe(UNFORMATTED)
    expect(await readFile(other, "utf-8")).not.toBe(UNFORMATTED)
  })

  it.each([
    ["an excluded file after another file", ["other.html.erb", "notice.html.erb"]],
    ["an excluded file before another file", ["notice.html.erb", "other.html.erb"]],
    ["a glob with only excluded files", ["other.html.erb", "notice*.erb"]],
  ])("still checks the other files when given %s", async (_description, args) => {
    const result = await execBinary(["--check", ...args], undefined, { cwd: mail })

    expectExitCode(result, 1)
    expect(result.stdout).toContain("other.html.erb")
    expect(result.stdout).not.toContain("notice.html.erb")
  })

  it.each([
    ["a file", ["notice.html.erb"]],
    ["a glob", ["notice*.erb"]],
    ["a directory", ["."]],
    ["no arguments", []],
  ])("formats a file in a subdirectory when only the one in the project root is excluded, given %s", async (_description, args) => {
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  exclude:\n    - "notice.html.erb"\n')

    const result = await execBinary(args, undefined, { cwd: mail, stdin: "ignore" })

    expectExitCode(result, 0)
    expect(await readFile(excluded, "utf-8")).not.toBe(UNFORMATTED)
  })

  it.each([
    ["a glob", ["**/*.erb"]],
    ["a directory", ["."]],
    ["no arguments", []],
  ])("leaves out the node_modules of a subdirectory, given %s", async (_description, args) => {
    const dependency = join(mail, "node_modules", "package", "file.html.erb")

    await mkdir(join(mail, "node_modules", "package"), { recursive: true })
    await writeFile(dependency, UNFORMATTED)

    const result = await execBinary(args, undefined, { cwd: mail, stdin: "ignore" })

    expectExitCode(result, 0)
    expect(await readFile(dependency, "utf-8")).toBe(UNFORMATTED)
    expect(await readFile(other, "utf-8")).not.toBe(UNFORMATTED)
  })

  it.each([
    ["a glob", ["*.erb"]],
    ["a directory", ["."]],
    ["no arguments", []],
  ])("still skips the excluded file when a disabled formatter is forced, given %s", async (_description, args) => {
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: false\n  exclude:\n    - "**/notice.html.erb"\n')

    const result = await execBinary(["--force", ...args], undefined, { cwd: mail, stdin: "ignore" })

    expectExitCode(result, 0)
    expect(await readFile(excluded, "utf-8")).toBe(UNFORMATTED)
    expect(await readFile(other, "utf-8")).not.toBe(UNFORMATTED)
  })

  it.each([
    ["mail", ["mail/notice.html.erb"], ".", 0],
    ["mail/", ["mail/notice.html.erb"], ".", 0],
    ["mail", ["notice.html.erb"], "mail", 0],
    ["mail/", ["."], "mail", 1],
    ["**/mail*", ["mail/notice.html.erb"], ".", 0],
    ["**/mail*", ["."], "mail", 1],
  ])("skips the files of a directory excluded as %s, given %j from %s", async (pattern, args, cwd, exitCode) => {
    await writeFile(join(project, ".herb.yml"), `formatter:\n  enabled: true\n  exclude:\n    - "${pattern}"\n`)

    const result = await execBinary(args, undefined, { cwd: join(project, cwd) })

    expectExitCode(result, exitCode)
    expect(await readFile(excluded, "utf-8")).toBe(UNFORMATTED)
  })

  it.each([
    ["a directory", ["."]],
    ["a glob", ["**/*.erb"]],
  ])("skips a directory that matches a wildcard when searching from its parent, given %s", async (_description, args) => {
    const parent = join(project, "views")
    const nested = join(parent, "mail", "notice.html.erb")

    await mkdir(join(parent, "mail"), { recursive: true })
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  exclude:\n    - "**/mail*"\n')
    await writeFile(nested, UNFORMATTED)

    const result = await execBinary(args, undefined, { cwd: parent })

    expectExitCode(result, 1)
    expect(await readFile(nested, "utf-8")).toBe(UNFORMATTED)
  })

  it.each([
    ["a file", ["vendor/keep/file.html.erb", "vendor/skip/file.html.erb"]],
    ["a glob", ["vendor/**/*.erb"]],
    ["a directory", ["vendor"]],
    ["no arguments", []],
  ])("formats only the included part of an excluded directory, given %s", async (_description, args) => {
    const kept = join(project, "vendor", "keep", "file.html.erb")
    const skipped = join(project, "vendor", "skip", "file.html.erb")

    await mkdir(join(project, "vendor", "keep"), { recursive: true })
    await mkdir(join(project, "vendor", "skip"), { recursive: true })
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "vendor/keep/**/*"\n')
    await writeFile(kept, UNFORMATTED)
    await writeFile(skipped, UNFORMATTED)

    const result = await execBinary(args, undefined, { cwd: project, stdin: "ignore" })

    expectExitCode(result, 0)
    expect(await readFile(kept, "utf-8")).not.toBe(UNFORMATTED)
    expect(await readFile(skipped, "utf-8")).toBe(UNFORMATTED)
  })

  it.each([
    ["the current directory from a subdirectory", ["."], "mail"],
    ["no arguments from a subdirectory", [], "mail"],
    ["a directory from the project root", ["mail"], "."],
  ])("finds a file that only a project include pattern matches for %s", async (_description, args, cwd) => {
    await mkdir(join(mail, "vendor", "keep"), { recursive: true })
    await mkdir(join(mail, "vendor", "skip"), { recursive: true })
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "mail/vendor/keep/**/*"\n    - "mail/texts/*.text.erb"\n')
    await mkdir(join(mail, "texts"))
    await writeFile(join(mail, "texts", "included.text.erb"), UNFORMATTED)
    await writeFile(join(mail, "vendor", "keep", "kept.text.erb"), UNFORMATTED)
    await writeFile(join(mail, "vendor", "skip", "skipped.html.erb"), UNFORMATTED)

    const result = await execBinary(["--check", ...args], undefined, { cwd: join(project, cwd), stdin: "ignore" })

    expectExitCode(result, 1)
    expect(result.stdout).toContain("included.text.erb")
    expect(result.stdout).toContain("kept.text.erb")
    expect(result.stdout).not.toContain("skipped.html.erb")
  })

  it.each([
    ["the current directory from a subdirectory", ["."], "mail"],
    ["no arguments from a subdirectory", [], "mail"],
    ["a directory from the project root", ["mail"], "."],
    ["no arguments from the project root", [], "."],
  ])("matches the include patterns against the project for %s", async (_description, args, cwd) => {
    await mkdir(join(mail, "texts"))
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "texts/*.text.erb"\n    - "!**/generated.html.erb"\n')
    await writeFile(join(mail, "texts", "nested.text.erb"), UNFORMATTED)
    await writeFile(join(mail, "generated.html.erb"), UNFORMATTED)

    const result = await execBinary(["--check", ...args], undefined, { cwd: join(project, cwd), stdin: "ignore" })

    expectExitCode(result, 1)
    expect(result.stdout).toContain("other.html.erb")
    expect(result.stdout).not.toContain("nested.text.erb")
    expect(result.stdout).not.toContain("generated.html.erb")
  })

  it("finds an included file in an excluded directory with an exclamation mark in its name", async () => {
    await mkdir(join(project, "mail!", "keep"), { recursive: true })
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "mail!/keep/**/*"\n  exclude:\n    - "mail!/**/*"\n')
    await writeFile(join(project, "mail!", "keep", "kept.html.erb"), UNFORMATTED)
    await writeFile(join(project, "mail!", "skipped.html.erb"), UNFORMATTED)

    const result = await execBinary(["--check", "mail!/**/*.erb"], undefined, { cwd: project })

    expectExitCode(result, 1)
    expect(result.stdout).toContain("kept.html.erb")
    expect(result.stdout).not.toContain("skipped.html.erb")
  })

  it("skips a file the default excludes leave out of a subdirectory when given from it", async () => {
    const dependency = join(mail, "node_modules", "dependency", "template.html.erb")

    await mkdir(join(mail, "node_modules", "dependency"), { recursive: true })
    await writeFile(dependency, UNFORMATTED)

    const result = await execBinary(["node_modules/dependency/template.html.erb"], undefined, { cwd: mail })

    expectExitCode(result, 0)
    expect(result.stderr).toContain("is excluded by configuration patterns")
    expect(await readFile(dependency, "utf-8")).toBe(UNFORMATTED)
  })

  it("formats an excluded file from a subdirectory with --force", async () => {
    const result = await execBinary(["--force", "notice.html.erb"], undefined, { cwd: mail })

    expectExitCode(result, 0)
    expect(await readFile(excluded, "utf-8")).not.toBe(UNFORMATTED)
  })
})
