import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { writeFile, mkdir, rm, readFile } from "fs/promises"
import { join, resolve } from "path"

import { execBinary, expectExitCode } from "./cli-helpers"

const DIRECTORY = "test-skipped"

describe("CLI reporting for files the formatter declines to format", () => {
  const unparseable = join(DIRECTORY, "broken.html.erb")
  const unformatted = join(DIRECTORY, "unformatted.html.erb")
  const clean = join(DIRECTORY, "clean.html.erb")
  const ignored = join(DIRECTORY, "ignored.html.erb")

  const UNPARSEABLE_SOURCE = '<div><span>x\n<% if %>\n</div>\n'
  const IGNORED_SOURCE = '<%# herb:formatter ignore %>\n<div>   messy   </div>\n'

  const cleanup = async () => {
    await rm(DIRECTORY, { recursive: true }).catch(() => {})
  }

  beforeEach(async () => {
    await cleanup()
    await mkdir(DIRECTORY, { recursive: true })
  })

  afterEach(cleanup)

  it.each(["format", "check", "force"])("preserves and reports non-HTML files selected by broad patterns (%s)", async (mode) => {
    const args = mode === "format" ? [] : [`--${mode}`]
    const configPath = join(DIRECTORY, ".herb.yml")
    const textPath = join(DIRECTORY, "message.text.erb")
    const rubyPath = join(DIRECTORY, "example.rb.erb")
    const text = 'Hello <%= "reader" %>,\n\nFirst paragraph.\n\nSecond paragraph.\n'
    const ruby = 'class <%= "Example" %>\n  def call\n    puts "hello"\n  end\nend\n'

    await writeFile(configPath, `formatter:\n  enabled: ${!args.includes("--force")}\nfiles:\n  include:\n    - "**/*.erb"\n`)
    await writeFile(textPath, text)
    await writeFile(rubyPath, ruby)

    const result = await execBinary(["--config-file", configPath, ...args, DIRECTORY])

    expectExitCode(result, 1)
    expect(await readFile(textPath, "utf-8")).toBe(text)
    expect(await readFile(rubyPath, "utf-8")).toBe(ruby)
    expect(result.stdout).toContain("2 skipped")
    expect(result.stdout).toContain("non-HTML templates")
    expect(result.stdout).toContain("message.text.erb")
    expect(result.stdout).toContain("example.rb.erb")
  })

  it("formats a non-HTML file when an include pattern names its format", async () => {
    const configPath = join(DIRECTORY, ".herb.yml")
    const markdownPath = join(DIRECTORY, "notes.md.erb")
    const textPath = join(DIRECTORY, "message.text.erb")
    const text = "First paragraph.\n\n\n\nSecond paragraph.\n"

    await writeFile(configPath, 'formatter:\n  enabled: true\n  include:\n    - "**/*.erb"\n    - "**/*.md.erb"\n')
    await writeFile(markdownPath, "<div><p>   Not formatted   </p></div>\n")
    await writeFile(textPath, text)

    const result = await execBinary(["--config-file", configPath, DIRECTORY])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("notes.md.erb")
    expect(result.stdout).toContain("1 formatted")
    expect(result.stdout).toContain("1 non-HTML templates")
    expect(await readFile(textPath, "utf-8")).toBe(text)
  })

  it.each([
    ["a file path", "message.text.erb"],
    ["a glob that names the format", "*.text.erb"],
  ])("formats a non-HTML file with --force and %s", async (_description, pattern) => {
    const textPath = join(DIRECTORY, "message.text.erb")

    await writeFile(textPath, "<div><p>   Not formatted   </p></div>\n")

    const result = await execBinary(["--force", join(DIRECTORY, pattern)])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 formatted")
    expect(await readFile(textPath, "utf-8")).toBe("<div>\n  <p>Not formatted</p>\n</div>\n")
  })

  it("formats plain .erb files with the include pattern from the README", async () => {
    const plainPath = join(DIRECTORY, "template.erb")
    const textPath = join(DIRECTORY, "message.text.erb")

    await writeFile(join(DIRECTORY, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "**/+([^.]).erb"\n')
    await writeFile(plainPath, "<div><p>   Not formatted   </p></div>\n")
    await writeFile(textPath, "First\n\n\n\nSecond\n")

    const result = await execBinary(["."], undefined, { cwd: DIRECTORY })

    expectExitCode(result, 0)
    expect(await readFile(plainPath, "utf-8")).toBe("<div>\n  <p>Not formatted</p>\n</div>\n")
    expect(await readFile(textPath, "utf-8")).toBe("First\n\n\n\nSecond\n")
  })

  it("formats HTML files in dot directories with --force and a broad glob", async () => {
    const htmlPath = join(DIRECTORY, ".hidden", "page.html.erb")

    await mkdir(join(DIRECTORY, ".hidden"))
    await writeFile(htmlPath, "<div><p>   Not formatted   </p></div>\n")

    const result = await execBinary(["--force", join(DIRECTORY, ".hidden", "*.erb")])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 formatted")
  })

  it("matches absolute --force globs when run from a subdirectory", async () => {
    const subdirectory = join(DIRECTORY, "mailers")
    const textPath = join(subdirectory, "message.text.erb")

    await mkdir(subdirectory)
    await writeFile(join(DIRECTORY, ".herb.yml"), "formatter:\n  enabled: true\n")
    await writeFile(textPath, "<div><p>   Not formatted   </p></div>\n")

    const result = await execBinary(["--force", join(resolve(subdirectory), "*.text.erb")], undefined, { cwd: subdirectory })

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 formatted")
  })

  it.each(["a*/mailers/*.text.erb", "app/mailers/*.text.erb", "./app/mailers/*.text.erb"])("matches --force %s when the project is below the working directory", async (pattern) => {
    const mailers = join(DIRECTORY, "app", "mailers")

    await mkdir(mailers, { recursive: true })
    await writeFile(join(DIRECTORY, "app", ".herb.yml"), "formatter:\n  enabled: true\n")
    await writeFile(join(mailers, "message.text.erb"), "<div><p>   Not formatted   </p></div>\n")

    const result = await execBinary(["--config-file", "app/.herb.yml", "--force", pattern], undefined, { cwd: DIRECTORY })

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 formatted")
  })

  it("formats files outside the project when an include pattern names their format", async () => {
    const project = join(DIRECTORY, "app")
    const shared = join(DIRECTORY, "shared")

    await mkdir(project)
    await mkdir(shared)
    await writeFile(join(project, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "../shared/*.text.erb"\n    - "../shared/*.erb"\n')
    await writeFile(join(shared, "message.text.erb"), "<div><p>   Not formatted   </p></div>\n")
    await writeFile(join(shared, "script.js.erb"), "let a = 1\n")

    const result = await execBinary(["--check"], undefined, { cwd: project })

    expectExitCode(result, 1)
    expect(result.stdout).toContain("1 unformatted")
    expect(result.stdout).toContain("1 skipped")
  })

  it("matches --force patterns when the working directory contains glob characters", async () => {
    const directory = join(DIRECTORY, "[app] (copy)")

    await mkdir(directory)
    await writeFile(join(directory, "message.text.erb"), "<div><p>   Not formatted   </p></div>\n")
    await writeFile(join(directory, "[id].text.erb"), "<div><p>   Not formatted   </p></div>\n")

    const result = await execBinary(["--force", "*.text.erb"], undefined, { cwd: directory })

    expectExitCode(result, 0)
    expect(result.stdout).toContain("2 formatted")
  })

  it("only suggests a plain --force when it would format the file", async () => {
    const textPath = join(DIRECTORY, "message.text.erb")

    await writeFile(textPath, "First\n")

    const named = await execBinary([textPath])
    const broad = await execBinary([join(DIRECTORY, "*.erb")])

    expect(named.stderr).toContain("Use --force to format it anyway.")
    expect(broad.stderr).not.toContain("Use --force to format it anyway.")
    expect(broad.stderr).toContain("Use --force with the file path or a pattern that names the format")
  })

  describe("when every file is skipped", () => {
    const PLAIN_SOURCE = "<div><p>   Not formatted   </p></div>\n"
    const PATTERN = "views/**/+([^.]).erb"
    const SKIPPED_MESSAGE = "because every matching file was skipped."

    const writeProject = async (include: string[] = []) => {
      const patterns = include.length > 0 ? `  include:\n${include.map(pattern => `    - '${pattern}'\n`).join("")}` : ""

      await mkdir(join(DIRECTORY, "views", "users"), { recursive: true })
      await writeFile(join(DIRECTORY, ".herb.yml"), `formatter:\n  enabled: true\n${patterns}`)
      await writeFile(join(DIRECTORY, "views", "a.erb"), PLAIN_SOURCE)
      await writeFile(join(DIRECTORY, "views", "users", "b.erb"), PLAIN_SOURCE)
    }

    const run = (...args: string[]) => execBinary(args, undefined, { cwd: DIRECTORY, stdin: "ignore" })

    it.each([
      ["a glob without include patterns", [], ["views/**/*.erb"]],
      ["a glob with a broad include pattern", ["views/**/*.erb"], ["views/**/*.erb"]],
      ["a directory with a broad include pattern", ["views/**/*.erb"], ["views"]],
      ["a broad include pattern alone", ["views/**/*.erb"], []],
      ["--force and a broad glob", [], ["--force", "views/**/*.erb"]],
      ["a glob next to an explicit path", [], ["views/a.erb", "views/users/*.erb"]],
      ["globs skipped for different reasons", ["views/users/*.erb"], ["views/**/*.erb"]],
    ])("fails for %s", async (_description, include, args) => {
      await writeProject(include)

      for (const flags of [[], ["--check"], ["--quiet"]]) {
        const result = await run(...flags, ...args)

        expectExitCode(result, 1)
        expect(result.stderr).toContain(SKIPPED_MESSAGE)
        expect(result.stdout).not.toContain("No files found")
        expect(result.stdout + result.stderr).toContain("+([^.]).erb' to formatter.include in .herb.yml.")
        expect(result.stdout + result.stderr).not.toContain("*.text.erb")
      }

      expect(await readFile(join(DIRECTORY, "views", "a.erb"), "utf-8")).toBe(PLAIN_SOURCE)
    })

    it.each([[[]], [["views/**/*.erb"]]])("suggests a pattern that formats the files (include: %j)", async (include) => {
      await writeProject(include)

      const skipped = await run("views/**/*.erb")

      expect(skipped.stdout + skipped.stderr).toContain(`add '${PATTERN}' to formatter.include`)

      await writeProject([...include, PATTERN])

      const result = await run("views/**/*.erb")

      expectExitCode(result, 0)
      expect(result.stdout).toContain("2 formatted")
    })

    it("suggests both patterns when the skipped files are mixed", async () => {
      await writeProject()
      await writeFile(join(DIRECTORY, "views", "message.text.erb"), "First\n")

      const result = await run("views/**/*.erb")

      expectExitCode(result, 1)
      expect(result.stderr).toContain(PATTERN)
      expect(result.stderr).toContain("*.text.erb")
    })

    it.each([[[]], [["**/*"]]])("passes when only explicit paths are given, like from a git hook (include: %j)", async (include) => {
      await writeProject(include)
      await writeFile(join(DIRECTORY, "script.js"), "let a = 1\n")

      for (const flags of [[], ["--check"], ["--quiet"]]) {
        const result = await run(...flags, "script.js", "views/a.erb")

        expectExitCode(result, 0)
        expect(result.stderr).toContain(SKIPPED_MESSAGE)
      }
    })

    it("passes when only some files are skipped", async () => {
      await writeProject()
      await writeFile(join(DIRECTORY, "views", "page.html.erb"), "<div></div>\n")

      const result = await run("--check", "views/**/*.erb")

      expectExitCode(result, 0)
      expect(result.stderr).toContain("Skipped 2 files")
      expect(result.stderr).not.toContain(SKIPPED_MESSAGE)
    })

    it("accepts a glob that is longer than a file name can be", async () => {
      const alternatives = Array.from({ length: 40 }, (_, index) => `other${index}.erb`)
      const pattern = `${DIRECTORY}/{clean.html.erb,${alternatives.join(",")}}`

      await writeFile(clean, "<div>ok</div>\n")

      const result = await execBinary(["--quiet", pattern])

      expectExitCode(result, 0)
      expect(result.stdout).toBe("")
      expect(result.stderr).toBe("")
    })

    it.each([
      ["a glob without matches", ["views/**/*.html.erb"]],
      ["a directory with only plain templates", ["views"]],
      ["--force and a glob without matches", ["--force", "views/**/*.html.erb"]],
      ["several globs without matches", ["views/*.html.erb", "veiws/**/*.erb"]],
    ])("fails for %s", async (_description, args) => {
      await writeProject()

      for (const flags of [[], ["--check"], ["--quiet"]]) {
        const result = await run(...flags, ...args)

        expectExitCode(result, 1)
        expect(result.stderr).toContain(`✗ No files found matching patterns: ${args.filter(arg => arg !== "--force").join(", ")}`)
        expect(result.stderr).not.toContain(SKIPPED_MESSAGE)
      }
    })

    it("fails when a glob matches nothing and the explicit paths are skipped", async () => {
      await writeProject()

      const result = await run("views/a.erb", "veiws/**/*.erb")

      expectExitCode(result, 1)
      expect(result.stdout).toContain("No files found matching pattern: veiws/**/*.erb")
      expect(result.stderr).toContain(SKIPPED_MESSAGE)
    })

    it("passes when only one of several globs matches nothing", async () => {
      await writeProject()
      await writeFile(join(DIRECTORY, "views", "page.html.erb"), "<div></div>\n")

      const result = await run("--check", "views/**/*.html.erb", "veiws/**/*.html.erb")

      expectExitCode(result, 0)
      expect(result.stdout).toContain("No files found matching pattern: veiws/**/*.html.erb")
    })

    it("passes when the configured patterns match nothing", async () => {
      await writeProject()

      const result = await run("--check")

      expectExitCode(result, 0)
      expect(result.stdout).toContain("No files found matching configured patterns")
    })

    it("passes when the only explicit path is excluded", async () => {
      await writeFile(join(DIRECTORY, ".herb.yml"), 'formatter:\n  enabled: true\n  exclude:\n    - "excluded.html.erb"\n')
      await writeFile(join(DIRECTORY, "excluded.html.erb"), "<div></div>\n")

      const result = await run("--check", "excluded.html.erb")

      expectExitCode(result, 0)
      expect(result.stderr).toContain("is excluded by configuration patterns")
    })
  })

  describe("--quiet", () => {
    it("prints nothing when files were formatted, unchanged or partially skipped", async () => {
      await writeFile(join(DIRECTORY, ".herb.yml"), 'formatter:\n  enabled: true\n  include:\n    - "included/*.erb"\n')
      await mkdir(join(DIRECTORY, "included"))
      await writeFile(join(DIRECTORY, "included", "template.erb"), "<div></div>\n")
      await writeFile(join(DIRECTORY, "template.erb"), "<div></div>\n")
      await writeFile(clean, "<div></div>\n")
      await writeFile(unformatted, "<div><p>   Not formatted   </p></div>\n")

      const result = await execBinary(["--quiet", "**/*.erb"], undefined, { cwd: DIRECTORY })

      expectExitCode(result, 0)
      expect(result.stdout).toBe("")
      expect(result.stderr).toBe("")
      expect(await readFile(unformatted, "utf-8")).toBe("<div>\n  <p>Not formatted</p>\n</div>\n")
    })

    it("still reports files that could not be parsed", async () => {
      await writeFile(unparseable, UNPARSEABLE_SOURCE)

      const result = await execBinary(["--quiet", DIRECTORY])

      expectExitCode(result, 0)
      expect(result.stdout).toContain("broken.html.erb")
      expect(result.stdout).not.toContain("Summary:")
    })

    it("still lists unformatted files with --check", async () => {
      await writeFile(unformatted, "<div><p>   Not formatted   </p></div>\n")

      const result = await execBinary(["--quiet", "--check", DIRECTORY])

      expectExitCode(result, 1)
      expect(result.stdout).toContain("unformatted.html.erb")
      expect(result.stdout).not.toContain("Summary:")
    })
  })

  it("reports a file that could not be parsed instead of counting it as clean", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)

    const result = await execBinary([DIRECTORY])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("could not be parsed")
    expect(result.stdout).toContain("broken.html.erb")
    expect(result.stdout).toContain("1 skipped")
    expect(result.stdout).toContain("1 with parse errors")
  })

  it("includes the parser error count so the file can be triaged", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)

    const result = await execBinary([DIRECTORY])

    expect(result.stdout).toMatch(/\(\d+ parser errors?\)/)
  })

  it("points at herb-lint for the actual parser errors", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)

    const result = await execBinary([DIRECTORY])

    expect(result.stdout).toContain("herb-lint")
  })

  it("leaves an unparseable file byte-identical on disk", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)

    await execBinary([DIRECTORY])

    expect(await readFile(unparseable, "utf-8")).toBe(UNPARSEABLE_SOURCE)
  })

  it("does not claim all files are properly formatted when one was skipped", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)
    await writeFile(clean, '<div>\n  <span>clean</span>\n</div>\n')

    const result = await execBinary(["--check", DIRECTORY])

    expectExitCode(result, 0)
    expect(result.stdout).not.toContain("All files are properly formatted")
    expect(result.stdout).toContain("1 skipped")
  })

  it.each([
    ["format", []],
    ["check", ["--check"]],
  ])("does not claim all files are formatted when non-HTML files were skipped (%s)", async (_mode, args) => {
    const configPath = join(DIRECTORY, ".herb.yml")

    await writeFile(configPath, 'formatter:\n  enabled: true\n  include:\n    - "**/*.erb"\n')
    await writeFile(join(DIRECTORY, "first.text.erb"), "First\n")
    await writeFile(join(DIRECTORY, "second.text.erb"), "Second\n")

    const result = await execBinary(["--config-file", configPath, ...args, DIRECTORY])

    expectExitCode(result, 1)
    expect(result.stdout).toContain("2 skipped")
    expect(result.stdout).not.toContain("All files are")
  })

  it("does not fail --check just because a file could not be parsed", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)

    const result = await execBinary(["--check", DIRECTORY])

    expectExitCode(result, 0)
  })

  it("still fails --check when a parseable file is unformatted", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)
    await writeFile(unformatted, '<div>\n<span>unformatted</span>\n</div>\n')

    const result = await execBinary(["--check", DIRECTORY])

    expectExitCode(result, 1)
    expect(result.stdout).toContain("1 unformatted")
    expect(result.stdout).toContain("1 skipped")
  })

  it("reports a herb:formatter ignore file as skipped rather than clean", async () => {
    await writeFile(ignored, IGNORED_SOURCE)

    const result = await execBinary([DIRECTORY])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 skipped")
    expect(result.stdout).toContain("herb:formatter ignore")
  })

  it("separates skip reasons in the summary", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)
    await writeFile(ignored, IGNORED_SOURCE)

    const result = await execBinary([DIRECTORY])

    expect(result.stdout).toContain("2 skipped")
    expect(result.stdout).toContain("1 with parse errors")
    expect(result.stdout).toContain("1 with herb:formatter ignore")
  })

  it("counts formatted, unchanged and skipped files separately", async () => {
    await writeFile(unparseable, UNPARSEABLE_SOURCE)
    await writeFile(unformatted, '<div>\n<span>unformatted</span>\n</div>\n')
    await writeFile(clean, '<div>\n  <span>clean</span>\n</div>\n')

    const result = await execBinary([DIRECTORY])

    expectExitCode(result, 0)
    expect(result.stdout).toContain("1 formatted")
    expect(result.stdout).toContain("1 unchanged")
    expect(result.stdout).toContain("1 skipped")
    expect(result.stdout).toContain("3 total")
  })
})
