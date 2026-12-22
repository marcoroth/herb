import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { writeFile, mkdir, mkdtemp, rm, readFile } from "fs/promises"
import { tmpdir } from "os"
import { join } from "path"

import { execBinary, expectExitCode } from "./cli-helpers"

const UNFORMATTED = "<div><p>   Not formatted   </p></div>\n"

describe("CLI exclude patterns", () => {
  // Outside of the package, because other tests format every file they find in there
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

  it("formats an excluded file from a subdirectory with --force", async () => {
    const result = await execBinary(["--force", "notice.html.erb"], undefined, { cwd: mail })

    expectExitCode(result, 0)
    expect(await readFile(excluded, "utf-8")).not.toBe(UNFORMATTED)
  })
})
