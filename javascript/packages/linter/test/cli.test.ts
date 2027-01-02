import { describe, test, expect, beforeAll, afterAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import dedent from "dedent"

describe("CLI Output Formatting", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function runLinter(fixture: string, ...args: (string | Record<string, string | undefined>)[]): { output: string, exitCode: number } {
    try {
      const { execSync } = require("child_process")
      let env: Record<string, string | undefined> = {}

      if (typeof args[args.length - 1] === "object") {
        env = args.pop() as Record<string, string | undefined>
      }

      const allArgs = [...(args as string[]), "--no-timing"].join(' ')

      const output = execSync(`bin/herb-lint test/fixtures/${fixture} ${allArgs} 2>&1`, {
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined, ...env }
      })

      return { output: output.trim(), exitCode: 0 }
    } catch (error: any) {
      const stderr = error.stderr ? error.stderr.toString().trim() : ""
      const stdout = error.stdout ? error.stdout.toString().trim() : ""
      const combined = (stdout + "\n" + stderr).trim()

      return { output: combined || stderr || stdout, exitCode: error.status }
    }
  }

  function runSeparately(...args: (string | Record<string, string>)[]): { stdout: string, stderr: string, status: number | null } {
    const { spawnSync } = require("child_process")
    const env = typeof args[args.length - 1] === "object" ? args.pop() as Record<string, string> : {}

    const { stdout, stderr, status } = spawnSync("bin/herb-lint", [...args as string[], "--no-timing"], {
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined, ...env }
    })

    return { stdout, stderr, status }
  }

  const outputDirectories: string[] = []

  afterAll(() => {
    const { rmSync } = require("fs")

    for (const directory of outputDirectories) rmSync(directory, { recursive: true, force: true })
  })

  function outputDirectory(): string {
    const { mkdtempSync } = require("fs")
    const { join } = require("path")
    const { tmpdir } = require("os")

    const directory = mkdtempSync(join(tmpdir(), "herb-lint-"))
    outputDirectories.push(directory)

    return directory
  }

  function firstOffense(output: string): string {
    return output.split("\u23AF".repeat(10))[0].trim()
  }

  test("lints Action View helpers using the project config", () => {
    const { spawnSync } = require("child_process")
    const { writeFileSync } = require("fs")
    const { join, resolve } = require("path")
    const cwd = outputDirectory()
    const rule = "a11y-avoid-generic-link-text"

    writeFileSync(join(cwd, ".herb.yml"), dedent`
      framework: actionview
      linter:
        rules:
          all:
            enabled: false
          ${rule}:
            enabled: true
    ` + "\n")
    writeFileSync(join(cwd, "guide.html.erb"), '<%= link_to "Learn more", "/guide" %>\n')

    const { status, stdout, stderr, error } = spawnSync(process.execPath, [
      resolve("bin/herb-lint"), "--json", "--no-timing", "--fail-level", "warning",
    ], {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    })

    expect(error).toBeUndefined()
    expect(status, stderr).toBe(1)
    expect(JSON.parse(stdout).offenses).toMatchObject([{ code: rule, severity: "warning" }])
  })

  test("writes complete large JSON reports to piped stdout", () => {
    const { openSync, closeSync, readFileSync, writeFileSync } = require("fs")
    const { join } = require("path")
    const { spawnSync } = require("child_process")
    const directory = outputDirectory()
    const filename = join(directory, "large.html.erb")
    const reportPath = join(directory, "report.json")

    writeFileSync(filename, '<div id="first" id="second"></div>\n'.repeat(300))

    const args = [filename, "--force", "--all-rules", "--format", "json", "--no-timing"]
    const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    const descriptor = openSync(reportPath, "w")
    let redirected

    try {
      redirected = spawnSync("bin/herb-lint", args, { env, stdio: ["ignore", descriptor, "pipe"] })
    } finally {
      closeSync(descriptor)
    }

    const expected = readFileSync(reportPath, "utf-8")
    const piped = runSeparately(filename, "--force", "--all-rules", "--format", "json")

    expect(redirected.status).toBe(1)
    expect(piped.status).toBe(1)
    expect(Buffer.byteLength(expected)).toBeGreaterThan(64 * 1024)
    expect(piped.stdout.length).toBe(expected.length)
    expect(JSON.parse(piped.stdout)).toEqual(JSON.parse(expected))
  }, 30_000)

  test("formats detailed error output correctly", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("previews the correction under each correctable offense", () => {
    const { output } = runLinter("test-file-simple.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
  })

  test("previews the correction the same way when --show-fix-diff is passed explicitly", () => {
    const { output } = runLinter("test-file-simple.html.erb", "--no-wrap-lines", "--show-fix-diff")

    expect(output).toMatchSnapshot()
  })

  test("points at the flag instead of previewing once there are too many corrections", () => {
    const { output } = runLinter("many-correctable.html.erb", "--no-wrap-lines")

    expect(output).not.toContain("would correct this to")
    expect(firstOffense(output)).toMatchSnapshot()
  })

  test("previews every correction when --show-fix-diff is passed, however many there are", () => {
    const { output } = runLinter("many-correctable.html.erb", "--no-wrap-lines", "--show-fix-diff")

    expect(output).not.toContain("Tip: run with")
    expect(firstOffense(output)).toMatchSnapshot()
  })

  test("formats simple output correctly", () => {
    const { output, exitCode } = runLinter("test-file-simple.html.erb", "--simple", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("formats simple output for bad-file correctly", () => {
    const { output, exitCode } = runLinter("bad-file.html.erb", "--simple", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("handles boolean attributes", () => {
    const { output, exitCode } = runLinter("boolean-attribute.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(0)
  })

  test("allows tag.attributes in attribute position", () => {
    const { output, exitCode } = runLinter("tag-attributes.html.erb", "--no-wrap-lines", "--config-file test/fixtures/actionview.herb.yml")

    expect(output).toMatchSnapshot()
    expect(output).not.toContain("erb-no-output-in-attribute-position")
    expect(exitCode).toBe(0)
  })

  test("formats success output correctly", () => {
    const { output, exitCode } = runLinter("clean-file.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(0)
  })

  test("handles multiple errors correctly", () => {
    const { output, exitCode } = runLinter("bad-file.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("displays most violated rules with multiple offenses", () => {
    const { output, exitCode } = runLinter("multiple-rule-offenses.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("displays rule offenses when showing all rules", () => {
    const { output, exitCode } = runLinter("few-rule-offenses.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("diplays only parsers errors if one is present", () => {
    const { output, exitCode } = runLinter("parser-errors.html.erb", "--no-wrap-lines")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("enables line wrapping by default", () => {
    const { output } = runLinter("long-line.html.erb")

    expect(output).toContain("        │")

    const lines = output.split('\n')
    const wrappedLines = lines.filter(line => line.match(/^\s+│\s/))
    expect(wrappedLines.length).toBeGreaterThan(0)
  })

  test("correctly passes filename context for file-specific rules", () => {
    const { output, exitCode } = runLinter("no-trailing-newline.html.erb", "--simple", "--no-wrap-lines")

    expect(output).toContain("erb-require-trailing-newline")
    expect(output).toContain("File must end with trailing newline")
    expect(exitCode).toBe(1)
  })

  test("formats JSON output correctly for file with errors", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--json")

    const json = JSON.parse(output)
    expect(json).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("formats JSON output correctly for clean file", () => {
    const { output, exitCode } = runLinter("clean-file.html.erb", "--json")

    const json = JSON.parse(output)
    expect(json).toMatchSnapshot()
    expect(exitCode).toBe(0)
  })

  test("formats JSON output correctly for bad file", () => {
    const { output, exitCode } = runLinter("bad-file.html.erb", "--json")

    const json = JSON.parse(output)
    expect(json).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("formats GitHub Actions output correctly for file with errors", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("formats GitHub Actions output correctly for clean file", () => {
    const { output, exitCode } = runLinter("clean-file.html.erb", "--github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(0)
  })

  test("formats GitHub Actions output correctly for bad file", () => {
    const { output, exitCode } = runLinter("bad-file.html.erb", "--github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("formats GitHub Actions output with --format=github option", () => {
    const { output, exitCode } = runLinter("test-file-simple.html.erb", "--format=github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("uses GitHub Actions format by default when GITHUB_ACTIONS is true", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", { GITHUB_ACTIONS: "true" })

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("GitHub Actions format escapes special characters in messages", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("GitHub Actions format includes rule codes", () => {
    const { output, exitCode } = runLinter("no-trailing-newline.html.erb", "--github")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("GitHub Actions format includes rule codes", () => {
    const { output, exitCode } = runLinter("erb-no-extra-whitespace-inside-tags.html.erb")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("Ignores disabled rules", () => {
    const { output, exitCode } = runLinter("ignored.html.erb")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("herb:disable rules", () => {
    const result1 = runLinter("disabled-1.html.erb")
    expect(result1.output).toMatchSnapshot()
    expect(result1.exitCode).toBe(1)

    const result2 = runLinter("disabled-2.html.erb")
    expect(result2.output).toMatchSnapshot()
    expect(result2.exitCode).toBe(1)
  })

  test("--ignore-disable-comments", () => {
    const { output, exitCode } = runLinter("ignored.html.erb", "--ignore-disable-comments")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("rejects --github with --json format", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--json", "--github")

    expect(output).toBe("Error: --github cannot be used with --format json on stdout. Use --output-file to write the report to a file.")
    expect(exitCode).toBe(1)
  })

  test("rejects --github with --format=json", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--format=json", "--github")

    expect(output).toBe("Error: --github cannot be used with --format json on stdout. Use --output-file to write the report to a file.")
    expect(exitCode).toBe(1)
  })

  describe("JUnit output", () => {
    test("formats JUnit output with a testcase per offense, failing only at the fail level", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--format", "junit")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(1)
    })

    test("formats JUnit output with a passing testcase for a clean file", () => {
      const { output, exitCode } = runLinter("clean-file.html.erb", "--format", "junit")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(0)
    })

    test("rejects --github with --format junit on stdout", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--format", "junit", "--github")

      expect(output).toBe("Error: --github cannot be used with --format junit on stdout. Use --output-file to write the report to a file.")
      expect(exitCode).toBe(1)
    })

    test.each([["--format", "junit"], ["--json"]])("keeps GitHub Actions annotations detected from the environment out of %s on stdout", (...args) => {
      const { stdout, status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", ...args, { GITHUB_ACTIONS: "true" })

      expect(stdout).toBe(runSeparately("test/fixtures/test-file-with-errors.html.erb", ...args).stdout)
      expect(status).toBe(1)
    })

    test("fails offenses that fail the run even when --log-level hides them", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--format", "junit", "--only", "html-img-require-alt", "--fail-level", "warning", "--log-level", "error")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(1)
    })

    test("reports a pattern without matching files as an error", () => {
      const { output, exitCode } = runLinter("does-not-exist-*.html.erb", "--format", "junit")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(1)
    })

    test("reports a missing config file as an error", () => {
      const { output, exitCode } = runLinter("clean-file.html.erb", "--format", "junit", "--config-file", "does-not-exist/.herb.yml")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(1)
    })

    test("reports a disabled linter as a skipped testcase", () => {
      const { writeFileSync } = require("fs")
      const { join } = require("path")

      const configFile = join(outputDirectory(), ".herb.yml")
      writeFileSync(configFile, "linter:\n  enabled: false\n")

      const { output, exitCode } = runLinter("clean-file.html.erb", "--format", "junit", "--config-file", configFile)

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(0)
    })

    test("writes a JUnit report to a file next to the human output", () => {
      const { readFileSync } = require("fs")
      const { join } = require("path")

      const junitPath = join(outputDirectory(), "herb-lint.xml")
      const combined = runLinter("test-file-with-errors.html.erb", "--format", "simple", "--format", "junit", "-o", junitPath)

      expect(combined.output).toBe(runLinter("test-file-with-errors.html.erb", "--simple").output)
      expect(readFileSync(junitPath, "utf-8")).toBe(`${runLinter("test-file-with-errors.html.erb", "--format", "junit").output}\n`)
      expect(combined.exitCode).toBe(1)
    })

    test("fails the JUnit report on offenses the JSON report leaves out below --log-level", () => {
      const { readFileSync } = require("fs")
      const { join } = require("path")

      const directory = outputDirectory()
      const junitPath = join(directory, "herb-lint.xml")
      const jsonPath = join(directory, "herb-lint.json")

      const args = ["test/fixtures/test-file-with-errors.html.erb", "--only", "html-img-require-alt", "--fail-level", "warning", "--log-level", "error"]
      const { status } = runSeparately(...args, "--format", "junit", "-o", junitPath, "--format", "json", "-o", jsonPath)

      expect(readFileSync(junitPath, "utf-8")).toBe(runSeparately(...args, "--format", "junit").stdout)
      expect(JSON.parse(readFileSync(jsonPath, "utf-8"))).toEqual(JSON.parse(runSeparately(...args, "--json").stdout))
      expect(status).toBe(1)
    })
  })

  describe("Multiple outputs", () => {
    const { readFileSync, writeFileSync } = require("fs")
    const { join } = require("path")

    function report(path: string): unknown {
      return JSON.parse(readFileSync(path, "utf-8"))
    }

    function jsonOnStdout(...args: string[]): unknown {
      return JSON.parse(runSeparately(...args, "--json").stdout)
    }

    function unwritablePath(): string {
      const blocker = join(outputDirectory(), "not-a-directory")
      writeFileSync(blocker, "")

      return join(blocker, "herb-lint.json")
    }

    test("writes structured formats to files while printing the human format to stdout", () => {
      const jsonPath = join(outputDirectory(), "reports", "herb-lint.json")

      const simple = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--simple")
      const combined = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--format", "simple", "--format", "json", "--output-file", jsonPath)

      expect(combined.stdout).toBe(simple.stdout)
      expect(combined.status).toBe(1)

      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb"))
    })

    test.each([
      [["--format=json", "--output-file=PATH"]],
      [["--json", "-oPATH"]],
    ])("accepts the inline option syntax %j", (args) => {
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { stdout, status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", ...args.map(arg => arg.replace("PATH", jsonPath)))

      expect(stdout).toBe("")
      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb"))
      expect(status).toBe(1)
    })

    test("prints nothing to stdout when every format is written to a file", () => {
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { stdout, status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--format", "json", "-o", jsonPath)

      expect(stdout).toBe("")
      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb"))
      expect(status).toBe(1)
    })

    test("prints only GitHub Actions annotations when every format is written to a file", () => {
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { stdout, status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--format", "json", "-o", jsonPath, { GITHUB_ACTIONS: "true" })

      expect(stdout).toMatchSnapshot()
      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb"))
      expect(status).toBe(1)
    })

    test("writes the error to structured output files when the run fails early", () => {
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--only", "html-img-require-altt", "--format", "simple", "--format", "json", "-o", jsonPath)

      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb", "--only", "html-img-require-altt"))
      expect(status).toBe(1)
    })

    test.each([
      [["-o", "herb-lint.json"], "Error: --output-file must come after the --format it applies to (e.g., --format json --output-file herb-lint.json)."],
      [["--format", "detailed", "-o", "herb-lint.txt"], "Error: --output-file only supports the json and junit formats, but it follows --format detailed."],
      [["--format", "jsonn", "-o", "herb-lint.json"], "Error: --output-file only supports the json and junit formats, but it follows --format jsonn."],
      [["--format", "json", "-o", "a.json", "-o", "b.json"], "Error: --format json can only be written to one --output-file. Pass --format json again for another file."],
      [["--format", "json", "-o", "herb-lint.json", "--json", "-o", "./herb-lint.json"], "Error: --output-file ./herb-lint.json is used for more than one format."],
      [["--format", "json", "-o", '""'], `Error: --output-file needs a file path, but got "". Leave out --output-file to write to stdout.`],
      [["--format", "json", "-o", "-"], `Error: --output-file needs a file path, but got "-". Leave out --output-file to write to stdout.`],
      [["--format=json", "--output-file="], `Error: --output-file needs a file path, but got "". Leave out --output-file to write to stdout.`],
    ])("rejects %j", (args, message) => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", ...args)

      expect(output).toBe(message)
      expect(exitCode).toBe(1)
    })

    test.each([
      [["--format", "detailed", "--json"], "json"],
      [["--json", "--simple"], "json"],
      [["--format", "json", "--simple"], "simple"],
      [["--format", "json", "--format", "simple"], "simple"],
    ])("keeps the existing precedence when %j are all left on stdout", (args, format) => {
      const { output } = runLinter("test-file-with-errors.html.erb", ...args)

      expect(output).toBe(runLinter("test-file-with-errors.html.erb", `--${format}`).output)
    })

    test("reports an output file that can't be written without losing the other outputs", () => {
      const brokenPath = unwritablePath()
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { stdout, stderr, status } = runSeparately("test/fixtures/test-file-with-errors.html.erb", "--format", "simple", "--format", "json", "-o", brokenPath, "--format", "json", "-o", jsonPath)

      expect(stdout).toBe(runSeparately("test/fixtures/test-file-with-errors.html.erb", "--simple").stdout)
      expect(stderr).toContain(`✗ Could not write --output-file ${brokenPath}:`)
      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/test-file-with-errors.html.erb"))
      expect(status).toBe(1)
    })

    test("fails an otherwise clean run when an output file can't be written", () => {
      const brokenPath = unwritablePath()

      const { stderr, status } = runSeparately("test/fixtures/clean-file.html.erb", "--format", "json", "-o", brokenPath)

      expect(stderr).toContain(`✗ Could not write --output-file ${brokenPath}:`)
      expect(status).toBe(1)
    })

    test("writes reports and keeps stdout empty when the linter is disabled", () => {
      const directory = outputDirectory()
      const configFile = join(directory, ".herb.yml")
      const jsonPath = join(directory, "herb-lint.json")

      writeFileSync(configFile, "linter:\n  enabled: false\n")

      const { stdout, stderr, status } = runSeparately("test/fixtures/clean-file.html.erb", "--config-file", configFile, "--format", "json", "-o", jsonPath)

      expect(stdout).toBe("")
      expect(stderr).toBe("Linter is disabled in .herb.yml configuration. Use --force to lint anyway.\n")
      expect(report(jsonPath)).toEqual(jsonOnStdout("test/fixtures/clean-file.html.erb", "--config-file", configFile))
      expect(status).toBe(0)
    })

    test("fails a run with nothing to lint when an output file can't be written", () => {
      const directory = outputDirectory()
      const configFile = join(directory, ".herb.yml")

      writeFileSync(configFile, "linter:\n  enabled: false\n")

      const { stderr, status } = runSeparately("test/fixtures/clean-file.html.erb", "--config-file", configFile, "--format", "json", "-o", unwritablePath())

      expect(stderr).toContain("✗ Could not write --output-file")
      expect(status).toBe(1)
    })

    test.each([
      [["test/fixtures/clean-file.html.erb", "--config-file", "does-not-exist/.herb.yml"]],
      [["test/fixtures/does-not-exist-*.html.erb"]],
    ])("writes an error report next to the human output for %j", (args) => {
      const jsonPath = join(outputDirectory(), "herb-lint.json")

      const { stderr, status } = runSeparately(...args, "--format", "detailed", "--format", "json", "-o", jsonPath)

      expect(stderr).toMatchSnapshot()
      expect(report(jsonPath)).toEqual(jsonOnStdout(...args))
      expect(status).toBe(1)
    })
  })

  test("--no-github disables GitHub Actions annotations", () => {
    const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--no-github", { GITHUB_ACTIONS: "true" })

    expect(output).not.toMatch(/^::warning/)
    expect(output).toMatch(/warning.*Missing required.*alt.*attribute/)
    expect(exitCode) .toBe(1)
  })

  describe("Unsupported Files", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const scriptPath = "test/fixtures/unsupported-script.js"

    test("warns and skips a file that doesn't match the configured file patterns", () => {
      try {
        writeFileSync(scriptPath, "function greet(name) {\n  if (name < 3) {\n    return 'hi'\n  }\n}\n")

        const { output, exitCode } = runLinter("unsupported-script.js")

        expect(output).toContain("match the configured file patterns")
        expect(output).toContain("unsupported-script.js")
        expect(output).toContain("Use --force to lint it anyway")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(scriptPath) } catch {}
      }
    })

    describe("when every file is skipped", () => {
      const { mkdirSync } = require("fs")
      const { join } = require("path")

      function plainTemplates(): string {
        const directory = outputDirectory()

        mkdirSync(join(directory, "views"))
        writeFileSync(join(directory, ".herb.yml"), "linter:\n  enabled: true\n")
        writeFileSync(join(directory, "views/a.erb"), "<div></div>\n")

        return directory
      }

      function runIn(directory: string, ...args: string[]): { stdout: string, stderr: string, status: number | null } {
        const { spawnSync } = require("child_process")

        return spawnSync("node", [join(process.cwd(), "bin/herb-lint"), ...args, "--no-timing"], {
          cwd: directory,
          encoding: "utf-8",
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
        })
      }

      test("fails for a glob and suggests an include pattern that works", () => {
        const directory = plainTemplates()
        const skipped = runIn(directory, "views/**/*.erb")

        expect(skipped.status).toBe(1)
        expect(skipped.stderr).toContain("No files were linted because every matching file was skipped.")
        expect(skipped.stderr).toContain("add 'views/**/+([^.]).erb' to linter.include in .herb.yml.")

        writeFileSync(join(directory, ".herb.yml"), "linter:\n  enabled: true\n  include:\n    - 'views/**/+([^.]).erb'\n")

        const { stderr, status } = runIn(directory, "--only", "html-img-require-alt", "views/**/*.erb")

        expect(status).toBe(0)
        expect(stderr).not.toContain("Skipped")
      })

      test("fails for a glob with --json", () => {
        const { stdout, status } = runIn(plainTemplates(), "--json", "views/**/*.erb")

        expect(status).toBe(1)
        expect(JSON.parse(stdout).message).toContain("every matching file was skipped")
      })

      test.each([["a glob without matches", "views/**/*.html.erb"], ["a directory with only plain templates", "views"]])("fails for %s", (_description, pattern) => {
        const { stderr, status } = runIn(plainTemplates(), pattern)

        expect(status).toBe(1)
        expect(stderr).toContain(`✗ No files found matching pattern: ${pattern}`)
      })

      test("passes when the configured patterns match nothing", () => {
        const { stdout, status } = runIn(plainTemplates())

        expect(status).toBe(0)
        expect(stdout).toContain("No files found matching patterns: from config")
      })

      test("passes when only explicit paths are given, like from a git hook", () => {
        const { stderr, status } = runIn(plainTemplates(), "views/a.erb")

        expect(status).toBe(0)
        expect(stderr).toContain("Skipped 1 file")
      })

      describe("with an excluded path", () => {
        const notice = (path: string) => `⚠️  File ${path} is excluded by configuration patterns. Use --force to lint it anyway.`

        function excludedTemplates(): string {
          const directory = plainTemplates()

          writeFileSync(join(directory, ".herb.yml"), "linter:\n  enabled: true\n  exclude:\n    - 'views/excluded-*.html.erb'\n")
          writeFileSync(join(directory, "views/excluded-a.html.erb"), "<img>\n")
          writeFileSync(join(directory, "views/excluded-b.html.erb"), "<img>\n")
          writeFileSync(join(directory, "views/index.html.erb"), "<DIV></DIV>\n")

          return directory
        }

        test.each([
          ["before", ["views/excluded-a.html.erb", "views/index.html.erb"]],
          ["after", ["views/index.html.erb", "views/excluded-a.html.erb"]]
        ])("lints the other files when it comes %s them", (_description, paths) => {
          const { stdout, stderr, status } = runIn(excludedTemplates(), "--only", "html-tag-name-lowercase", ...paths)

          expect(status).toBe(1)
          expect(stderr).toContain(notice("views/excluded-a.html.erb"))
          expect(stdout).toContain("Opening tag name `<DIV>` should be lowercase")
        })

        test("keeps the notice out of the JSON report of the other files", () => {
          const { stdout, stderr, status } = runIn(excludedTemplates(), "--json", "--only", "html-tag-name-lowercase", "views/excluded-a.html.erb", "views/index.html.erb")

          expect(status).toBe(1)
          expect(stderr).not.toContain("is excluded by configuration patterns")
          expect(JSON.parse(stdout).summary.filesChecked).toBe(1)
        })

        test("fails for a glob without matches next to it", () => {
          const { stderr, status } = runIn(excludedTemplates(), "views/excluded-a.html.erb", "missing/**/*.erb")

          expect(status).toBe(1)
          expect(stderr).toContain("✗ No files found matching pattern: missing/**/*.erb")
        })

        test("passes and lists every path when all of them are excluded", () => {
          const { stdout, status } = runIn(excludedTemplates(), "views/excluded-a.html.erb", "views/excluded-b.html.erb")

          expect(status).toBe(0)
          expect(stdout).toContain(notice("views/excluded-a.html.erb"))
          expect(stdout).toContain(notice("views/excluded-b.html.erb"))
        })
      })
    })

    test("lints a file outside the configured file patterns with --force", () => {
      try {
        writeFileSync(scriptPath, "<img>\n")

        const { output } = runLinter("unsupported-script.js", "--force")

        expect(output).not.toContain("match the configured file patterns")
        expect(output).toContain("unsupported-script.js")
      } finally {
        try { unlinkSync(scriptPath) } catch {}
      }
    })

    test("lints a file added to the include patterns in .herb.yml", () => {
      const configPath = "test/fixtures/.herb.yml"
      const xmlPath = "test/fixtures/feed.xml.erb"

      try {
        writeFileSync(configPath, dedent`
          files:
            include:
              - "**/*.xml.erb"
        `)
        writeFileSync(xmlPath, '<?xml version="1.0"?>\n<root><img></root>\n')

        const { output } = runLinter("feed.xml.erb")

        expect(output).not.toContain("match the configured file patterns")
        expect(output).toContain("feed.xml.erb")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(xmlPath) } catch {}
      }
    })
  })

  describe("missing `framework` option", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("collapses to a single offense across a run", () => {
      try {
        writeFileSync(configPath, dedent`
          linter:
            rules:
              all:
                enabled: false
              herb-config-framework-option:
                enabled: true
        `)

        const { output } = runLinter("*.html.erb", "--simple")

        expect(output.match(/herb-config-framework-option/g)).toHaveLength(2)
        expect(output).toContain("1 offense")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("reports the missing option per template", () => {
      try {
        writeFileSync(configPath, dedent`
          linter:
            rules:
              all:
                enabled: false
              herb-config-framework-option:
                enabled: true
        `)

        const { output, exitCode } = runLinter("clean-file.html.erb", "--simple")

        expect(output).toMatchSnapshot()
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })
  })

  describe("Excluded Files", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("warns and skips excluded file without --force", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            exclude:
              - "test-file-with-errors.html.erb"
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb")

        expect(output).toContain("File test/fixtures/test-file-with-errors.html.erb is excluded by configuration patterns")
        expect(output).toContain("Use --force to lint it anyway")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("processes excluded file with --force", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            exclude:
              - "test-file-with-errors.html.erb"
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--force")

        expect(output).toContain("Forcing linter on excluded file")
        expect(output).toContain("Missing required")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("keeps excluded file notices out of JSON on stdout and writes a report for a skipped file", () => {
      const { readFileSync } = require("fs")
      const { join } = require("path")

      const run = (...args: string[]) => runSeparately("test/fixtures/test-file-with-errors.html.erb", ...args)

      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            exclude:
              - "test-file-with-errors.html.erb"
        `)

        const forced = run("--force", "--json")

        expect(JSON.parse(forced.stdout)).toMatchSnapshot()
        expect(forced.stderr).toMatchSnapshot()

        const jsonPath = join(outputDirectory(), "herb-lint.json")
        const skipped = run("--format", "simple", "--format", "json", "-o", jsonPath)

        expect(skipped.stdout).toMatchSnapshot()
        expect(JSON.parse(readFileSync(jsonPath, "utf-8"))).toEqual(JSON.parse(run("--json").stdout))
        expect(skipped.status).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("skips excluded file in subdirectory with README.md project indicator", () => {
      const { mkdirSync, rmSync } = require("fs")
      const subdir = "test/fixtures/subdir"

      try {
        mkdirSync(subdir, { recursive: true })
        writeFileSync(`${subdir}/README.md`, "# Subdir\n")
        writeFileSync(`${subdir}/excluded.html.erb`, '<img>\n')

        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            exclude:
              - "subdir/**/*.html.erb"
        `)

        const { output, exitCode } = runLinter("subdir/excluded.html.erb")

        expect(output).toMatchSnapshot()
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { rmSync(subdir, { recursive: true, force: true }) } catch {}
      }
    })
  })

  describe("Multiple File Arguments", () => {
    function runLinterMultiFile(...files: string[]): { output: string, exitCode: number } {
      try {
        const { execSync } = require("child_process")
        const fileArgs = files.map(f => `test/fixtures/${f}`).join(' ')

        const output = execSync(`bin/herb-lint ${fileArgs} --no-timing 2>&1`, {
          encoding: "utf-8",
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
        })

        return { output: output.trim(), exitCode: 0 }
      } catch (error: any) {
        const stderr = error.stderr ? error.stderr.toString().trim() : ""
        const stdout = error.stdout ? error.stdout.toString().trim() : ""
        const combined = (stdout + "\n" + stderr).trim()

        return { output: combined || stderr || stdout, exitCode: error.status }
      }
    }

    test("lints multiple files successfully", () => {
      const { output, exitCode } = runLinterMultiFile("clean-file.html.erb", "boolean-attribute.html.erb")

      expect(output).toContain("All files are clean")
      expect(output).toContain("Checked      2 files")
      expect(exitCode).toBe(0)
    })

    test("prints a progress message when linting multiple files", () => {
      const { output, exitCode } = runLinterMultiFile("clean-file.html.erb", "boolean-attribute.html.erb")

      expect(output).toContain("Found 2 files, linting...")
      expect(exitCode).toBe(0)
    })

    test("lints multiple files with errors", () => {
      const { output, exitCode } = runLinterMultiFile("test-file-with-errors.html.erb", "bad-file.html.erb")

      expect(output).toContain("test-file-with-errors.html.erb")
      expect(output).toContain("bad-file.html.erb")
      expect(exitCode).toBe(1)
    })

    test("exits with error if one file doesn't exist", () => {
      const { output, exitCode } = runLinterMultiFile("clean-file.html.erb", "nonexistent-file.html.erb")

      expect(output).toContain("No files found matching pattern")
      expect(output).toContain("nonexistent-file.html.erb")
      expect(exitCode).toBe(1)
    })

    test("deduplicates files when passed multiple times", () => {
      const { output, exitCode } = runLinterMultiFile("test-file-with-errors.html.erb", "test-file-with-errors.html.erb")

      const fileMatches = (output.match(/test-file-with-errors\.html\.erb/g) || []).length

      expect(fileMatches).toBeGreaterThan(0)
      expect(exitCode).toBe(1)
    })
  })

  describe("--fail-level", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("exits with error code when warnings are present with --fail-level warning flag", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: warning
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "warning")

        expect(output).toContain("warning")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with success when no warnings are present with --fail-level warning flag", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: warning
        `)

        const { exitCode } = runLinter("clean-file.html.erb", "--fail-level", "warning")

        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with error code when failLevel is set in config", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            failLevel: warning
            rules:
              html-img-require-alt:
                severity: warning
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb")

        expect(output).toContain("warning")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("CLI flag overrides config setting", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            failLevel: error
            rules:
              html-img-require-alt:
                severity: warning
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "warning")

        expect(output).toContain("warning")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with error for invalid --fail-level value", () => {
      const { output, exitCode } = runLinter("clean-file.html.erb", "--fail-level", "invalid")

      expect(output).toContain("Invalid --fail-level value")
      expect(output).toContain("invalid")
      expect(exitCode).toBe(1)
    })

    test("exits with success when warnings present but --fail-level not set", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: warning
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb")

        expect(output).toContain("warning")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with error code when info diagnostics are present with --fail-level info flag", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: info
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "info")

        expect(output).toContain("info")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with success when info diagnostics present but --fail-level is warning", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: info
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "warning")

        expect(output).toContain("info")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with error code when hint diagnostics are present with --fail-level hint flag", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: hint
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "hint")

        expect(output).toContain("hint")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with success when hint diagnostics present but --fail-level is info", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: hint
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--fail-level", "info")

        expect(output).toContain("hint")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })
  })

  describe("--log-level", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    const OFFENSE_MESSAGE = "Missing required `alt` attribute"

    const hintConfig = dedent`
      framework: ruby

      linter:
        rules:
          html-img-require-alt:
            severity: hint
          html-tag-name-lowercase:
            enabled: false
    `

    test("doesn't report offenses below the given level", () => {
      try {
        writeFileSync(configPath, hintConfig)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--log-level", "warning")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain(OFFENSE_MESSAGE)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("still reports offenses at or above the given level", () => {
      try {
        writeFileSync(configPath, hintConfig)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--log-level", "hint")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("Not shown")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("counts the hidden offenses and suggests the level that reveals them", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                severity: hint
              html-tag-name-lowercase:
                severity: info
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--log-level", "warning")

        expect(output).toMatchSnapshot()
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("still counts hidden offenses towards the exit code", () => {
      try {
        writeFileSync(configPath, hintConfig)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--log-level", "warning", "--fail-level", "hint")

        expect(output).toMatchSnapshot()
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("reads logLevel from the config file", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            logLevel: warning
            rules:
              html-img-require-alt:
                severity: hint
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain(OFFENSE_MESSAGE)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("prefers the CLI flag over the config file", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            logLevel: warning
            rules:
              html-img-require-alt:
                severity: hint
              html-tag-name-lowercase:
                enabled: false
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--log-level", "hint")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("Not shown")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("omits GitHub Actions annotations for offenses below the given level", () => {
      try {
        writeFileSync(configPath, hintConfig)

        const { output } = runLinter("test-file-with-errors.html.erb", "--github", "--log-level", "warning")

        expect(output).not.toContain("::notice")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("omits offenses below the given level from JSON output but keeps the counts", () => {
      try {
        writeFileSync(configPath, hintConfig)

        const { output } = runLinter("test-file-with-errors.html.erb", "--json", "--log-level", "warning")
        const result = JSON.parse(output)

        expect(result.offenses).toHaveLength(0)
        expect(result.summary.totalHints).toBe(1)
        expect(result.summary.totalNotReported).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("exits with error for invalid --log-level value", () => {
      const { output, exitCode } = runLinter("clean-file.html.erb", "--log-level", "invalid")

      expect(output).toContain("Invalid --log-level value")
      expect(output).toContain("invalid")
      expect(exitCode).toBe(1)
    })

    describe("with --only", () => {
      const quietConfig = dedent`
        framework: ruby

        linter:
          logLevel: warning
          rules:
            html-img-require-alt:
              severity: hint
      `

      test("lowers the log level to report the rules it was asked for", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt")

          expect(output).toMatchSnapshot()
          expect(output).toContain(OFFENSE_MESSAGE)
          expect(output).toContain("Log level    hint | lowered from warning by --only")
          expect(output).not.toContain("Not shown")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("lowers the log level to the lowest severity of the run", () => {
        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              logLevel: error
              rules:
                html-img-require-alt:
                  severity: info
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt")

          expect(output).toMatchSnapshot()
          expect(output).toContain("Log level    info | lowered from error by --only")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("keeps the log level when it is passed explicitly", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt", "--log-level", "warning")

          expect(output).toMatchSnapshot()
          expect(output).not.toContain(OFFENSE_MESSAGE)
          expect(output).not.toContain("Log level")
          expect(output).toContain("Not shown")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("stays quiet when the configured log level hides nothing", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-tag-name-lowercase")

          expect(output).toMatchSnapshot()
          expect(output).not.toContain("Log level")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("reports the offenses in JSON output as well", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--json", "--only", "html-img-require-alt")
          const result = JSON.parse(output)

          expect(result.offenses).toHaveLength(1)
          expect(result.summary.totalHints).toBe(1)
          expect(result.summary.totalNotReported).toBe(0)
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })
    })

    describe("with --all-rules", () => {
      const quietConfig = dedent`
        framework: ruby

        linter:
          logLevel: warning
          rules:
            html-img-require-alt:
              severity: hint
      `

      test("lowers the log level to report the rules it was asked for", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules")

          expect(output).toMatchSnapshot()
          expect(output).toContain(OFFENSE_MESSAGE)
          expect(output).toContain("Log level    hint | lowered from warning by --all-rules")
          expect(output).not.toContain("Not shown")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("keeps the log level when it is passed explicitly", () => {
        try {
          writeFileSync(configPath, quietConfig)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules", "--log-level", "warning")

          expect(output).toMatchSnapshot()
          expect(output).not.toContain(OFFENSE_MESSAGE)
          expect(output).not.toContain("Log level")
          expect(output).toContain("Not shown")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })
    })
  })

  describe("non-failing offenses tip", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    const noisyConfig = dedent`
      framework: ruby

      linter:
        rules:
          html-anchor-require-href:
            severity: hint
          html-attribute-double-quotes:
            severity: hint
          html-attribute-values-require-quotes:
            severity: hint
          html-img-require-alt:
            severity: hint
          html-no-empty-attributes:
            severity: hint
          html-no-empty-headings:
            severity: info
    `

    const quietConfig = dedent`
      framework: ruby

      linter:
        rules:
          html-no-empty-headings:
            severity: warning
    `

    test("points at --log-level when many offenses don't fail the build", () => {
      try {
        writeFileSync(configPath, noisyConfig)

        const { output } = runLinter("multiple-rule-offenses.html.erb", "--simple")

        expect(output).toMatchSnapshot()
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("stays quiet when only a handful of offenses don't fail the build", () => {
      try {
        writeFileSync(configPath, quietConfig)

        const { output } = runLinter("multiple-rule-offenses.html.erb", "--simple")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("don't fail the build")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("stays quiet when --log-level is already narrowing the output", () => {
      try {
        writeFileSync(configPath, noisyConfig)

        const { output } = runLinter("multiple-rule-offenses.html.erb", "--simple", "--log-level", "warning")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("don't fail the build")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("stays quiet when --log-level is passed explicitly, even when it hides nothing", () => {
      try {
        writeFileSync(configPath, noisyConfig)

        const { output } = runLinter("multiple-rule-offenses.html.erb", "--simple", "--log-level", "hint")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("don't fail the build")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("stays quiet when logLevel is set in the config file", () => {
      try {
        writeFileSync(configPath, `${noisyConfig}\n  logLevel: hint\n`)

        const { output } = runLinter("multiple-rule-offenses.html.erb", "--simple")

        expect(output).toMatchSnapshot()
        expect(output).not.toContain("don't fail the build")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test.each(["--json", "--github"])("stays quiet for %s output", (formatFlag) => {
      try {
        writeFileSync(configPath, noisyConfig)

        const { output } = runLinter("multiple-rule-offenses.html.erb", formatFlag)

        expect(output).not.toContain("TIP:")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })
  })

  describe("summary offense buckets", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    const mixedSeverityConfig = dedent`
      framework: ruby

      linter:
        rules:
          html-img-require-alt:
            severity: hint
          html-no-empty-headings:
            severity: info
    `

    test.each(["warning", "info", "hint"])("groups every severity into one line when --fail-level is %s", (failLevel) => {
      const { output, exitCode } = runLinter("multiple-rule-offenses.html.erb", "--simple", "--fail-level", failLevel)

      expect(output).toMatchSnapshot()
      expect(output).not.toContain("Not failing")
      expect(exitCode).toBe(1)
    })

    test("splits the buckets when only some severities fail the build", () => {
      try {
        writeFileSync(configPath, mixedSeverityConfig)

        const { output, exitCode } = runLinter("multiple-rule-offenses.html.erb", "--simple", "--fail-level", "warning")

        expect(output).toMatchSnapshot()
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("moves a severity between buckets as --fail-level is lowered", () => {
      try {
        writeFileSync(configPath, mixedSeverityConfig)

        const { output, exitCode } = runLinter("multiple-rule-offenses.html.erb", "--simple", "--fail-level", "info")

        expect(output).toMatchSnapshot()
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })
  })

  describe("unsafe autocorrectable offenses", () => {
    const rules = "--only html-no-unescaped-entities,html-tag-name-lowercase"

    test("counts and tags them separately from offenses --fix can correct", () => {
      const { output } = runLinter("unsafe-autocorrectable.html.erb", "--simple", ...rules.split(" "))

      expect(output).toMatchSnapshot()
    })

    test("labels unsafe offenses as autocorrectable when no safe fix is available", () => {
      const { output } = runLinter("unsafe-autocorrectable.html.erb", "--simple", "--only", "html-no-unescaped-entities")

      expect(output).toMatchSnapshot()
    })
  })

  describe("--only", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("only reports offenses for the given rule", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt")

      expect(output).toContain("html-img-require-alt")
      expect(output).not.toContain("html-tag-name-lowercase")
      expect(output).toContain("1 enabled | filtered by --only")
      expect(exitCode).toBe(0)
    })

    test("accepts a comma-separated list of rules", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt,html-tag-name-lowercase")

      expect(output).toContain("html-img-require-alt")
      expect(output).toContain("html-tag-name-lowercase")
      expect(output).toContain("2 enabled | filtered by --only")
      expect(exitCode).toBe(1)
    })

    test("can be passed multiple times", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt", "--only", "html-tag-name-lowercase")

      expect(output).toContain("html-img-require-alt")
      expect(output).toContain("html-tag-name-lowercase")
      expect(output).toContain("2 enabled | filtered by --only")
      expect(exitCode).toBe(1)
    })

    test("runs rules that are disabled in .herb.yml", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-img-require-alt:
                enabled: false
        `)

        const withoutOnly = runLinter("test-file-with-errors.html.erb", "--simple")
        expect(withoutOnly.output).not.toContain("html-img-require-alt")

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-alt")

        expect(output).toContain("html-img-require-alt")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("keeps rule-level exclude patterns from .herb.yml", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-tag-name-lowercase:
                exclude:
                  - '**/*.html.erb'
        `)

        const withoutOnly = runLinter("test-file-with-errors.html.erb", "--simple")
        expect(withoutOnly.output).not.toContain("html-tag-name-lowercase")

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-tag-name-lowercase")

        expect(output).not.toContain("html-tag-name-lowercase")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("only fixes offenses of the given rules", () => {
      const fixturePath = "test/fixtures/only-fix.html.erb"
      const { readFileSync } = require("fs")

      try {
        writeFileSync(fixturePath, dedent`
          <DIV>
            <img src="test.jpg">
          </DIV>
        ` + "\n")

        const { output } = runLinter("only-fix.html.erb", "--simple", "--fix", "--only", "html-tag-name-lowercase")
        const fixedContent = readFileSync(fixturePath, "utf-8")

        expect(output).toContain("Fixed 2 offenses")
        expect(fixedContent).toContain("<div>")
        expect(fixedContent).toContain(`<img src="test.jpg">`)
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("leaves autocorrectable offenses of other rules untouched", () => {
      const fixturePath = "test/fixtures/only-fix-other-rules.html.erb"
      const { readFileSync } = require("fs")

      try {
        writeFileSync(fixturePath, dedent`
          <DIV>
            <img src='test.jpg' alt='test'>
          </DIV>
        ` + "\n")

        const { output } = runLinter("only-fix-other-rules.html.erb", "--simple", "--fix", "--only", "html-tag-name-lowercase")
        const fixedContent = readFileSync(fixturePath, "utf-8")

        expect(output).toContain("Fixed 2 offenses")
        expect(fixedContent).toContain("<div>")
        expect(fixedContent).toContain(`<img src='test.jpg' alt='test'>`)

        runLinter("only-fix-other-rules.html.erb", "--simple", "--fix")

        expect(readFileSync(fixturePath, "utf-8")).toContain(`<img src="test.jpg" alt="test">`)
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("fixes rules that are disabled in .herb.yml", () => {
      const fixturePath = "test/fixtures/only-fix-disabled.html.erb"
      const { readFileSync } = require("fs")

      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-tag-name-lowercase:
                enabled: false
        `)

        writeFileSync(fixturePath, `<DIV>test</DIV>\n`)

        const { output } = runLinter("only-fix-disabled.html.erb", "--simple", "--fix", "--only", "html-tag-name-lowercase")

        expect(output).toContain("Fixed 2 offenses")
        expect(readFileSync(fixturePath, "utf-8")).toBe("<div>test</div>\n")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("applies unsafe fixes with --fix-unsafely", () => {
      const fixturePath = "test/fixtures/only-fix-unsafely.html.erb"
      const { readFileSync } = require("fs")

      try {
        writeFileSync(fixturePath, `<div>Tom & Jerry</div>\n`)

        const safe = runLinter("only-fix-unsafely.html.erb", "--simple", "--fix", "--only", "html-no-unescaped-entities")

        expect(safe.output).not.toContain("Fixed")
        expect(readFileSync(fixturePath, "utf-8")).toBe("<div>Tom & Jerry</div>\n")

        const unsafe = runLinter("only-fix-unsafely.html.erb", "--simple", "--fix-unsafely", "--only", "html-no-unescaped-entities")

        expect(unsafe.output).toContain("Fixed 1 offense")
        expect(readFileSync(fixturePath, "utf-8")).toBe("<div>Tom &amp; Jerry</div>\n")
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("exits with an error for unknown rule names", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-require-altt")

      expect(output).toContain("Unknown rule html-img-require-altt passed to --only")
      expect(output).toContain("Did you mean html-img-require-alt?")
      expect(exitCode).toBe(1)
    })

    test.each(["--only", "--enable", "--disable"])("names the replacement of a retired rule passed to %s", flag => {
      const { stderr, status } = runSeparately(flag, "html-no-block-inside-inline")

      expect(stderr.split("\n").filter(line => line.startsWith("✗"))).toEqual([
        `✗ Rule html-no-block-inside-inline passed to ${flag} was retired in favor of html-valid-content-model.`
      ])
      expect(status).toBe(1)
    })

    test("names the replacement of a retired rule in .herb.yml", () => {
      const { writeFileSync } = require("fs")
      const { join } = require("path")

      const directory = outputDirectory()
      const template = join(directory, "test.html.erb")

      writeFileSync(join(directory, ".herb.yml"), dedent`
        framework: ruby
        linter:
          rules:
            html-no-block-inside-inline:
              enabled: true
      `)
      writeFileSync(template, "<div></div>\n")

      const warnings = (stderr: string) => stderr.split("\n").filter(line => line.startsWith("⚠️"))

      const detailed = runSeparately(template)

      expect(warnings(detailed.stderr)).toEqual([
        "⚠️  Rule html-no-block-inside-inline in .herb.yml was retired in favor of html-valid-content-model."
      ])
      expect(detailed.status).toBe(0)

      const json = runSeparately(template, "--json")

      expect(warnings(json.stderr)).toEqual([])
      expect(json.status).toBe(0)
    })

    test("suggests the full rule name for a partial rule name", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "erb-no-silent")

      expect(output).toContain("Unknown rule erb-no-silent passed to --only")
      expect(output).toContain("Did you mean erb-no-silent-statement?")
      expect(exitCode).toBe(1)
    })

    test("doesn't suggest a rule name when nothing is close", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "zzzzzzzzzzzzzzzzzzzzzz")

      expect(output).toContain("Unknown rule zzzzzzzzzzzzzzzzzzzzzz passed to --only")
      expect(output).not.toContain("Did you mean")
      expect(exitCode).toBe(1)
    })

    test("reports every unknown rule name", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-img-alt,html-tag-name-lowercase,html-lowercase-tag")

      expect(output).toContain("Unknown rule html-img-alt passed to --only")
      expect(output).toContain("Unknown rule html-lowercase-tag passed to --only")
      expect(output).not.toContain("Unknown rule html-tag-name-lowercase")
      expect(exitCode).toBe(1)
    })

    test("reports unknown rule names in the JSON output", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--json", "--only", "html-img-require-altt")
      const result = JSON.parse(output)

      expect(result.completed).toBe(false)
      expect(result.message).toContain("Unknown rule html-img-require-altt passed to --only")
      expect(result.offenses).toEqual([])
      expect(exitCode).toBe(1)
    })

    test("exits with an error when no rule name is given", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", `""`)

      expect(output).toContain("--only requires at least one rule name")
      expect(exitCode).toBe(1)
    })

    test("runs rules that are not enabled by default", () => {
      const fixturePath = "test/fixtures/only-not-enabled-by-default.html.erb"

      try {
        writeFileSync(fixturePath, `<div disabled>Save</div>\n`)

        const withoutOnly = runLinter("only-not-enabled-by-default.html.erb", "--simple")
        expect(withoutOnly.output).not.toContain("a11y-disabled-attribute")

        const { output } = runLinter("only-not-enabled-by-default.html.erb", "--simple", "--only", "a11y-disabled-attribute")

        expect(output).toContain("a11y-disabled-attribute")
        expect(output).toContain("1 enabled | filtered by --only")
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("runs rules that are skipped by the version in .herb.yml", () => {
      const fixturePath = "test/fixtures/only-version-gated.html.erb"

      try {
        writeFileSync(configPath, dedent`
          framework: ruby
          version: 0.4.0
        `)

        writeFileSync(fixturePath, dedent`
          <div>
            <foobar>hi</foobar>
          </div>
        ` + "\n")

        const withoutOnly = runLinter("only-version-gated.html.erb", "--simple")
        expect(withoutOnly.output).toContain("New rules available")
        expect(withoutOnly.output).not.toContain("Unknown HTML tag")

        const { output } = runLinter("only-version-gated.html.erb", "--simple", "--only", "html-no-unknown-tag")

        expect(output).toContain("html-no-unknown-tag")
        expect(output).not.toContain("New rules available")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("still respects herb:disable comments", () => {
      const fixturePath = "test/fixtures/only-disable-comment.html.erb"

      try {
        writeFileSync(fixturePath, dedent`
          <DIV>test</DIV> <%# herb:disable html-tag-name-lowercase %>
        ` + "\n")

        const { output, exitCode } = runLinter("only-disable-comment.html.erb", "--simple", "--only", "html-tag-name-lowercase")

        expect(output).not.toContain("should be lowercase")
        expect(output).toContain("2 offenses suppressed with herb:disable")
        expect(exitCode).toBe(0)

        const ignoring = runLinter("only-disable-comment.html.erb", "--simple", "--only", "html-tag-name-lowercase", "--ignore-disable-comments")

        expect(ignoring.output).toContain("should be lowercase")
        expect(ignoring.exitCode).toBe(1)
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("applies when the run is split across workers", () => {
      const { output, exitCode } = runLinter("parallel", "--jobs", "4", "--json", "--only", "html-tag-name-lowercase")
      const result = JSON.parse(output)

      expect(result.offenses).toHaveLength(0)
      expect(result.summary.ruleCount).toBe(1)
      expect(exitCode).toBe(0)
    })
  })

  describe("--all-rules", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("reports nothing for the fixture with the default rule set", () => {
      const { output, exitCode } = runLinter("all-rules.html.erb", "--simple", "--no-wrap-lines")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(0)
    })

    test("reports every offense for the fixture with --all-rules", () => {
      const { output, exitCode } = runLinter("all-rules.html.erb", "--simple", "--no-wrap-lines", "--all-rules")

      expect(output).toMatchSnapshot()
      expect(exitCode).toBe(0)
    })

    test("runs rules that are not enabled by default", () => {
      const fixturePath = "test/fixtures/all-rules-not-enabled-by-default.html.erb"

      try {
        writeFileSync(fixturePath, `<div disabled>Save</div>\n`)

        const withoutAllRules = runLinter("all-rules-not-enabled-by-default.html.erb", "--simple")
        expect(withoutAllRules.output).not.toContain("a11y-disabled-attribute")

        const { output } = runLinter("all-rules-not-enabled-by-default.html.erb", "--simple", "--all-rules")

        expect(output).toContain("a11y-disabled-attribute")
        expect(output).toContain("all rules via --all-rules")
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("runs rules that are disabled in .herb.yml", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-tag-name-lowercase:
                enabled: false
        `)

        const withoutAllRules = runLinter("test-file-with-errors.html.erb", "--simple")
        expect(withoutAllRules.output).not.toContain("html-tag-name-lowercase")

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules")

        expect(output).toContain("html-tag-name-lowercase")
        expect(exitCode).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("runs rules that are skipped by the version in .herb.yml", () => {
      const fixturePath = "test/fixtures/all-rules-version-gated.html.erb"

      try {
        writeFileSync(configPath, dedent`
          framework: ruby
          version: 0.4.0
        `)

        writeFileSync(fixturePath, dedent`
          <div>
            <foobar>hi</foobar>
          </div>
        ` + "\n")

        const withoutAllRules = runLinter("all-rules-version-gated.html.erb", "--simple")
        expect(withoutAllRules.output).toContain("New rules available")
        expect(withoutAllRules.output).not.toContain("Unknown HTML tag")

        const { output } = runLinter("all-rules-version-gated.html.erb", "--simple", "--all-rules")

        expect(output).toContain("html-no-unknown-tag")
        expect(output).not.toContain("New rules available")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("keeps rule-level exclude patterns from .herb.yml", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              html-tag-name-lowercase:
                exclude:
                  - '**/*.html.erb'
        `)

        const withoutAllRules = runLinter("test-file-with-errors.html.erb", "--simple")
        expect(withoutAllRules.output).not.toContain("html-tag-name-lowercase")

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules")

        expect(output).not.toContain("html-tag-name-lowercase")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("still respects herb:disable comments", () => {
      const fixturePath = "test/fixtures/all-rules-disable-comment.html.erb"

      try {
        writeFileSync(fixturePath, dedent`
          <DIV>test</DIV> <%# herb:disable html-tag-name-lowercase %>
        ` + "\n")

        const { output } = runLinter("all-rules-disable-comment.html.erb", "--simple", "--all-rules")

        expect(output).not.toContain("should be lowercase")
        expect(output).toContain("2 offenses suppressed with herb:disable")

        const ignoring = runLinter("all-rules-disable-comment.html.erb", "--simple", "--all-rules", "--ignore-disable-comments")

        expect(ignoring.output).toContain("should be lowercase")
      } finally {
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("applies when the run is split across workers", () => {
      const withoutAllRules = JSON.parse(runLinter("parallel", "--jobs", "4", "--json").output)
      const { output, exitCode } = runLinter("parallel", "--jobs", "4", "--json", "--all-rules")
      const result = JSON.parse(output)

      expect(result.summary.ruleCount).toBeGreaterThan(withoutAllRules.summary.ruleCount)
      expect(exitCode).toBe(0)
    }, 10_000)

    test("can't be combined with --only", () => {
      const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules", "--only", "html-tag-name-lowercase")

      expect(output).toContain("--only and --all-rules can't be combined")
      expect(exitCode).toBe(1)
    })
  })

  describe("`all` pseudo rule in .herb.yml", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("`all: enabled: false` only runs the rules that are opted back in", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              all:
                enabled: false
              html-img-require-alt:
                enabled: true
        `)

        const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple")

        expect(output).toContain("html-img-require-alt")
        expect(output).not.toContain("html-tag-name-lowercase")
        expect(output).toContain("1 enabled")
        expect(exitCode).toBe(0)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("`all: enabled: true` runs rules that are not enabled by default", () => {
      const fixturePath = "test/fixtures/all-pseudo-rule-not-enabled-by-default.html.erb"

      try {
        writeFileSync(fixturePath, `<div disabled>Save</div>\n`)

        const withoutAll = runLinter("all-pseudo-rule-not-enabled-by-default.html.erb", "--simple")
        expect(withoutAll.output).not.toContain("a11y-disabled-attribute")

        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              all:
                enabled: true
        `)

        const { output } = runLinter("all-pseudo-rule-not-enabled-by-default.html.erb", "--simple")

        expect(output).toContain("a11y-disabled-attribute")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("does not hold back rules gated by the version in .herb.yml", () => {
      const fixturePath = "test/fixtures/all-pseudo-rule-version-gated.html.erb"

      try {
        writeFileSync(fixturePath, dedent`
          <div>
            <foobar>hi</foobar>
          </div>
        ` + "\n")

        writeFileSync(configPath, dedent`
          framework: ruby
          version: 0.4.0
        `)

        const withoutAll = runLinter("all-pseudo-rule-version-gated.html.erb", "--simple")
        expect(withoutAll.output).toContain("New rules available")

        writeFileSync(configPath, dedent`
          framework: ruby
          version: 0.4.0
          linter:
            rules:
              all:
                enabled: true
        `)

        const { output } = runLinter("all-pseudo-rule-version-gated.html.erb", "--simple")

        expect(output).toContain("html-no-unknown-tag")
        expect(output).not.toContain("New rules available")
      } finally {
        try { unlinkSync(configPath) } catch {}
        try { unlinkSync(fixturePath) } catch {}
      }
    })

    test("--only takes precedence over a disabled `all`", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              all:
                enabled: false
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--only", "html-tag-name-lowercase")

        expect(output).toContain("html-tag-name-lowercase")
        expect(output).toContain("1 enabled | filtered by --only")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("--all-rules takes precedence over a disabled `all`", () => {
      try {
        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              all:
                enabled: false
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--all-rules")

        expect(output).toContain("html-tag-name-lowercase")
        expect(output).toContain("all rules via --all-rules")
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })

    test("applies when the run is split across workers", () => {
      try {
        const withoutAll = JSON.parse(runLinter("parallel", "--jobs", "4", "--json").output)

        writeFileSync(configPath, dedent`
          framework: ruby

          linter:
            rules:
              all:
                enabled: false
              html-img-require-alt:
                enabled: true
        `)

        const result = JSON.parse(runLinter("parallel", "--jobs", "4", "--json").output)

        expect(withoutAll.summary.ruleCount).toBeGreaterThan(1)
        expect(result.summary.ruleCount).toBe(1)
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    }, 10_000)

    describe("`Rules` summary line", () => {
      function rulesLine(output: string): string {
        const line = output.split("\n").find(line => line.trim().startsWith("Rules "))

        expect(line, `expected a \`Rules\` summary line in:\n${output}`).toBeDefined()

        return line!.trim().replace(/^Rules\s+/, "")
      }

      function segment(line: string, label: string): number {
        const match = line.match(new RegExp(`(\\d+) ${label}`))

        return match ? Number(match[1]) : 0
      }

      function withoutConfig() {
        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")
        const line = rulesLine(output)
        const enabled = segment(line, "enabled")
        const notEnabled = segment(line, "not enabled")

        return { output, line, enabled, notEnabled, total: enabled + notEnabled }
      }

      test("reports enabled and not-enabled rules when no `all` is configured", () => {
        const { output, line } = withoutConfig()

        expect(line).toMatch(/^\d+ enabled \| \d+ not enabled$/)
        expect(output).toMatchSnapshot()
      })

      test("`all: enabled: true` reports every rule as enabled and nothing else", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: true
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`${total} enabled`)
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`all: enabled: false` reports no enabled rules and the rest as not enabled", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`0 enabled | ${total} not enabled`)
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("rules opted back in on top of `all: enabled: false` count as enabled", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
                html-img-require-alt:
                  enabled: true
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`1 enabled | ${total - 1} not enabled`)
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("rules opted out on top of `all: enabled: true` count as disabled", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: true
                html-img-require-alt:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`${total - 1} enabled | 1 disabled`)
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`all: enabled: true` reports no version-skipped rules", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby
            version: 0.4.0
          `)

          const withVersion = runLinter("test-file-with-errors.html.erb", "--simple")

          expect(rulesLine(withVersion.output)).toMatch(/\| \d+ skipped \(version\)$/)
          expect(withVersion.output).toContain("New rules available")

          writeFileSync(configPath, dedent`
            framework: ruby
            version: 0.4.0
            linter:
              rules:
                all:
                  enabled: true
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`${total} enabled`)
          expect(output).not.toContain("New rules available")
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`all: enabled: false` swallows the version-skipped rules into `not enabled`", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby
            version: 0.4.0
            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines")

          expect(rulesLine(output)).toBe(`0 enabled | ${total} not enabled`)
          expect(output).not.toContain("New rules available")
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`0 enabled` explains how to enable rules and links to the docs", () => {
        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output, exitCode } = runLinter("test-file-with-errors.html.erb", "--simple")

          expect(rulesLine(output)).toMatch(/^0 enabled\b/)
          expect(output).toContain("No rules enabled:")
          expect(output).toContain("Every linter rule is turned off, so no offenses can be reported.")
          expect(output).toContain(configPath)
          expect(output).toContain("Enable rules under linter.rules in your .herb.yml, or run herb-lint --all-rules")
          expect(output).toContain("https://herb-tools.dev/configuration#setting-the-default-for-all-rules")
          expect(exitCode).toBe(0)
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("the hint stays out of the way as soon as a single rule is enabled", () => {
        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
                html-img-require-alt:
                  enabled: true
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple")

          expect(output).not.toContain("No rules enabled:")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("the hint is not shown without a config file", () => {
        expect(runLinter("test-file-with-errors.html.erb", "--simple").output).not.toContain("No rules enabled:")
      })

      test("the hint does not leak into `--json` output", () => {
        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--json")
          const result = JSON.parse(output)

          expect(result.summary.ruleCount).toBe(0)
          expect(output).not.toContain("No rules enabled:")
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`--only` replaces the counts from a disabled `all`", () => {
        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines", "--only", "html-tag-name-lowercase")

          expect(rulesLine(output)).toBe("1 enabled | filtered by --only")
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })

      test("`--all-rules` replaces the counts from a disabled `all`", () => {
        const { total } = withoutConfig()

        try {
          writeFileSync(configPath, dedent`
            framework: ruby

            linter:
              rules:
                all:
                  enabled: false
          `)

          const { output } = runLinter("test-file-with-errors.html.erb", "--simple", "--no-wrap-lines", "--all-rules")

          expect(rulesLine(output)).toBe(`${total} enabled | all rules via --all-rules`)
          expect(output).toMatchSnapshot()
        } finally {
          try { unlinkSync(configPath) } catch {}
        }
      })
    })
  })

  describe("New rules available hint", () => {
    const { writeFileSync, unlinkSync } = require("fs")
    const configPath = "test/fixtures/.herb.yml"

    test("keeps the space before the version label inside the gray sequence", () => {
      try {
        writeFileSync(configPath, dedent`
          version: 0.4.1
        `)

        const { output } = runLinter("test-file-with-errors.html.erb", "--simple", { NO_COLOR: undefined })
        const ruleLine = output.split("\n").find(line => line.includes("svg-tag-name-capitalization") && line.includes("introduced in"))

        expect(ruleLine, `expected a version-skipped rule line in:\n${output}`).toBeDefined()
        expect(ruleLine).toMatchSnapshot()
      } finally {
        try { unlinkSync(configPath) } catch {}
      }
    })
  })

  describe("Directory Scoping (issue #1045)", () => {
    const { mkdirSync, writeFileSync, rmSync, existsSync } = require("fs")
    const { join } = require("path")
    const tempDir = "test/fixtures/directory-scoping-test"

    function runLinterFromPath(filePath: string): { output: string, exitCode: number } {
      try {
        const { execSync } = require("child_process")

        const output = execSync(`bin/herb-lint ${filePath} --no-timing 2>&1`, {
          encoding: "utf-8",
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
        })

        return { output: output.trim(), exitCode: 0 }
      } catch (error: any) {
        const stderr = error.stderr ? error.stderr.toString().trim() : ""
        const stdout = error.stdout ? error.stdout.toString().trim() : ""
        const combined = (stdout + "\n" + stderr).trim()

        return { output: combined || stderr || stdout, exitCode: error.status }
      }
    }

    test("only processes files within the specified directory", () => {
      try {
        // Create directory structure:
        // tempDir/
        //   .herb.yml
        //   public/
        //     file.html.erb (should NOT be processed)
        //   app/
        //     views/
        //       file.html.erb (should be processed)
        mkdirSync(join(tempDir, "public"), { recursive: true })
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "public/file.html.erb"), `<img src="test.png" alt="test">\n`)
        writeFileSync(join(tempDir, "app/views/file.html.erb"), `<div>clean file</div>\n`)

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views"))

        expect(output).toContain("Checked      1 file")
        expect(output).not.toContain("public/file.html.erb")
        expect(exitCode).toBe(0)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("processes all files when run from project root", () => {
      try {
        mkdirSync(join(tempDir, "public"), { recursive: true })
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "public/file.html.erb"), `<div>public file</div>\n`)
        writeFileSync(join(tempDir, "app/views/file.html.erb"), `<div>views file</div>\n`)

        const { output, exitCode } = runLinterFromPath(tempDir)

        expect(output).toContain("Checked      2 files")
        expect(exitCode).toBe(0)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })
  })

  describe("Directory arguments", () => {
    const { mkdirSync, writeFileSync } = require("fs")
    const { dirname, join, resolve } = require("path")

    function createProject(files: string[], config = ""): string {
      const directory = outputDirectory()

      writeFileSync(join(directory, ".herb.yml"), `framework: ruby\n${config}`)

      for (const file of files) {
        mkdirSync(dirname(join(directory, file)), { recursive: true })
        writeFileSync(join(directory, file), "<img>\n")
      }

      return directory
    }

    function checkedFiles(directory: string, ...args: string[]): string[] {
      const { spawnSync } = require("child_process")
      const { realpathSync } = require("fs")
      const { relative } = require("path")

      const { stdout } = spawnSync(process.execPath, [resolve("bin/herb-lint"), ...args, "--only", "html-img-require-alt", "--json"], {
        cwd: directory,
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
      })

      const project = realpathSync(directory)
      const filenames: string[] = JSON.parse(stdout).offenses.map((offense: { filename: string }) => offense.filename)

      return filenames.map(filename => relative(project, realpathSync(resolve(project, filename)))).sort()
    }

    test.each([
      ["no argument", () => []],
      [".", () => ["."]],
      ["./", () => ["./"]],
      ["the absolute path", (directory: string) => [directory]],
      ["the directory and a file in it", () => [".", "index.html.erb"]],
    ])("checks every file in the project with %s", (_name, args) => {
      const directory = createProject(["index.html.erb", "app/views/show.html.erb"])

      expect(checkedFiles(directory, ...args(directory))).toEqual(["app/views/show.html.erb", "index.html.erb"])
    })

    test.each([[[]], [["."]]])("checks a project with templates only in its root with %j", (args) => {
      const directory = createProject(["index.html.erb"])

      expect(checkedFiles(directory, ...args)).toEqual(["index.html.erb"])
    })

    test.each([[[]], [["."]]])("checks included files of an excluded directory with %j", (args) => {
      const directory = createProject(["vendor/keep/show.html.erb", "vendor/other/show.html.erb"], dedent`
        linter:
          include:
            - "vendor/keep/**/*.html.erb"
          exclude:
            - "vendor/**"
      `)

      expect(checkedFiles(directory, ...args)).toEqual(["vendor/keep/show.html.erb"])
    })

    test.each(["app", "app/", "./app"])("checks files directly in a subdirectory and below it with %s", (argument) => {
      const directory = createProject(["index.html.erb", "app/index.html.erb", "app/views/show.html.erb"])

      expect(checkedFiles(directory, argument)).toEqual(["app/index.html.erb", "app/views/show.html.erb"])
    })
  })

  describe("Custom Rules from Project Root (issue #908)", () => {
    const { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } = require("fs")
    const { join } = require("path")
    const tempDir = "test/fixtures/custom-rules-test"

    function runLinterFromPath(filePath: string, ...args: string[]): { output: string, exitCode: number } {
      try {
        const { execSync } = require("child_process")

        const output = execSync(`bin/herb-lint ${filePath} ${args.join(" ")} --no-timing 2>&1`, {
          encoding: "utf-8",
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
        })

        return { output: output.trim(), exitCode: 0 }
      } catch (error: any) {
        const stderr = error.stderr ? error.stderr.toString().trim() : ""
        const stdout = error.stdout ? error.stdout.toString().trim() : ""
        const combined = (stdout + "\n" + stderr).trim()

        return { output: combined || stderr || stdout, exitCode: error.status }
      }
    }

    test("loads custom rules when linting a file in a nested directory", () => {
      try {
        mkdirSync(join(tempDir, ".herb/rules"), { recursive: true })
        mkdirSync(join(tempDir, "app/views/widgets"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, ".herb/rules/no-hello-world.mjs"), dedent`
          export default class NoHelloWorldRule {
            static ruleName = "no-hello-world"

            check(document, context) {
              const errors = []
              const source = document.source || ""

              if (source.includes("hello world")) {
                errors.push({
                  message: "Text contains 'hello world' which is not allowed",
                  location: {
                    start: { line: 1, column: 1 },
                    end: { line: 1, column: 22 }
                  }
                })
              }

              return errors
            }
          }
        `)

        const testFile = `<div>hello world</div>`
        writeFileSync(join(tempDir, "app/views/widgets/test.html.erb"), testFile)

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views/widgets/test.html.erb"))

        expect(output).toContain("Loaded 1 custom rule")
        expect(output).toContain("no-hello-world")
        expect(output).toContain("Text contains 'hello world' which is not allowed")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("can select a custom rule with --only", () => {
      try {
        mkdirSync(join(tempDir, ".herb/rules"), { recursive: true })
        mkdirSync(join(tempDir, "app/views/widgets"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, ".herb/rules/no-hello-world.mjs"), dedent`
          export default class NoHelloWorldRule {
            static ruleName = "no-hello-world"

            check(document, context) {
              const source = document.source || ""

              if (!source.includes("hello world")) return []

              return [{
                message: "Text contains 'hello world' which is not allowed",
                location: {
                  start: { line: 1, column: 1 },
                  end: { line: 1, column: 22 }
                }
              }]
            }
          }
        `)

        writeFileSync(join(tempDir, "app/views/widgets/test.html.erb"), `<DIV>hello world</DIV>\n`)

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views/widgets/test.html.erb"), "--simple", "--only", "no-hello-world")

        expect(output).toContain("Text contains 'hello world' which is not allowed")
        expect(output).not.toContain("html-tag-name-lowercase")
        expect(output).toContain("1 enabled | filtered by --only")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    function writeRule(directory: string, ruleName: string, word: string) {
      mkdirSync(join(directory, ".herb/rules"), { recursive: true })

      writeFileSync(join(directory, `.herb/rules/${ruleName}.mjs`), dedent`
        export default class Rule {
          static ruleName = "${ruleName}"

          check(document, context) {
            const source = document.source || ""

            if (!source.includes("${word}")) return []

            return [{
              message: "Text contains '${word}'",
              location: {
                start: { line: 1, column: 1 },
                end: { line: 1, column: 22 }
              }
            }]
          }
        }
      `)
    }

    function writeProjectWithSubdirectoryConfig() {
      mkdirSync(join(tempDir, "lint/strict"), { recursive: true })
      mkdirSync(join(tempDir, "app/views/widgets"), { recursive: true })

      const config = dedent`
        version: 0.11.0
        linter:
          enabled: true
      `

      writeFileSync(join(tempDir, ".herb.yml"), config)
      writeFileSync(join(tempDir, "lint/strict/.herb.yml"), config)
      writeRule(tempDir, "no-hello", "hello")
      writeRule(join(tempDir, "lint/strict"), "no-world", "world")
      writeFileSync(join(tempDir, "app/views/widgets/test.html.erb"), `<div>hello world</div>\n`)
    }

    test("loads custom rules next to the config file given with --config-file on top of the project root's", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        expect(output).toContain("Loaded 2 custom rules")
        expect(output).toContain("Text contains 'world'")
        expect(output).toContain("Text contains 'hello'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("loads custom rules next to the config file in parallel workers too", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        for (let index = 1; index <= 10; index++) {
          writeFileSync(join(tempDir, `app/views/widgets/test-${index}.html.erb`), `<div>hello world</div>\n`)
        }

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets"),
          "--simple",
          "--jobs",
          "2",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        expect(output.match(/Text contains 'world'/g)?.length).toBe(11)
        expect(output.match(/Text contains 'hello'/g)?.length).toBe(11)
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("prefers a custom rule next to the config file over a project root rule of the same name", () => {
      try {
        writeProjectWithSubdirectoryConfig()
        rmSync(join(tempDir, "lint/strict/.herb"), { recursive: true, force: true })
        writeRule(join(tempDir, "lint/strict"), "no-hello", "world")

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        expect(output).toContain("Loaded 1 custom rule")
        expect(output).toContain("Text contains 'world'")
        expect(output).not.toContain("Text contains 'hello'")
        expect(output.match(/Text contains 'world'/g)?.length).toBe(1)
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("loads custom rules next to the config file when --config-file names its folder", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--config-file",
          join(tempDir, "lint/strict")
        )

        expect(output).toContain("Text contains 'world'")
        expect(output).toContain("Text contains 'hello'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("accepts --only for a custom rule next to the config file", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--only",
          "no-world",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        expect(output).not.toContain("Unknown rule")
        expect(output).toContain("Text contains 'world'")
        expect(output).not.toContain("Text contains 'hello'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("disables failing custom rules from the project root and next to the config file with --disable-failing", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--disable-failing",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        const config = readFileSync(join(tempDir, "lint/strict/.herb.yml"), "utf-8")

        expect(output).toContain("no-hello")
        expect(output).toContain("no-world")
        expect(config).toMatch(/no-hello:\s+enabled: false/)
        expect(config).toMatch(/no-world:\s+enabled: false/)
        expect(exitCode).toBe(0)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("loads custom rules from the project root without --config-file", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views/widgets/test.html.erb"), "--simple")

        expect(output).toContain("Loaded 1 custom rule")
        expect(output).toContain("Text contains 'hello'")
        expect(output).not.toContain("Text contains 'world'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("loads custom rules from the project root when the --config-file folder has none", () => {
      try {
        writeProjectWithSubdirectoryConfig()
        rmSync(join(tempDir, "lint/strict/.herb"), { recursive: true, force: true })

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--config-file",
          join(tempDir, "lint/strict/.herb.yml")
        )

        expect(output).toContain("Loaded 1 custom rule")
        expect(output).toContain("Text contains 'hello'")
        expect(output).not.toContain("Text contains 'world'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("loads custom rules from the project root when --config-file names the root config", () => {
      try {
        writeProjectWithSubdirectoryConfig()

        const { output, exitCode } = runLinterFromPath(
          join(tempDir, "app/views/widgets/test.html.erb"),
          "--simple",
          "--config-file",
          join(tempDir, ".herb.yml")
        )

        expect(output).toContain("Text contains 'hello'")
        expect(output).not.toContain("Text contains 'world'")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("suggests a custom rule name for an unknown --only rule", () => {
      try {
        mkdirSync(join(tempDir, ".herb/rules"), { recursive: true })
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, ".herb/rules/no-hello-world.mjs"), dedent`
          export default class NoHelloWorldRule {
            static ruleName = "no-hello-world"

            check(document, context) {
              return []
            }
          }
        `)

        writeFileSync(join(tempDir, "app/views/test.html.erb"), "<div></div>\n")

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views/test.html.erb"), "--simple", "--only", "no-hello-wold")

        expect(output).toContain("Unknown rule no-hello-wold passed to --only")
        expect(output).toContain("Did you mean no-hello-world?")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("exits with an error when a custom rule uses the deprecated 'name' instance property", () => {
      try {
        mkdirSync(join(tempDir, ".herb/rules"), { recursive: true })
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, ".herb/rules/deprecated-rule.mjs"), dedent`
          export default class DeprecatedRule {
            name = "deprecated-rule"

            check(document, context) {
              return []
            }
          }
        `)

        writeFileSync(join(tempDir, "app/views/test.html.erb"), "<div></div>")

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views/test.html.erb"))

        expect(output).toContain("sets 'name' as an instance property")
        expect(output).toContain("static ruleName = \"deprecated-rule\"")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("exits with an error when a custom rule uses the deprecated 'name' instance property in parallel workers", () => {
      try {
        mkdirSync(join(tempDir, ".herb/rules"), { recursive: true })
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.12.0
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, ".herb/rules/deprecated-rule.mjs"), dedent`
          export default class DeprecatedRule {
            name = "deprecated-rule"

            check(document, context) {
              return []
            }
          }
        `)

        for (let index = 1; index <= 10; index++) {
          writeFileSync(join(tempDir, `app/views/test-${index}.html.erb`), "<div></div>")
        }

        const { output, exitCode } = runLinterFromPath(join(tempDir, "app/views"), "--jobs", "2")

        expect(output).toContain("sets 'name' as an instance property")
        expect(output).toContain("static ruleName = \"deprecated-rule\"")
        expect(exitCode).toBe(1)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })
  })

  describe("--upgrade", () => {
    const { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } = require("fs")
    const { join } = require("path")
    const tempDir = "test/fixtures/upgrade-test"

    function runUpgrade(projectPath: string): { output: string, exitCode: number } {
      try {
        const { execSync } = require("child_process")

        const output = execSync(`bin/herb-lint ${projectPath} --upgrade 2>&1`, {
          encoding: "utf-8",
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
        })

        return { output: output.trim(), exitCode: 0 }
      } catch (error: any) {
        const stderr = error.stderr ? error.stderr.toString().trim() : ""
        const stdout = error.stdout ? error.stdout.toString().trim() : ""
        const combined = (stdout + "\n" + stderr).trim()

        return { output: combined || stderr || stdout, exitCode: error.status }
      }
    }

    test("disables new rules that have offenses", () => {
      try {
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.9.2
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "app/views/file.html.erb"), `<unknowntag>content</unknowntag>\n`)

        const { output, exitCode } = runUpgrade(tempDir)

        expect(exitCode).toBe(0)
        expect(output).toContain("html-no-unknown-tag")
        expect(output).toContain("Disabled")

        const configContent = readFileSync(join(tempDir, ".herb.yml"), "utf-8")
        expect(configContent).toContain("html-no-unknown-tag")
        expect(configContent).toMatch(/html-no-unknown-tag[\s\S]*enabled:\s*false/)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("enables new rules that have no offenses", () => {
      try {
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.9.2
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "app/views/file.html.erb"), `<div>clean content</div>\n`)

        const { output, exitCode } = runUpgrade(tempDir)

        expect(exitCode).toBe(0)
        expect(output).toContain("Enabled")
        expect(output).toContain("no offenses found")
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("correctly splits rules when some have offenses and others do not", () => {
      try {
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.9.2
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "app/views/file.html.erb"), `<unknowntag>content</unknowntag>\n`)

        const { output, exitCode } = runUpgrade(tempDir)

        expect(exitCode).toBe(0)

        expect(output).toContain("Enabled")
        expect(output).toContain("no offenses found")
        expect(output).toContain("Disabled")

        const configContent = readFileSync(join(tempDir, ".herb.yml"), "utf-8")
        expect(configContent).toContain("html-no-unknown-tag")
        expect(configContent).toMatch(/html-no-unknown-tag[\s\S]*enabled:\s*false/)
        expect(configContent).not.toContain("a11y-no-accesskey-attribute")
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("disables new Action View rules that have offenses", () => {
      try {
        mkdirSync(join(tempDir, "app/views/items"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.10.4
          framework: actionview
          linter:
            enabled: true
        `)

        writeFileSync(join(tempDir, "app/views/items/index.html.erb"), dedent`
          <% @items.each do |item| %>
            <%= render "item", item: item %>
          <% end %>
        ` + "\n")

        writeFileSync(join(tempDir, "app/views/items/_item.html.erb"), `<p><%= item.name %></p>\n`)

        const { exitCode } = runUpgrade(tempDir)

        expect(exitCode).toBe(0)

        const configContent = readFileSync(join(tempDir, ".herb.yml"), "utf-8")
        expect(configContent).toMatch(/actionview-prefer-collection-render:\s*enabled:\s*false/)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })

    test("detects offenses from new rules with many files", () => {
      try {
        mkdirSync(join(tempDir, "app/views"), { recursive: true })

        writeFileSync(join(tempDir, ".herb.yml"), dedent`
          version: 0.9.2
          linter:
            enabled: true
        `)

        for (let index = 0; index < 11; index++) {
          writeFileSync(join(tempDir, `app/views/clean_${index}.html.erb`), `<div>clean</div>\n`)
        }

        writeFileSync(join(tempDir, "app/views/bad.html.erb"), `<unknowntag>content</unknowntag>\n`)

        const { output, exitCode } = runUpgrade(tempDir)

        expect(exitCode).toBe(0)
        expect(output).toContain("html-no-unknown-tag")
        expect(output).toContain("Disabled")

        const configContent = readFileSync(join(tempDir, ".herb.yml"), "utf-8")
        expect(configContent).toMatch(/html-no-unknown-tag[\s\S]*enabled:\s*false/)
      } finally {
        if (existsSync(tempDir)) {
          rmSync(tempDir, { recursive: true, force: true })
        }
      }
    })
  })

  describe("parallel linting", () => {
    test("emits JSON when the run is split across workers", () => {
      const { output, exitCode } = runLinter("parallel", "--jobs", "4", "--json")
      const result = JSON.parse(output)

      expect(result.completed).toBe(true)
      expect(result.message).toBeNull()
      expect(result.offenses).toHaveLength(12)
      expect(result.offenses[0].location.start).toEqual({ line: 2, column: 3 })
      expect(exitCode).toBe(0)
    })

    test("produces the same JSON with and without workers", () => {
      const parallel = JSON.parse(runLinter("parallel", "--jobs", "4", "--json").output)
      const serial = JSON.parse(runLinter("parallel", "--jobs", "1", "--json").output)

      const normalize = (result: any) => result.offenses.map((offense: any) => ({ ...offense, filename: offense.filename })).sort((a: any, b: any) => a.filename.localeCompare(b.filename))

      expect(normalize(parallel)).toEqual(normalize(serial))
    })
  })
})
