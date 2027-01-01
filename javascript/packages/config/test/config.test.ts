import dedent from "dedent"
import { describe, test, expect, beforeEach, afterEach, vi } from "vitest"
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from "fs"
import { join, sep } from "path"
import { tmpdir } from "os"

import { Config, resolveSeverity } from "../src/config.js"
import type { HerbConfigOptions, SeverityConfig } from "../src/config.js"

function createTestFile(dir: string, relativePath: string, content: string = "") {
  const fullPath = join(dir, relativePath)
  const dirPath = join(fullPath, "..")
  mkdirSync(dirPath, { recursive: true })
  writeFileSync(fullPath, content)
  return fullPath
}

describe("@herb-tools/config", () => {
  let testDir: string

  beforeEach(() => {
    testDir = join(tmpdir(), `herb-config-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    mkdirSync(testDir, { recursive: true })
  })

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true })
    }
  })

  describe("Config class", () => {
    test("is defined", () => {
      expect(Config).toBeDefined()
    })

    test("can be instantiated", () => {
      const config = new Config(testDir, { version: "0.12.0" })
      expect(config).toBeInstanceOf(Config)
    })

    test("sets correct config path", () => {
      const config = new Config(testDir, { version: "0.12.0" })
      expect(config.path).toBe(join(testDir, ".herb.yml"))
    })
  })

  describe("Config.configPathFromProjectPath", () => {
    test("returns correct path for project directory", () => {
      const configPath = Config.configPathFromProjectPath(testDir)
      expect(configPath).toBe(join(testDir, ".herb.yml"))
    })

    test("appends .herb.yml to any path (including explicit .herb.yml)", () => {
      const herbYmlPath = join(testDir, ".herb.yml")
      const configPath = Config.configPathFromProjectPath(herbYmlPath)

      expect(configPath).toBe(join(herbYmlPath, ".herb.yml"))
    })
  })

  describe("Config.exists", () => {
    test("returns false when config file does not exist", () => {
      expect(Config.exists(testDir)).toBe(false)
    })

    test("returns true when config file exists", () => {
      const configPath = join(testDir, ".herb.yml")
      writeFileSync(configPath, "version: 0.12.0\n")

      expect(Config.exists(testDir)).toBe(true)
    })

    test("handles explicit .herb.yml path", () => {
      const configPath = join(testDir, ".herb.yml")
      writeFileSync(configPath, "version: 0.12.0\n")

      expect(Config.exists(configPath)).toBe(true)
    })
  })

  describe("Config.readRawYaml", () => {
    test("reads raw YAML content from config file", () => {
      const configPath = join(testDir, ".herb.yml")
      const yamlContent = dedent`
        version: 0.12.0
        linter:
          enabled: true
          rules:
            html-tag-name-lowercase:
              enabled: false
      `
      writeFileSync(configPath, yamlContent)

      const rawYaml = Config.readRawYaml(testDir)
      expect(rawYaml).toBe(yamlContent)
    })

    test("handles explicit .herb.yml path", () => {
      const configPath = join(testDir, ".herb.yml")
      const yamlContent = "version: 0.12.0\n"
      writeFileSync(configPath, yamlContent)

      const rawYaml = Config.readRawYaml(configPath)
      expect(rawYaml).toBe(yamlContent)
    })
  })

  describe("Config.fromObject", () => {
    test("creates config from empty object", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config).toBeInstanceOf(Config)
      expect(config.config.version).toBeDefined()
    })

    test("creates config with linter settings", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          enabled: true,
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.config.linter?.enabled).toBe(true)
      expect(config.config.linter?.rules?.["html-tag-name-lowercase"]?.enabled).toBe(false)
    })

    test("creates config with formatter settings", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: true,
          indentWidth: 4,
          maxLineLength: 120
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.config.formatter?.enabled).toBe(true)
      expect(config.config.formatter?.indentWidth).toBe(4)
      expect(config.config.formatter?.maxLineLength).toBe(120)
    })

    test("creates config with formatter indentStyle", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          indentStyle: "tab"
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.config.formatter?.indentStyle).toBe("tab")
    })

    test("uses custom version when provided", () => {
      const config = Config.fromObject({}, { projectPath: testDir, version: "1.0.0" })

      expect(config.config.version).toBe("1.0.0")
    })

    test("keeps the framework when rebuilt from options", () => {
      const config = Config.fromObject({ framework: "actionview" }, { projectPath: testDir })
      const rebuilt = Config.fromObject(config.options, { projectPath: testDir })

      expect(rebuilt.framework).toBe("actionview")
    })
  })

  describe("Config.createConfigYamlString", () => {
    test("creates YAML string from config mutation", () => {
      const mutation: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }

      const yamlString = Config.createConfigYamlString(mutation)

      expect(yamlString).toContain("version:")
      expect(yamlString).toContain("linter:")
      expect(yamlString).toContain("rules:")
      expect(yamlString).toContain("html-tag-name-lowercase:")
      expect(yamlString).toContain("enabled: false")
    })

    test("creates YAML string with formatter config", () => {
      const mutation: HerbConfigOptions = {
        formatter: {
          enabled: true,
          indentWidth: 4
        }
      }

      const yamlString = Config.createConfigYamlString(mutation)

      expect(yamlString).toContain("formatter:")
      expect(yamlString).toContain("enabled: true")
      expect(yamlString).toContain("indentWidth: 4")
    })
  })

  describe("Config.applyMutationToYamlString", () => {
    test("applies mutation to existing YAML", () => {
      const existingYaml = dedent`
        version: 0.12.0
        linter:
          enabled: true
      `

      const mutation: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }

      const updatedYaml = Config.applyMutationToYamlString(existingYaml, mutation)

      expect(updatedYaml).toContain("version: 0.12.0")
      expect(updatedYaml).toContain("enabled: true")
      expect(updatedYaml).toContain("html-tag-name-lowercase:")
      expect(updatedYaml).toContain("enabled: false")
    })

    test("merges rules without overwriting existing rules", () => {
      const existingYaml = dedent`
        version: 0.12.0
        linter:
          rules:
            html-img-require-alt:
              enabled: false
      `

      const mutation: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }

      const updatedYaml = Config.applyMutationToYamlString(existingYaml, mutation)

      expect(updatedYaml).toContain("html-img-require-alt:")
      expect(updatedYaml).toContain("html-tag-name-lowercase:")
    })

    test("updates existing rule configuration", () => {
      const existingYaml = dedent`
        version: 0.12.0
        linter:
          rules:
            html-tag-name-lowercase:
              enabled: true
              severity: error
      `

      const mutation: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }

      const updatedYaml = Config.applyMutationToYamlString(existingYaml, mutation)

      expect(updatedYaml).toContain("html-tag-name-lowercase:")
      expect(updatedYaml).toContain("enabled: false")
      expect(updatedYaml).toContain("severity: error")
    })
  })

  describe("Config instance methods", () => {
    test("toJSON returns JSON string of config", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          enabled: true
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      const jsonString = config.toJSON()

      expect(typeof jsonString).toBe("string")
      const parsed = JSON.parse(jsonString)
      expect(parsed).toHaveProperty("version")
      expect(parsed).toHaveProperty("linter")
      expect(parsed.linter).toHaveProperty("enabled", true)
    })

    test("parserOptions is empty without a parser section", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.parserOptions).toEqual({})
    })

    test("parserOptions includes the configured ruby_version", () => {
      const config = Config.fromObject({ parser: { ruby_version: "3.4", erb_openers: ["graphql"] } }, { projectPath: testDir })

      expect(config.parserOptions).toEqual({ erb_openers: ["graphql"], ruby_version: "3.4" })
    })

    test("parserOptions accepts an unquoted ruby_version", async () => {
      const versions = []

      for (const version of ["3.4", "4.0", "4", "3.4.2"]) {
        createTestFile(testDir, ".herb.yml", `parser:\n  ruby_version: ${version}\n`)

        const config = await Config.load(testDir, { silent: true })
        versions.push(config.parserOptions.ruby_version)
      }

      expect(versions).toEqual(["3.4", "4.0", "4.0", "3.4.2"])
    })

    test("validateConfigText accepts a string or a number as ruby_version", async () => {
      expect(await Config.validateConfigText("parser:\n  ruby_version: 3.4\n")).toEqual([])

      const errors = await Config.validateConfigText("parser:\n  ruby_version: true\n")

      expect(errors.map(error => [error.path, error.message])).toEqual([
        [["parser", "ruby_version"], 'Invalid input: expected a Ruby version such as "3.4"']
      ])
    })

    test("getConfiguredSeverity returns default severity when not configured", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      const severity = config.getConfiguredSeverity("some-rule", "warning")

      expect(severity).toBe("warning")
    })

    test("getConfiguredSeverity returns configured severity", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              severity: "error"
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const severity = config.getConfiguredSeverity("html-tag-name-lowercase", "warning")

      expect(severity).toBe("error")
    })

    test("applySeverityOverrides applies configured severities to offenses", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "rule-1": { severity: "error" },
            "rule-2": { severity: "hint" }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      const offenses = [
        { rule: "rule-1", severity: "warning" as const, message: "test" },
        { rule: "rule-2", severity: "warning" as const, message: "test" },
        { rule: "rule-3", severity: "warning" as const, message: "test" }
      ]

      const updated = config.applySeverityOverrides(offenses)

      expect(updated[0].severity).toBe("error")
      expect(updated[1].severity).toBe("hint")
      expect(updated[2].severity).toBe("warning")
    })

    test("resolveSeverity returns the string directly for plain severity", () => {
      expect(resolveSeverity("error", "cli")).toBe("error")
      expect(resolveSeverity("warning", "editor")).toBe("warning")
      expect(resolveSeverity("hint", "cli")).toBe("hint")
      expect(resolveSeverity("info", "editor")).toBe("info")
    })

    test("resolveSeverity returns the mode-specific severity for object severity", () => {
      const severity: SeverityConfig = { editor: "hint", cli: "error" }

      expect(resolveSeverity(severity, "cli")).toBe("error")
      expect(resolveSeverity(severity, "editor")).toBe("hint")
    })

    test("getConfiguredSeverity resolves object severity with mode", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "debug-rule": {
              severity: { editor: "hint", cli: "error" }
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.getConfiguredSeverity("debug-rule", "warning", "cli")).toBe("error")
      expect(config.getConfiguredSeverity("debug-rule", "warning", "editor")).toBe("hint")
    })

    test("getConfiguredSeverity falls back to default severity when rule has no severity config", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.getConfiguredSeverity("some-rule", "warning", "cli")).toBe("warning")
      expect(config.getConfiguredSeverity("some-rule", "warning", "editor")).toBe("warning")
    })

    test("applySeverityOverrides resolves object severity with mode", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "debug-rule": { severity: { editor: "hint", cli: "error" } },
            "plain-rule": { severity: "warning" }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      const offenses = [
        { rule: "debug-rule", severity: "info" as const, message: "test" },
        { rule: "plain-rule", severity: "info" as const, message: "test" },
        { rule: "unconfigured-rule", severity: "info" as const, message: "test" }
      ]

      const updatedForCli = config.applySeverityOverrides(offenses, "cli")

      expect(updatedForCli[0].severity).toBe("error")
      expect(updatedForCli[1].severity).toBe("warning")
      expect(updatedForCli[2].severity).toBe("info")

      const updatedForEditor = config.applySeverityOverrides(offenses, "editor")

      expect(updatedForEditor[0].severity).toBe("hint")
      expect(updatedForEditor[1].severity).toBe("warning")
      expect(updatedForEditor[2].severity).toBe("info")
    })

    test("Config.fromObject accepts object severity in rule config", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "some-rule": {
              enabled: true,
              severity: { editor: "hint", cli: "error" }
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.linter?.rules?.["some-rule"]?.severity).toEqual({ editor: "hint", cli: "error" })
    })

    test("isLinterEnabled returns true when linter is enabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          enabled: true
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isLinterEnabled).toBe(true)
    })

    test("isLinterEnabled returns false when linter is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          enabled: false
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isLinterEnabled).toBe(false)
    })

    test("isLinterEnabled returns true by default", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isLinterEnabled).toBe(true)
    })

    test("isFormatterEnabled returns true when formatter is enabled", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: true
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isFormatterEnabled).toBe(true)
    })

    test("isFormatterEnabled returns false when formatter is disabled", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: false
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isFormatterEnabled).toBe(false)
    })

    test("isFormatterEnabled returns false by default", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isFormatterEnabled).toBe(false)
    })

    test("isRuleDisabled returns true when rule is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(true)
    })

    test("isRuleDisabled returns false when rule is enabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: true }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(false)
    })

    test("isRuleDisabled returns false when rule is not configured", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(false)
    })

    test("isRuleEnabled returns false when rule is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabled("html-tag-name-lowercase")).toBe(false)
    })

    test("isRuleEnabled returns true when rule is enabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: true }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabled("html-tag-name-lowercase")).toBe(true)
    })

    test("isRuleEnabled returns true when rule is not configured", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isRuleEnabled("html-tag-name-lowercase")).toBe(true)
    })

    test("defaultRuleEnabled returns undefined when 'all' is not configured", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.defaultRuleEnabled).toBeUndefined()
    })

    test("defaultRuleEnabled returns the 'all' pseudo rule setting", () => {
      const disabled = Config.fromObject({ linter: { rules: { all: { enabled: false } } } }, { projectPath: testDir })
      const enabled = Config.fromObject({ linter: { rules: { all: { enabled: true } } } }, { projectPath: testDir })

      expect(disabled.defaultRuleEnabled).toBe(false)
      expect(enabled.defaultRuleEnabled).toBe(true)
    })

    test("isRuleDisabled returns true for unconfigured rules when 'all' is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(true)
    })

    test("isRuleDisabled returns false for rules re-enabled over a disabled 'all'", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: false },
            "html-img-require-alt": { enabled: true }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-img-require-alt")).toBe(false)
      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(true)
    })

    test("isRuleDisabled returns false for rules configured without 'enabled' when 'all' is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: false },
            "html-img-require-alt": { severity: "warning" }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-img-require-alt")).toBe(false)
    })

    test("isRuleDisabled returns false for unconfigured rules when 'all' is enabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: true }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(false)
    })

    test("isRuleDisabled still honors explicit disables when 'all' is enabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: true },
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(true)
    })

    test("isRuleEnabledForPath returns false for unconfigured rules when 'all' is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            all: { enabled: false },
            "html-img-require-alt": { enabled: true }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-img-require-alt", "app/views/home/index.html.erb")).toBe(true)
    })

    test("isLinterEnabledForPath returns true when no exclude patterns", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isLinterEnabledForPath("app/views/home/index.html.erb")).toBe(true)
    })

    test("isLinterEnabledForPath returns false when path matches exclude pattern", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["vendor/**/*"]
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isLinterEnabledForPath("vendor/bundle/some_gem/file.html.erb")).toBe(false)
    })

    test("isLinterEnabledForPath returns true when path does not match exclude pattern", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["vendor/**/*"]
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isLinterEnabledForPath("app/views/home/index.html.erb")).toBe(true)
    })

    test("isLinterEnabledForPath returns false when linter is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          enabled: false
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isLinterEnabledForPath("app/views/home/index.html.erb")).toBe(false)
    })

    test("isFormatterEnabledForPath returns true when no exclude patterns", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: true
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isFormatterEnabledForPath("app/views/home/index.html.erb")).toBe(true)
    })

    test("isFormatterEnabledForPath returns false when path matches exclude pattern", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: true,
          exclude: ["test/**/*"]
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isFormatterEnabledForPath("test/fixtures/sample.html.erb")).toBe(false)
    })

    test("isFormatterEnabledForPath returns false when formatter is disabled", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: false
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isFormatterEnabledForPath("app/views/home/index.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath returns true when no exclude patterns", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
    })

    test("isRuleEnabledForPath returns false when linter is disabled for path", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["vendor/**/*"]
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "vendor/bundle/file.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath returns false when rule is disabled", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath returns false when path matches rule-specific exclude", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              exclude: ["app/views/legacy/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/legacy/old.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath returns true when path does not match rule-specific exclude", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              exclude: ["app/views/legacy/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
    })

    test("isRuleEnabledForPath matches default excludes against the project-relative path", () => {
      const projectPath = join(tmpdir(), ".worktrees", "project")
      const config = Config.fromObject({}, { projectPath })
      const options = { defaultExclude: ["**/views/**/*_mailer/**/*"] }

      expect(config.isRuleEnabledForPath("html-no-self-closing", join(projectPath, "app", "views", "user_mailer", "welcome.html.erb"), options)).toBe(false)
      expect(config.isRuleEnabledForPath("html-no-self-closing", "app/views/user_mailer/welcome.html.erb", options)).toBe(false)
      expect(config.isRuleEnabledForPath("html-no-self-closing", join(projectPath, "app", "views", "home", "index.html.erb"), options)).toBe(true)
    })

    test("isRuleEnabledForPath matches absolute paths written with forward slashes", () => {
      const projectPath = join(tmpdir(), ".worktrees", "project")
      const config = Config.fromObject({}, { projectPath })
      const filePath = join(projectPath, "app", "views", "user_mailer", "welcome.html.erb").split(sep).join("/")

      expect(config.isRuleEnabledForPath("html-no-self-closing", filePath, { defaultExclude: ["**/views/**/*_mailer/**/*"] })).toBe(false)
    })

    test("isRuleEnabledForPath ignores default excludes above the project path", () => {
      const projectPath = join(tmpdir(), "views", "billing_mailer", "project")
      const config = Config.fromObject({}, { projectPath })

      expect(config.isRuleEnabledForPath("html-no-self-closing", join(projectPath, "app", "views", "home", "index.html.erb"), { defaultExclude: ["**/views/**/*_mailer/**/*"] })).toBe(true)
    })

    test("isRuleEnabledForPath matches default excludes across dot directories for paths outside the project", () => {
      const config = Config.fromObject({}, { projectPath: join(tmpdir(), "project") })
      const filePath = join(tmpdir(), ".dotted", "other", "app", "views", "user_mailer", "welcome.html.erb")

      expect(config.isRuleEnabledForPath("html-no-self-closing", filePath, { defaultExclude: ["**/views/**/*_mailer/**/*"] })).toBe(false)
    })

    test("isRuleEnabledForPath skips default excludes when the rule configures its own exclude", () => {
      const projectPath = join(tmpdir(), ".worktrees", "project")
      const config = Config.fromObject({
        linter: {
          rules: {
            "html-no-self-closing": {
              exclude: ["app/views/legacy/**/*"]
            }
          }
        }
      }, { projectPath })
      const options = { defaultExclude: ["**/views/**/*_mailer/**/*"] }

      expect(config.isRuleEnabledForPath("html-no-self-closing", join(projectPath, "app", "views", "user_mailer", "welcome.html.erb"), options)).toBe(true)
      expect(config.isRuleEnabledForPath("html-no-self-closing", join(projectPath, "app", "views", "legacy", "old.html.erb"), options)).toBe(false)
    })

    test("isRuleEnabledForPath runs an explicitly selected rule whatever its enabled state", () => {
      const config = Config.fromObject({
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: false
            }
          }
        }
      }, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb", { explicitlySelected: true })).toBe(true)
    })

    test("isRuleEnabledForPath keeps the path patterns of an explicitly selected rule", () => {
      const config = Config.fromObject({
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: false,
              exclude: ["app/views/legacy/**/*"]
            },
            "html-no-self-closing": {
              enabled: false,
              only: ["app/views/**/*"]
            }
          }
        }
      }, { projectPath: testDir })
      const options = { explicitlySelected: true, defaultExclude: ["**/views/**/*_mailer/**/*"] }

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/legacy/old.html.erb", options)).toBe(false)
      expect(config.isRuleEnabledForPath("html-no-self-closing", "lib/templates/email.html.erb", options)).toBe(false)
      expect(config.isRuleEnabledForPath("html-no-self-closing", "app/views/user_mailer/welcome.html.erb", options)).toBe(false)
      expect(config.isRuleEnabledForPath("html-no-self-closing", "app/views/home/index.html.erb", options)).toBe(true)
    })

    test("isRuleEnabledForPath skips linter excludes for an explicitly selected rule", () => {
      const config = Config.fromObject({
        linter: {
          exclude: ["app/views/generated/**/*"]
        }
      }, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/generated/page.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/generated/page.html.erb", { explicitlySelected: true })).toBe(true)
    })

    test("isRuleEnabledForPath returns true when path matches rule-specific only", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              only: ["app/views/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
    })

    test("isRuleEnabledForPath returns false when path does not match rule-specific only", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              only: ["app/views/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "lib/templates/email.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath respects both only and exclude patterns", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              only: ["app/views/**/*"],
              exclude: ["app/views/legacy/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/legacy/old.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "lib/templates/email.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath returns true when path matches rule-specific include", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              include: ["app/components/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/components/button.html.erb")).toBe(true)
    })

    test("isRuleEnabledForPath returns false when path does not match rule-specific include", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              include: ["app/components/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath respects include and exclude patterns", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              include: ["app/components/**/*"],
              exclude: ["app/components/legacy/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/components/button.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/components/legacy/old.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath only overrides include patterns", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              include: ["app/components/**/*"],
              only: ["app/views/**/*"],
              exclude: ["app/views/legacy/**/*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/components/button.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/legacy/old.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath rule.exclude is additive with linter.exclude", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["vendor/**/*"],
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              exclude: ["legacy/**/*"]
            }
          }
        }
      }
      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "vendor/bundle/file.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "legacy/old.html.erb")).toBe(false)
    })

    test("full exclude inheritance chain: defaults + files + linter + rule", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          exclude: ["public/**/*"]
        },
        linter: {
          exclude: ["legacy/**/*"],
          rules: {
            "html-tag-name-lowercase": {
              enabled: true,
              exclude: ["generated/**/*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/home/index.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "node_modules/pkg/file.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "public/assets/file.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "legacy/old.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "generated/output.html.erb")).toBe(false)
    })

    test("a more specific files.include overrides a default exclude", () => {
      const config = new Config("/project", {
        files: {
          include: ["**/*.html.erb", "vendor/keep/**/*.html.erb"],
          exclude: ["vendor/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("vendor/keep/kept.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("vendor/skip/skipped.html.erb", "linter")).toBe(false)
    })

    test("files.include naming a default-excluded directory opts the whole tree back in", () => {
      const config = new Config("/project", {
        files: {
          include: ["**/*.html.erb", "vendor/**/*.html.erb"],
          exclude: ["vendor/**/*", "node_modules/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("vendor/gems/primer/button.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("node_modules/pkg/dep.html.erb", "linter")).toBe(false)
    })

    test("a broad files.include does not override excludes", () => {
      const config = new Config("/project", {
        files: {
          include: ["**/*.html.erb"],
          exclude: ["vendor/**/*", "node_modules/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("app/views/index.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("vendor/bundle/gem.html.erb", "linter")).toBe(false)
      expect(config.isEnabledForPath("node_modules/pkg/dep.html.erb", "linter")).toBe(false)
    })

    test("files.include does not override a more specific exclude", () => {
      const config = new Config("/project", {
        files: {
          include: ["app/views/**/*.html.erb"],
          exclude: ["app/views/legacy/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("app/views/index.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("app/views/legacy/old.html.erb", "linter")).toBe(false)
    })

    test("files.include does not override an exclude that is not directory scoped", () => {
      const config = new Config("/project", {
        files: {
          include: ["app/views/**/*.html.erb"],
          exclude: ["**/*.generated.html.erb"]
        }
      } as any)

      expect(config.isEnabledForPath("app/views/index.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("app/views/index.generated.html.erb", "linter")).toBe(false)
    })

    test("files.include must override every matching exclude to win", () => {
      const config = new Config("/project", {
        files: {
          include: ["vendor/keep/**/*.html.erb"],
          exclude: ["vendor/**/*"]
        },
        linter: {
          exclude: ["vendor/keep/legacy/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("vendor/keep/kept.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("vendor/keep/legacy/old.html.erb", "linter")).toBe(false)
    })

    test("a more specific linter.include overrides a files.exclude", () => {
      const config = new Config("/project", {
        files: {
          exclude: ["vendor/**/*"]
        },
        linter: {
          include: ["vendor/special/**/*"]
        }
      } as any)

      expect(config.isEnabledForPath("vendor/special/file.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("vendor/bundle/file.html.erb", "linter")).toBe(false)
      expect(config.isEnabledForPath("vendor/special/file.html.erb", "formatter")).toBe(false)
    })

    test("rule.include can override parent-level excludes", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          exclude: ["public/**/*"]
        },
        linter: {
          exclude: ["legacy/**/*"],
          rules: {
            "html-tag-name-lowercase": {
              include: ["legacy/**/*", "public/**/*", "node_modules/**/*"],
              exclude: ["generated/**/*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "legacy/index.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "public/page.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "node_modules/pkg/file.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "generated/output.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/index.html.erb")).toBe(false)
    })

    test("isRuleEnabledForPath normalizes absolute file paths against projectPath", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              exclude: ["app/views/layouts/jasmine.*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/views/layouts/jasmine.html.erb")).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/views/layouts/jasmine.html.erb`)).toBe(false)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/views/home/index.html.erb`)).toBe(true)
    })

    test("isRuleEnabledForPath normalizes absolute file paths for include patterns", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              include: ["app/components/**/*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", "app/components/button.html.erb")).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/components/button.html.erb`)).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/views/home/index.html.erb`)).toBe(false)
    })

    test("isRuleEnabledForPath normalizes absolute file paths for only patterns", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          rules: {
            "html-tag-name-lowercase": {
              only: ["app/views/**/*"]
            }
          }
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/views/home/index.html.erb`)).toBe(true)
      expect(config.isRuleEnabledForPath("html-tag-name-lowercase", `${testDir}/app/components/button.html.erb`)).toBe(false)
    })

    test("linter.exclude combines with files.exclude for file discovery", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          exclude: ["public/**/*"]
        },
        linter: {
          exclude: ["legacy/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const linterFiles = config.getFilesConfigForTool("linter")

      expect(linterFiles.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "public/**/*",
        "legacy/**/*"
      ])
    })

    test("isEnabledForPath works for linter tool", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["legacy/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isEnabledForPath("app/views/home/index.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("legacy/old.html.erb", "linter")).toBe(false)
    })

    test("isEnabledForPath respects defaults and files.exclude", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          exclude: ["public/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isEnabledForPath("app/views/home/index.html.erb", "linter")).toBe(true)
      expect(config.isEnabledForPath("node_modules/pkg/file.html.erb", "linter")).toBe(false)
      expect(config.isEnabledForPath("vendor/bundle/file.html.erb", "linter")).toBe(false)
      expect(config.isEnabledForPath("public/assets/file.html.erb", "linter")).toBe(false)
    })

    test("isEnabledForPath works for formatter tool", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          enabled: true,
          exclude: ["test/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.isEnabledForPath("app/views/home/index.html.erb", "formatter")).toBe(true)
      expect(config.isEnabledForPath("test/fixtures/sample.html.erb", "formatter")).toBe(false)
    })

    test("getFilesConfigForTool returns default patterns when no config", () => {
      const config = Config.fromObject({}, { projectPath: testDir })
      const linterFiles = config.getFilesConfigForTool("linter")

      expect(linterFiles.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb'
      ])
    })

    test("getFilesConfigForTool combines tool-specific with defaults", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          include: ["**/*.xml.erb"],
          exclude: ["legacy/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const linterFiles = config.getFilesConfigForTool("linter")

      expect(linterFiles.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml.erb'
      ])

      expect(linterFiles.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "legacy/**/*"
      ])
    })

    test("getFilesConfigForTool combines top-level with defaults", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          include: ["**/*.xml"],
          exclude: ["public/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const linterFiles = config.getFilesConfigForTool("linter")

      expect(linterFiles.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml'
      ])

      expect(linterFiles.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "public/**/*"
      ])
    })

    test("exclude patterns that duplicate defaults result in duplicates", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          exclude: ["vendor/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const linterFiles = config.getFilesConfigForTool("linter")

      expect(linterFiles.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "vendor/**/*"
      ])
    })

    test("getFilesConfigForTool combines all levels (default + top + tool)", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          include: ["**/*.xml"],
          exclude: ["public/**/*"]
        },
        formatter: {
          include: ["**/*.custom.erb"],
          exclude: ["test/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const formatterFiles = config.getFilesConfigForTool("formatter")

      expect(formatterFiles.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml',
        '**/*.custom.erb'
      ])

      expect(formatterFiles.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "public/**/*",
        "test/**/*"
      ])
    })

    test("filesConfigForLinter adds to defaults", () => {
      const configOptions: HerbConfigOptions = {
        linter: {
          include: ["**/*.xml.erb"],
          exclude: ["legacy/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.filesConfigForLinter.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml.erb'
      ])

      expect(config.filesConfigForLinter.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "legacy/**/*"
      ])
    })

    test("filesConfigForFormatter adds to defaults", () => {
      const configOptions: HerbConfigOptions = {
        formatter: {
          include: ["**/*.custom.erb"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.filesConfigForFormatter.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.custom.erb'
      ])
    })

    test("filesConfigForLinter uses default patterns when none specified", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.filesConfigForLinter.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb'
      ])
    })

    test("filesConfigForFormatter combines with top-level", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          include: ["**/*.custom.erb"],
          exclude: ["custom-exclude/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.filesConfigForFormatter.include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.custom.erb'
      ])

      expect(config.filesConfigForFormatter.exclude).toEqual([
        "coverage/**/*",
        "log/**/*",
        "node_modules/**/*",
        "storage/**/*",
        "tmp/**/*",
        "vendor/**/*",
        "custom-exclude/**/*"
      ])
    })

    test("getFilesConfigForTool combines at all levels", () => {
      const configOptions: HerbConfigOptions = {
        files: {
          include: ["**/*.xml"]
        },
        linter: {
          include: ["**/*.custom.erb"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })

      expect(config.getFilesConfigForTool("linter").include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml',
        '**/*.custom.erb'
      ])

      expect(config.getFilesConfigForTool("formatter").include).toEqual([
        '**/*.herb',
        '**/*.html.erb',
        '**/*.html.herb',
        '**/*.html',
        '**/*.html+*.erb',
        '**/*.rhtml',
        '**/*.turbo_stream.erb',
        '**/*.xml'
      ])
    })

    test("findFilesForTool uses defaults", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      const file2 = createTestFile(testDir, "app/views/posts/show.html.erb")
      createTestFile(testDir, "app/views/layout.xml")

      const config = Config.fromObject({}, { projectPath: testDir })
      const files = await config.findFilesForTool("linter", testDir)

      expect(files.sort()).toEqual([file1, file2].sort())
    })

    test("findFilesForTool excludes patterns", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      createTestFile(testDir, "vendor/bundle/gem/file.html.erb")

      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["vendor/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const files = await config.findFilesForTool("linter", testDir)

      expect(files).toEqual([file1])
    })

    test("findFilesForTool adds custom patterns to defaults", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      const file2 = createTestFile(testDir, "app/views/posts/show.xml.erb")

      const configOptions: HerbConfigOptions = {
        formatter: {
          include: ["**/*.xml.erb"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const files = await config.findFilesForTool("formatter", testDir)

      expect(files.sort()).toEqual([file1, file2].sort())
    })

    test("findFilesForTool walks into a directory a specific include opts back in", async () => {
      const kept = createTestFile(testDir, "vendor/keep/kept.html.erb")
      createTestFile(testDir, "vendor/skip/skipped.html.erb")
      createTestFile(testDir, "node_modules/pkg/dep.html.erb")

      const config = Config.fromObject({
        files: { include: ["vendor/keep/**/*.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("linter", testDir)

      expect(files).toEqual([kept])
    })

    test("findFilesForTool resolves the override against the search directory", async () => {
      const kept = createTestFile(testDir, "vendor/keep/kept.html.erb")
      createTestFile(testDir, "vendor/skip/skipped.html.erb")

      const config = Config.fromObject({
        files: { include: ["vendor/keep/**/*.html.erb"] }
      } as HerbConfigOptions, { projectPath: "/somewhere/else" })

      const files = await config.findFilesForTool("linter", testDir)

      expect(files).toEqual([kept])
    })

    test("findFilesForTool keeps pruning defaults for a broad include", async () => {
      const kept = createTestFile(testDir, "app/views/index.html.erb")
      createTestFile(testDir, "vendor/bundle/gem.html.erb")
      createTestFile(testDir, "node_modules/pkg/dep.html.erb")

      const config = Config.fromObject({
        files: { include: ["**/*.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("linter", testDir)

      expect(files).toEqual([kept])
    })

    test("findFilesForLinter finds linter files", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      const file2 = createTestFile(testDir, "app/views/posts/show.html.erb")

      const config = Config.fromObject({}, { projectPath: testDir })
      const files = await config.findFilesForLinter(testDir)

      expect(files.sort()).toEqual([file1, file2].sort())
    })

    test("findFilesForFormatter finds formatter files", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      createTestFile(testDir, "app/views/home/other.xml")

      const config = Config.fromObject({}, { projectPath: testDir })
      const files = await config.findFilesForFormatter(testDir)

      expect(files).toEqual([file1])
    })

    test("findFilesForTool can exclude defaults", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      createTestFile(testDir, "app/views/posts/show.html.erb")

      const configOptions: HerbConfigOptions = {
        linter: {
          exclude: ["app/views/posts/**/*"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const files = await config.findFilesForTool("linter", testDir)

      expect(files).toEqual([file1])
    })

    test("findFilesForTool combines all include patterns", async () => {
      const file1 = createTestFile(testDir, "app/views/home/index.html.erb")
      const file2 = createTestFile(testDir, "app/views/posts/show.xml.erb")
      createTestFile(testDir, "config/routes.rb")

      const configOptions: HerbConfigOptions = {
        linter: {
          include: ["**/*.xml.erb"]
        }
      }

      const config = Config.fromObject(configOptions, { projectPath: testDir })
      const files = await config.findFilesForTool("linter", testDir)

      expect(files.sort()).toEqual([file1, file2].sort())
    })

    test("findFilesForTool matches exclude patterns against the project from a subdirectory", async () => {
      createTestFile(testDir, "mail/notice.html.erb")
      const other = createTestFile(testDir, "mail/other.html.erb")

      const config = Config.fromObject({
        formatter: { exclude: ["mail/notice.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("formatter", join(testDir, "mail"))

      expect(files).toEqual([other])
    })

    test("findFilesForTool doesn't apply an exclude pattern for the project root to a subdirectory", async () => {
      const notice = createTestFile(testDir, "mail/notice.html.erb")
      const other = createTestFile(testDir, "mail/other.html.erb")

      const config = Config.fromObject({
        formatter: { exclude: ["notice.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("formatter", join(testDir, "mail"))

      expect(files).toEqual([notice, other])
    })

    test("findFilesForTool matches include patterns against the project from a subdirectory", async () => {
      const text = createTestFile(testDir, "mail/texts/welcome.text.erb")
      createTestFile(testDir, "mail/texts/nested/goodbye.text.erb")
      createTestFile(testDir, "mail/welcome.text.erb")

      const config = Config.fromObject({
        files: { include: ["mail/texts/*.text.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("linter", join(testDir, "mail"))

      expect(files).toEqual([text])
    })

    test("findFilesForTool applies negated include patterns from a subdirectory", async () => {
      createTestFile(testDir, "mail/generated.html.erb")
      createTestFile(testDir, "mail/skipped.html.erb")
      const other = createTestFile(testDir, "mail/other.html.erb")

      const config = Config.fromObject({
        files: { include: ["!*/generated.html.erb", "!mail/skipped.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("linter", join(testDir, "mail"))

      expect(files).toEqual([other])
    })

    test("findFilesForTool applies the default exclude patterns to a subdirectory", async () => {
      createTestFile(testDir, "mail/node_modules/pkg/dep.html.erb")
      const other = createTestFile(testDir, "mail/other.html.erb")

      const config = Config.fromObject({}, { projectPath: testDir })
      const files = await config.findFilesForTool("linter", join(testDir, "mail"))

      expect(files).toEqual([other])
    })

    test("findFilesForTool leaves out the files of a directory excluded by name", async () => {
      createTestFile(testDir, "mail/notice.html.erb")
      createTestFile(testDir, "views/mailers/welcome.html.erb")
      const index = createTestFile(testDir, "views/index.html.erb")

      const config = Config.fromObject({
        linter: { exclude: ["mail", "**/mail*"] }
      } as HerbConfigOptions, { projectPath: testDir })

      expect(await config.findFilesForTool("linter", testDir)).toEqual([index])
      expect(await config.findFilesForTool("linter", join(testDir, "views"))).toEqual([index])
    })

    test("findFilesForTool finds nothing for an include pattern that points elsewhere", async () => {
      createTestFile(testDir, "mail/welcome.text.erb")

      const config = Config.fromObject({
        linter: { include: ["app/views/**/*.text.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.findFilesForTool("linter", join(testDir, "mail"))

      expect(files).toEqual([])
    })

    test("globFilesForTool matches exclude patterns against the project", async () => {
      createTestFile(testDir, "mail/notice.html.erb")
      createTestFile(testDir, "mail/other.html.erb")
      createTestFile(testDir, "mail/node_modules/pkg/dep.html.erb")

      const config = Config.fromObject({
        formatter: { exclude: ["mail/notice.html.erb"] }
      } as HerbConfigOptions, { projectPath: testDir })

      const files = await config.globFilesForTool("formatter", "**/*.html.erb", join(testDir, "mail"))

      expect(files).toEqual(["other.html.erb"])
    })

    test("isPathExcludedForTool matches against the project whether or not the tool is enabled", () => {
      const config = Config.fromObject({
        formatter: { enabled: false, exclude: ["mail/notice.html.erb", "vendor"] }
      } as HerbConfigOptions, { projectPath: testDir })

      expect([
        config.isPathExcludedForTool(join(testDir, "mail/notice.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(testDir, "mail/other.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(testDir, "vendor/gem/file.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(testDir, "mail/node_modules/dep.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(testDir, "mail/node_modules/dep.html.erb"), "formatter", join(testDir, "mail")),
      ]).toEqual([true, false, true, false, true])
    })

    test("findFilesForTool finds the same files from a subdirectory as from the project root", async () => {
      createTestFile(testDir, "mail/welcome.text.erb")
      createTestFile(testDir, "mail/mail/nested.text.erb")
      createTestFile(testDir, "mail/mail/nested.xml.erb")
      createTestFile(testDir, "mail/skipped/notice.html.erb")
      createTestFile(testDir, "mail/notice.html.erb")
      createTestFile(testDir, "mail/mailer.text.erb")

      const includes = [
        ["mail"],
        ["ma*"],
        ["./**/*.text.erb"],
        ["mail/"],
        ["@(mail|other)/**/*.text.erb"],
        ["**/mail/*.text.erb"],
        [join(testDir, "mail/*.text.erb")],
        ["**/*.html.erb", "!mail/skipped"],
        ["**/*.html.erb", `!${join(testDir, "mail/skipped")}`],
      ]

      for (const include of includes) {
        const config = Config.fromObject({
          formatter: { include }
        } as HerbConfigOptions, { projectPath: testDir })

        const fromRoot = (await config.findFilesForTool("formatter", testDir)).filter(file => file.startsWith(join(testDir, "mail")))
        const fromSubdirectory = await config.findFilesForTool("formatter", join(testDir, "mail"))

        expect({ include, files: fromSubdirectory }).toEqual({ include, files: fromRoot })
      }
    })

    test("findFilesForTool leaves out the files in a directory a negated include names from inside it", async () => {
      createTestFile(testDir, "mail/notice.html.erb")
      createTestFile(testDir, "mail/nested/other.html.erb")

      const config = Config.fromObject({
        formatter: { include: ["**/*.html.erb", "!mail"] }
      } as HerbConfigOptions, { projectPath: testDir })

      expect(await config.findFilesForTool("formatter", join(testDir, "mail"))).toEqual([])
    })

    test("findFilesForTool lets an include override an exclude for a directory with escaped parentheses", async () => {
      const kept = createTestFile(testDir, "mail(legacy)/keep/kept.html.erb")
      createTestFile(testDir, "mail(legacy)/skipped.html.erb")

      const config = Config.fromObject({
        formatter: {
          include: ["mail\\(legacy\\)/keep/**/*"],
          exclude: ["mail\\(legacy\\)/**/*"]
        }
      } as HerbConfigOptions, { projectPath: testDir })

      expect([
        await config.findFilesForTool("formatter", testDir),
        await config.findFilesForTool("formatter", join(testDir, "mail(legacy)")),
      ]).toEqual([[kept], [kept]])
    })

    test("findFilesForTool keeps an absolute include for a search outside of the project", async () => {
      const projectPath = join(testDir, "project")
      const text = createTestFile(projectPath, "mail/welcome.text.erb")

      const config = Config.fromObject({
        formatter: { include: [join(projectPath, "mail/*.text.erb")] }
      } as HerbConfigOptions, { projectPath })

      expect(await config.findFilesForTool("formatter", testDir)).toEqual([text])
    })

    test("globFilesForTool and isPathExcludedForTool match like findFilesForTool from outside of the project", async () => {
      const projectPath = join(testDir, "project")
      const kept = createTestFile(projectPath, "mail/keep/kept.html.erb")
      const skipped = createTestFile(projectPath, "mail/skipped.html.erb")
      const notice = createTestFile(projectPath, "notice.html.erb")

      const config = Config.fromObject({
        formatter: {
          include: ["project/mail/keep/**/*"],
          exclude: ["project/mail/**/*", notice]
        }
      } as HerbConfigOptions, { projectPath })

      expect([
        await config.globFilesForTool("formatter", "project/mail/**/*.html.erb", testDir),
        config.isPathExcludedForTool(notice, "formatter", testDir),
        config.isPathExcludedForTool(skipped, "formatter", testDir),
        config.isPathExcludedForTool(kept, "formatter", testDir),
      ]).toEqual([["project/mail/keep/kept.html.erb"], true, true, false])
    })

    test("findFilesForTool and isPathExcludedForTool match against the project when it is given through a symbolic link", async () => {
      const realProject = join(testDir, "real")
      const linkedProject = join(testDir, "linked")
      const kept = createTestFile(realProject, "mail/kept.html.erb")
      createTestFile(realProject, "mail/excluded.html.erb")
      symlinkSync(realProject, linkedProject)

      const config = Config.fromObject({
        formatter: { exclude: ["mail/excluded.html.erb"] }
      } as HerbConfigOptions, { projectPath: linkedProject })

      expect([
        await config.findFilesForTool("formatter", join(realProject, "mail")),
        config.isPathExcludedForTool(join(linkedProject, "mail/excluded.html.erb"), "formatter", join(realProject, "mail")),
        config.isPathExcludedForTool(join(realProject, "mail/excluded.html.erb"), "formatter", join(linkedProject, "mail")),
      ]).toEqual([[kept], true, true])
    })

    test("isPathExcludedForTool matches an absolute exclude for a file named through a symbolic link into the project", async () => {
      const projectPath = join(testDir, "project")
      const alias = join(testDir, "alias")
      createTestFile(projectPath, "mail/excluded.html.erb")
      createTestFile(projectPath, "mail/kept.html.erb")
      symlinkSync(join(projectPath, "mail"), alias)

      const config = Config.fromObject({
        formatter: { exclude: [join(alias, "excluded.html.erb")] }
      } as HerbConfigOptions, { projectPath })

      expect([
        config.isPathExcludedForTool(join(alias, "excluded.html.erb"), "formatter", join(projectPath, "mail")),
        config.isPathExcludedForTool(join(alias, "kept.html.erb"), "formatter", join(projectPath, "mail")),
      ]).toEqual([true, false])
    })

    test("findFilesForTool keeps an absolute include written through the symbolic link of the project", async () => {
      const realProject = join(testDir, "real")
      const linkedProject = join(testDir, "linked")
      const text = createTestFile(realProject, "mail/welcome.text.erb")
      createTestFile(realProject, "mail/skipped/notice.text.erb")
      symlinkSync(realProject, linkedProject)

      const config = Config.fromObject({
        formatter: { include: [join(linkedProject, "mail/**/*.text.erb"), `!${join(linkedProject, "mail/skipped")}`] }
      } as HerbConfigOptions, { projectPath: linkedProject })

      expect(await config.findFilesForTool("formatter", join(realProject, "mail"))).toEqual([text])
    })

    test("findFilesForTool and isPathExcludedForTool leave out every file for an absolute exclude of the project", async () => {
      const file = createTestFile(testDir, "mail/notice.html.erb")

      const config = Config.fromObject({
        formatter: { exclude: [`${testDir}/`] }
      } as HerbConfigOptions, { projectPath: testDir })

      expect([
        await config.findFilesForTool("formatter", testDir),
        await config.findFilesForTool("formatter", join(testDir, "mail")),
        config.isPathExcludedForTool(file, "formatter", testDir),
      ]).toEqual([[], [], true])
    })

    test("globFilesForTool and isPathExcludedForTool match an absolute exclude outside of the project from a subdirectory", async () => {
      const projectPath = join(testDir, "project")
      const subdirectory = join(projectPath, "sub")
      createTestFile(projectPath, "sub/kept.html.erb")
      createTestFile(testDir, "outside/kept.html.erb")
      const excluded = createTestFile(testDir, "outside/excluded.html.erb")

      const config = Config.fromObject({
        files: { exclude: [excluded] }
      } as HerbConfigOptions, { projectPath })

      expect([
        await config.globFilesForTool("linter", "../../outside/*.html.erb", subdirectory, { includeOverrides: false }),
        config.isPathExcludedForTool(excluded, "linter", subdirectory, { includeOverrides: false }),
      ]).toEqual([["../../outside/kept.html.erb"], true])
    })

    test("globFilesForTool and isPathExcludedForTool keep excluded files out without include overrides", async () => {
      const kept = createTestFile(testDir, "vendor/keep/kept.html.erb")

      const config = Config.fromObject({
        files: { include: ["vendor/keep/**/*"] }
      } as HerbConfigOptions, { projectPath: testDir })

      expect([
        await config.globFilesForTool("linter", "vendor/**/*.html.erb", testDir),
        await config.globFilesForTool("linter", "vendor/**/*.html.erb", testDir, { includeOverrides: false }),
        config.isPathExcludedForTool(kept, "linter"),
        config.isPathExcludedForTool(kept, "linter", testDir, { includeOverrides: false }),
      ]).toEqual([["vendor/keep/kept.html.erb"], [], false, true])
    })

    test("isPathExcludedForTool matches absolute exclude patterns and directories with glob characters literally", () => {
      const config = Config.fromObject({
        formatter: { exclude: [join(testDir, "mail/notice.html.erb")] }
      } as HerbConfigOptions, { projectPath: testDir })

      const legacy = join(testDir, "mail(legacy)")

      expect([
        config.isPathExcludedForTool(join(testDir, "mail/notice.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(testDir, "mail/other.html.erb"), "formatter"),
        config.isPathExcludedForTool(join(legacy, "node_modules/dependency/template.html.erb"), "formatter", legacy),
        config.isPathExcludedForTool(join(legacy, "template.html.erb"), "formatter", legacy),
      ]).toEqual([true, false, true, false])
    })
  })

  describe("Default patterns", () => {
    test("includes common ERB file patterns", () => {
      const config = Config.fromObject({}, { projectPath: testDir })
      const defaultPatterns = config.config.files?.include || []

      expect(defaultPatterns).toContain("**/*.html.erb")
      expect(defaultPatterns).toContain("**/*.html")
      expect(defaultPatterns).toContain("**/*.rhtml")
      expect(defaultPatterns).toContain("**/*.turbo_stream.erb")
    })
  })

  describe("plainTemplatePatternFor", () => {
    const suggest = (files: string[]) => Config.fromObject({}, { projectPath: testDir }).plainTemplatePatternFor(files)

    test.each([
      [["a.erb"], "**/+([^.]).erb"],
      [["views/a.erb"], "views/**/+([^.]).erb"],
      [["views/a.erb", "views/sub/b.erb"], "views/**/+([^.]).erb"],
      [["app/views/users/a.erb", "app/views/posts/b.erb"], "app/views/**/+([^.]).erb"],
      [["views/a.erb", "mail/b.erb"], "**/+([^.]).erb"],
      [["views/a.erb", "mail/b.text.erb", "script.js"], "views/**/+([^.]).erb"],
      [["views/[id] (copy)/a.erb"], "views/\\[id\\] \\(copy\\)/**/+([^.]).erb"],
    ])("suggests a pattern for %j", (files, pattern) => {
      expect(suggest(files)).toBe(pattern)
      expect(suggest(files.map(file => join(testDir, file)))).toBe(pattern)
    })

    test.skipIf(sep === "\\")("escapes a backslash in a directory name", () => {
      expect(suggest(["back\\slash/a.erb"])).toBe("back\\\\slash/**/+([^.]).erb")
    })

    test.each([
      [[]],
      [["a.text.erb", "script.js", ".erb"]],
      [["views/a.erb", "views/.hidden/b.erb"]],
    ])("suggests nothing for %j", (files: string[]) => {
      expect(suggest(files)).toBeUndefined()
    })
  })

  describe("isTemplateFormatIncludedForTool", () => {
    const configWith = (include: string[]) => Config.fromObject({ formatter: { include } }, { projectPath: testDir })

    test.each([
      "a.html.erb", "a.html+phone.erb", "a.turbo_stream.erb", "a.html.herb", "a.herb", "a.html", "a.rhtml", "a.xml.erb",
      ".storybook/a.html.erb", "../a.html.erb", "a.HTML.ERB",
    ])("accepts %s without any configuration", (file) => {
      expect(configWith([]).isTemplateFormatIncludedForTool(file, "formatter")).toBe(true)
    })

    test.each([
      "a.text.erb", "a.text+phone.erb", "a.js.erb", "a.yml.erb", "a.sh.erb", "a.toml.erb", "mailers/a.text.erb",
      "template.erb", "Dockerfile.erb", "mailers/template.erb", "script.js",
    ])("rejects %s when only broad patterns match it", (file) => {
      const config = configWith(["**/*.erb", "**/*", "mailers/**/*.erb"])

      expect(config.isPathIncludedForTool(file, "formatter")).toBe(true)
      expect(config.isTemplateFormatIncludedForTool(file, "formatter")).toBe(false)
    })

    test.each([
      ["a.text.erb", "**/*.text.erb"],
      ["a.text+phone.erb", "**/*.text+*.erb"],
      ["a.js.erb", "**/*.{js,css}.erb"],
      ["mailers/a.text.erb", "mailers/a.text.erb"],
      ["mailers/a.text.erb", "./mailers/a.text.erb"],
      ["mailers/template.erb", "mailers/template.erb"],
      ["mailers/template.erb", "mailers/**/+([^.]).erb"],
      ["script.js", "script.js"],
      ["script.js", "**/*.js"],
    ])("accepts %s when %s singles it out", (file, pattern) => {
      expect(configWith([pattern]).isTemplateFormatIncludedForTool(file, "formatter")).toBe(true)
      expect(configWith([]).isTemplateFormatIncludedForTool(file, "formatter", [pattern])).toBe(true)
    })

    test("resolves absolute paths against the project", () => {
      const file = join(testDir, "mailers/a.text.erb")

      expect(configWith(["**/*.erb"]).isTemplateFormatIncludedForTool(file, "formatter")).toBe(false)
      expect(configWith(["mailers/*.text.erb"]).isTemplateFormatIncludedForTool(file, "formatter")).toBe(true)
      expect(configWith([]).isTemplateFormatIncludedForTool(file, "formatter", [file])).toBe(true)
    })

    test("applies a pattern that names the format to files outside the project", () => {
      const config = configWith(["../shared/**/*.erb", "**/*.text.erb"])

      expect(config.isTemplateFormatIncludedForTool(join(testDir, "../shared/a.text.erb"), "formatter")).toBe(true)
      expect(config.isTemplateFormatIncludedForTool(join(testDir, "../shared/a.js.erb"), "formatter")).toBe(false)
      expect(config.isTemplateFormatIncludedForTool("../shared/a.text.erb", "formatter")).toBe(true)
      expect(config.isTemplateFormatIncludedForTool("../shared/a.js.erb", "formatter")).toBe(false)
    })

    test("matches an absolute include pattern against the absolute path only", () => {
      const target = join(testDir, "sub/message.text.erb")
      const other = join(testDir, "sub/sub/message.text.erb")
      const workingDirectory = vi.spyOn(process, "cwd").mockReturnValue(join(testDir, "sub"))

      try {
        for (const include of [target, join(testDir, "sub/*.text.erb")]) {
          const config = configWith(["**/*.erb", include])

          expect(config.isTemplateFormatIncludedForTool(target, "formatter")).toBe(true)
          expect(config.isTemplateFormatIncludedForTool("sub/message.text.erb", "formatter")).toBe(true)
          expect(config.isTemplateFormatIncludedForTool(other, "formatter")).toBe(false)
        }
      } finally {
        workingDirectory.mockRestore()
      }
    })

    test("matches requested patterns against the path as given", () => {
      const file = join(testDir, "mailers/a.text.erb")
      const globbedRoot = `${testDir.slice(0, -1)}*`

      expect(configWith([]).isTemplateFormatIncludedForTool(file, "formatter", [`${globbedRoot}/mailers/*.text.erb`])).toBe(true)
      expect(configWith([]).isTemplateFormatIncludedForTool(file, "formatter", [`${globbedRoot}/mailers/*.erb`])).toBe(false)
    })

    test("only reads the patterns of the given tool", () => {
      const config = configWith(["**/*.text.erb"])

      expect(config.isTemplateFormatIncludedForTool("a.text.erb", "formatter")).toBe(true)
      expect(config.isTemplateFormatIncludedForTool("a.text.erb", "linter")).toBe(false)
    })
  })

  describe("Config.configVersion", () => {
    test("is undefined when not provided", () => {
      const config = new Config(testDir, { version: "0.12.0" })

      expect(config.configVersion).toBeUndefined()
    })

    test("preserves explicit configVersion", () => {
      const config = new Config(testDir, { version: "0.12.0" }, "0.8.0")

      expect(config.version).toBe("0.12.0")
      expect(config.configVersion).toBe("0.8.0")
    })

    test("fromObject passes configVersion through", () => {
      const config = Config.fromObject({}, { projectPath: testDir, configVersion: "0.7.0" })

      expect(config.configVersion).toBe("0.7.0")
    })

    test("fromObject defaults configVersion to undefined when not specified", () => {
      const config = Config.fromObject({}, { projectPath: testDir })

      expect(config.configVersion).toBeUndefined()
    })

    test("load preserves user config version from .herb.yml", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.8.0\n\nlinter:\n  enabled: true\n")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.version).toBe("0.12.0")
      expect(config.configVersion).toBe("0.8.0")
    })

    test("load defaults configVersion to undefined when .herb.yml has no version", async () => {
      createTestFile(testDir, ".herb.yml", "linter:\n  enabled: true\n")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.configVersion).toBeUndefined()
    })

    test("load defaults configVersion to undefined when no .herb.yml exists", async () => {
      createTestFile(testDir, ".git/HEAD", "ref: refs/heads/main\n")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.configVersion).toBeUndefined()
    })
  })

  describe("engine configuration", () => {
    test("keeps the documented engine options", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.12.0

        engine:
          optimize: true
          debug: true
          validators:
            security: false
      `)

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.config.engine).toEqual({
        optimize: true,
        debug: true,
        validators: {
          security: false,
          nesting: true,
          accessibility: true,
          generator_template: true
        }
      })
    })

    test("accepts engine options the JavaScript tools don't know about", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.12.0

        engine:
          slots: true
          parser_options:
            timeout: 5
      `)

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.config.engine).toMatchObject({
        slots: true,
        parser_options: { timeout: 5 }
      })
    })

    test("accepts an empty engine section without dropping the defaults", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.12.0\n\nengine:\n")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.config.engine).toEqual({
        validators: {
          security: true,
          nesting: true,
          accessibility: true,
          generator_template: true
        }
      })
    })

    test("accepts an engine section with no options", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.12.0\n\nengine: {}\n")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.isLinterEnabled).toBe(true)
    })

    test("rejects an engine section that isn't a mapping", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.12.0\n\nengine: true\n")

      await expect(
        Config.load(testDir, { version: "0.12.0", silent: true })
      ).rejects.toThrow(/at "engine"/)
    })
  })

  describe("YAML anchors and aliases", () => {
    test("loads configuration using YAML anchors and aliases", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.12.0

        files:
          include: &patterns
            - "**/*.custom.erb"
            - "**/*.other.erb"
          exclude: *patterns
      `)

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })
      const files = config.getFilesConfigForTool("linter")

      expect(files.include).toContain("**/*.custom.erb")
      expect(files.include).toContain("**/*.other.erb")
      expect(files.exclude).toContain("**/*.custom.erb")
      expect(files.exclude).toContain("**/*.other.erb")
    })
  })

  describe("YAML merge keys", () => {
    test("merges a mapping that uses a merge key", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.12.0

        linter:
          rules:
            html-tag-name-lowercase: &disabled
              enabled: false
            html-no-self-closing:
              <<: *disabled
      `)

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.isRuleDisabled("html-tag-name-lowercase")).toBe(true)
      expect(config.isRuleDisabled("html-no-self-closing")).toBe(true)
    })
  })

  describe("anchor definition keys", () => {
    test("ignores `x-` prefixed keys used to declare anchors", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.12.0

        x-defaults: &defaults
          enabled: false

        formatter:
          <<: *defaults
          indentWidth: 2
      `)

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.isFormatterEnabled).toBe(false)
      expect(config.config.formatter?.indentWidth).toBe(2)
      expect((config.config as any)["x-defaults"]).toBeUndefined()
    })

    test("still rejects unknown top-level keys without the prefix", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.12.0\ndefaults: true\n")

      await expect(
        Config.load(testDir, { version: "0.12.0", silent: true })
      ).rejects.toThrow()
    })
  })

  describe("Config.aliasedMutationTargets", () => {
    const shared = dedent`
      version: 0.12.0

      linter:
        enabled: &flag true

      formatter:
        enabled: *flag
    `

    test("reports a mutation target whose value is aliased elsewhere", () => {
      const targets = Config.aliasedMutationTargets(shared, { linter: { enabled: false } })

      expect(targets).toEqual(["linter.enabled"])
    })

    test("reports nothing when the mutation target is not anchored", () => {
      const targets = Config.aliasedMutationTargets(shared, { formatter: { indentWidth: 4 } })

      expect(targets).toEqual([])
    })

    test("reports nothing when the anchor is never aliased", () => {
      const unaliased = dedent`
        version: 0.12.0

        linter:
          enabled: &flag true
      `

      expect(Config.aliasedMutationTargets(unaliased, { linter: { enabled: false } })).toEqual([])
    })

    test("reports nothing for a config without anchors", () => {
      const plain = "version: 0.12.0\n\nlinter:\n  enabled: true\n"

      expect(Config.aliasedMutationTargets(plain, { linter: { enabled: false } })).toEqual([])
    })

    test("mutateConfigFile returns the affected paths", async () => {
      const configPath = createTestFile(testDir, ".herb.yml", shared)

      const targets = await Config.mutateConfigFile(configPath, { linter: { enabled: false } })

      expect(targets).toEqual(["linter.enabled"])
    })
  })

  describe("version skew", () => {
    const invalidForOlderVersions = dedent`
      version: 0.12.0
      unknown_key: value
    `

    test("explains the skew when the config declares a newer version than the one running", async () => {
      createTestFile(testDir, ".herb.yml", invalidForOlderVersions)

      await expect(
        Config.load(testDir, { version: "0.9.2", silent: true })
      ).rejects.toThrow('This configuration declares version 0.12.0, but Herb 0.9.2 is running')
    })

    test("suggests upgrading to the declared version", async () => {
      createTestFile(testDir, ".herb.yml", invalidForOlderVersions)

      await expect(
        Config.load(testDir, { version: "0.9.2", silent: true })
      ).rejects.toThrow('Upgrade Herb to 0.12.0 or newer')
    })

    test("keeps the underlying validation error", async () => {
      createTestFile(testDir, ".herb.yml", invalidForOlderVersions)

      await expect(
        Config.load(testDir, { version: "0.9.2", silent: true })
      ).rejects.toThrow('Configuration errors in')
    })

    test("doesn't explain the skew when the config declares an older version", async () => {
      createTestFile(testDir, ".herb.yml", dedent`
        version: 0.9.2
        unknown_key: value
      `)

      await expect(
        Config.load(testDir, { version: "0.12.0", silent: true })
      ).rejects.toThrow(/^(?!.*declares version)/s)
    })

    test("doesn't explain the skew when the versions match", async () => {
      createTestFile(testDir, ".herb.yml", invalidForOlderVersions)

      await expect(
        Config.load(testDir, { version: "0.12.0", silent: true })
      ).rejects.toThrow(/^(?!.*declares version)/s)
    })

    test("doesn't explain the skew when the config has no version", async () => {
      createTestFile(testDir, ".herb.yml", "unknown_key: value\n")

      await expect(
        Config.load(testDir, { version: "0.9.2", silent: true })
      ).rejects.toThrow(/^(?!.*declares version)/s)
    })

    test("doesn't report a skew for a valid config", async () => {
      createTestFile(testDir, ".herb.yml", "version: 0.12.0\n\nlinter:\n  enabled: true\n")

      const config = await Config.load(testDir, { version: "0.9.2", silent: true })

      expect(config.configVersion).toBe("0.12.0")
    })
  })

  describe("Config upgrade workflow", () => {
    test("mutateConfigFile adds disabled rules", async () => {
      const configContent = dedent`
        version: 0.8.0

        linter:
          enabled: true
      `

      createTestFile(testDir, ".herb.yml", configContent + "\n")

      await Config.mutateConfigFile(join(testDir, ".herb.yml"), {
        linter: {
          rules: {
            "new-rule-a": { enabled: false },
            "new-rule-b": { enabled: false }
          }
        }
      })

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.linter?.rules?.["new-rule-a"]?.enabled).toBe(false)
      expect(config.linter?.rules?.["new-rule-b"]?.enabled).toBe(false)
    })

    test("mutateConfigFile preserves existing rules", async () => {
      const configContent = dedent`
        version: 0.8.0

        linter:
          enabled: true
          rules:
            existing-rule:
              enabled: false
      `

      createTestFile(testDir, ".herb.yml", configContent + "\n")

      await Config.mutateConfigFile(join(testDir, ".herb.yml"), {
        linter: {
          rules: {
            "new-rule": { enabled: false }
          }
        }
      })

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.linter?.rules?.["existing-rule"]?.enabled).toBe(false)
      expect(config.linter?.rules?.["new-rule"]?.enabled).toBe(false)
    })

    test("enableRules enables rules and keeps the rest of the file", async () => {
      const configPath = createTestFile(testDir, ".herb.yml", dedent`
        # project config
        version: 0.8.0

        linter:
          rules:
            # keep this note
            existing-rule:
              enabled: false
              severity: warning
      ` + "\n")

      const result = await Config.enableRules(configPath, ["existing-rule", "new-rule", "new-rule"])

      expect(result).toEqual({ enabled: ["existing-rule", "new-rule"], alreadyEnabled: [], aliasedTargets: [], created: false })
      expect(readFileSync(configPath, "utf-8")).toBe(dedent`
        # project config
        version: 0.8.0

        linter:
          rules:
            # keep this note
            existing-rule:
              enabled: true
              severity: warning
            new-rule:
              enabled: true
      ` + "\n")
    })

    test("enableRules leaves the file untouched when every rule is already enabled", async () => {
      const content = "version: 0.8.0\nlinter:\n  rules:\n    some-rule: { enabled: true }   # inline\n"
      const configPath = createTestFile(testDir, ".herb.yml", content)

      const result = await Config.enableRules(configPath, ["some-rule"])

      expect(result).toEqual({ enabled: [], alreadyEnabled: ["some-rule"], aliasedTargets: [], created: false })
      expect(readFileSync(configPath, "utf-8")).toBe(content)
    })

    test("enableRules creates a missing config file from the template", async () => {
      const configPath = join(testDir, ".herb.yml")

      const result = await Config.enableRules(configPath, ["some-rule"], "0.12.0")
      const content = readFileSync(configPath, "utf-8")

      expect(result).toEqual({ enabled: ["some-rule"], alreadyEnabled: [], aliasedTargets: [], created: true })
      expect(content).toContain("# This file configures Herb for your project and team.")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.configVersion).toBe("0.12.0")
      expect(config.linter?.rules?.["some-rule"]?.enabled).toBe(true)
    })

    test("disableRules reports changes to an anchored rule and skips rules that are already disabled", async () => {
      const original = dedent`
        version: 0.11.3
        linter:
          rules:
            target: &on
              enabled: true # keep this note
              severity: warning
            alias-rule: *on
            disabled-rule:
              enabled: false
      ` + "\n"
      const configPath = createTestFile(testDir, ".herb.yml", original)

      const result = await Config.disableRules(configPath, ["target", "disabled-rule", "target"])

      expect(result).toEqual({ disabled: ["target"], alreadyDisabled: ["disabled-rule"], aliasedTargets: ["linter.rules.target.enabled"], created: false })
      expect(readFileSync(configPath, "utf-8")).toBe(original.replace("enabled: true", "enabled: false"))
    })

    test("disableRules overrides a rule alias and keeps its inherited options", async () => {
      const original = dedent`
        version: 0.11.3
        linter:
          rules:
            other: &on
              enabled: true
              severity: warning
            target: *on # shared settings
      ` + "\n"
      const configPath = createTestFile(testDir, ".herb.yml", original)

      const result = await Config.disableRules(configPath, ["target"])

      expect(result).toEqual({ disabled: ["target"], alreadyDisabled: [], aliasedTargets: [], created: false })
      expect(readFileSync(configPath, "utf-8")).toBe(original.replace("target: *on # shared settings", "target:\n      <<: *on # shared settings\n      enabled: false"))
    })

    test("disableRules creates a missing config file from the template", async () => {
      const configPath = join(testDir, ".herb.yml")

      const result = await Config.disableRules(configPath, ["some-rule"], "0.12.0")

      expect(result).toEqual({ disabled: ["some-rule"], alreadyDisabled: [], aliasedTargets: [], created: true })
      expect(readFileSync(configPath, "utf-8")).toContain("# This file configures Herb for your project and team.")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.configVersion).toBe("0.12.0")
      expect(config.linter?.rules?.["some-rule"]?.enabled).toBe(false)
    })

    test.each([
      ["keeps the options of an aliased rule", "version: 0.11.3\nlinter:\n  rules:\n    other: &disabled\n      enabled: false\n      severity: warning\n    target: *disabled\n", "version: 0.11.3\nlinter:\n  rules:\n    other: &disabled\n      enabled: false\n      severity: warning\n    target:\n      <<: *disabled\n      enabled: true\n"],
      ["supports anchor definitions", "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target: *off\n", "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target:\n      <<: *off\n      enabled: true\n"],
      ["keeps inherited rules of an aliased section", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter: *base\n", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: true\n      severity: warning\n"],
      ["keeps inherited rules of a merged section", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  enabled: true\n", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: true\n      severity: warning\n"],
    ])("enableRules %s", async (_name, original, expected) => {
      const configPath = createTestFile(testDir, ".herb.yml", original)

      await Config.enableRules(configPath, ["target"])

      expect(readFileSync(configPath, "utf-8")).toBe(expected)
    })

    test.each([
      ["without a version", "linter:\n  enabled: true\n", "linter:\n  enabled: true\n  rules:\n    target:\n      enabled: true\n"],
      ["with only comments", "# project config\n", "# project config\n\nlinter:\n  rules:\n    target:\n      enabled: true\n"],
      ["that is empty", "", "linter:\n  rules:\n    target:\n      enabled: true\n"],
    ])("enableRules adds no version to a config %s", async (_name, original, expected) => {
      const configPath = createTestFile(testDir, ".herb.yml", original)

      await Config.enableRules(configPath, ["target"])

      const config = await Config.load(testDir, { version: "0.11.3", silent: true })

      expect(readFileSync(configPath, "utf-8")).toBe(expected)
      expect(config.configVersion).toBeUndefined()
      expect(config.linter?.rules?.["target"]?.enabled).toBe(true)
    })

    test.each([
      ["null", "null\n"],
      ["~", "~\n"],
    ])("enableRules replaces an explicit %s config and keeps its comments", async (_name, value) => {
      const configPath = createTestFile(testDir, ".herb.yml", `# project config\n${value}`)

      await Config.enableRules(configPath, ["target"])

      const config = await Config.load(testDir, { version: "0.11.3", silent: true })

      expect(readFileSync(configPath, "utf-8").startsWith("# project config\n")).toBe(true)
      expect(config.linter?.rules?.["target"]?.enabled).toBe(true)
    })

    test("applyMutationToYamlString supports an empty document", () => {
      const mutation = { linter: { rules: { target: { enabled: true } } } }

      expect(Config.applyMutationToYamlString("null\n", mutation)).toBe("linter:\n  rules:\n    target:\n      enabled: true\n")
      expect(Config.applyMutationToYamlString("", mutation)).toBe("linter:\n  rules:\n    target:\n      enabled: true\n")
    })

    test("enableRules keeps a version that is inherited through a merge key", async () => {
      const original = "x-base: &base\n  version: 0.8.0\n<<: *base\n"
      const configPath = createTestFile(testDir, ".herb.yml", original)

      await Config.enableRules(configPath, ["target"])

      expect(readFileSync(configPath, "utf-8")).toBe(`${original}linter:\n  rules:\n    target:\n      enabled: true\n`)
    })

    test("load writes the given version to a created config file", async () => {
      const configPath = join(testDir, ".herb.yml")

      await Config.load(configPath, { version: "0.9.0", silent: true, createIfMissing: true })

      const config = await Config.load(configPath, { version: "0.11.3", silent: true })

      expect(config.configVersion).toBe("0.9.0")
    })

    test("enableRules creates nothing when no rules are given", async () => {
      const configPath = join(testDir, ".herb.yml")

      expect(await Config.enableRules(configPath, [])).toEqual({ enabled: [], alreadyEnabled: [], aliasedTargets: [], created: false })
      expect(existsSync(configPath)).toBe(false)
    })

    test.each([
      ["replaces a version", "# config\nversion: 0.8.0 # pinned\n\nlinter:\n    enabled:   true\n", "# config\nversion: 0.12.0 # pinned\n\nlinter:\n    enabled:   true\n"],
      ["replaces a quoted version", "version: \"0.8.0\"\n", "version: 0.12.0\n"],
      ["adds a missing version", "# config\n\n# linter settings\nlinter:\n  enabled: true # on\n", "version: 0.12.0\n# config\n\n# linter settings\nlinter:\n  enabled: true # on\n"],
      ["fills in an empty version", "linter:\n  enabled: true\nversion:\n", "version: 0.12.0\nlinter:\n  enabled: true\n"],
      ["overrides an inherited version", "x-base: &base\n  version: 0.8.0\n<<: *base\n", "version: 0.12.0\nx-base: &base\n  version: 0.8.0\n<<: *base\n"],
      ["supports an empty config", "", "version: 0.12.0\n"],
    ])("updateConfigVersion %s", async (_name, original, expected) => {
      const configPath = createTestFile(testDir, ".herb.yml", original)

      await Config.updateConfigVersion(configPath, "0.12.0")

      expect(readFileSync(configPath, "utf-8")).toBe(expected)
    })

    test("load keeps the path of a config file with a custom name", async () => {
      const configPath = createTestFile(testDir, "custom.herb.yml", "version: 0.11.3\n")

      const config = await Config.load(configPath, { version: "0.11.3", silent: true })

      expect(config.path).toBe(configPath)
      expect(config.projectPath).toBe(testDir)
    })

    test("createConfigFile creates a config file with a custom name", async () => {
      const configPath = join(testDir, "config/custom.herb.yml")

      expect(await Config.createConfigFile(configPath, "0.9.0")).toBe(configPath)
      expect(readFileSync(configPath, "utf-8")).toBe(Config.createConfigYamlString({}, "0.9.0"))
    })

    test("createConfigFile applies a mutation in a single write", async () => {
      const mutation = { formatter: { enabled: true } }
      const mutateConfigFile = vi.spyOn(Config, "mutateConfigFile")

      const configPath = await Config.createConfigFile(join(testDir, ".herb.yml"), "0.9.0", mutation)

      expect(readFileSync(configPath, "utf-8")).toBe(Config.createConfigYamlString(mutation, "0.9.0"))
      expect((await Config.load(testDir, { version: "0.9.0", silent: true })).formatter?.enabled).toBe(true)
      expect(mutateConfigFile).not.toHaveBeenCalled()

      mutateConfigFile.mockRestore()
    })

    test("createConfigFile leaves an existing config file alone", async () => {
      const configPath = createTestFile(testDir, ".herb.yml", "version: 0.11.3\n")

      await expect(Config.createConfigFile(testDir)).rejects.toThrow("EEXIST")
      expect(readFileSync(configPath, "utf-8")).toBe("version: 0.11.3\n")
    })

    test("load creates a missing explicit config file when createIfMissing is set", async () => {
      const configPath = join(testDir, "config/.herb.yml")

      const config = await Config.load(configPath, { version: "0.11.3", silent: true, createIfMissing: true })

      expect(config.path).toBe(configPath)
      expect(readFileSync(configPath, "utf-8")).toContain("# This file configures Herb for your project and team.")
      expect(existsSync(join(testDir, ".herb.yml"))).toBe(false)
    })

    test("load rejects a missing explicit config file by default", async () => {
      const configPath = join(testDir, "config/.herb.yml")

      await expect(Config.load(configPath, { version: "0.11.3", silent: true })).rejects.toThrow("Config file not found")
      expect(existsSync(configPath)).toBe(false)
    })

    test("enableRules reports values that are aliased elsewhere", async () => {
      const configPath = createTestFile(testDir, ".herb.yml", dedent`
        version: 0.11.3
        linter:
          rules:
            scalar-anchor:
              enabled: &flag false
            block-anchor: &disabled
              enabled: false
            scalar-alias:
              enabled: *flag
            block-alias:
              <<: *disabled
      ` + "\n")

      const { aliasedTargets } = await Config.enableRules(configPath, ["scalar-anchor", "block-anchor", "block-alias"])

      expect(aliasedTargets).toEqual([
        "linter.rules.scalar-anchor.enabled",
        "linter.rules.block-anchor.enabled"
      ])
    })

    test("version can be updated via file content replacement", async () => {
      const configContent = dedent`
        version: 0.8.0

        linter:
          enabled: true
      `

      const configPath = createTestFile(testDir, ".herb.yml", configContent + "\n")

      const { readFileSync, writeFileSync } = await import("fs")
      let content = readFileSync(configPath, "utf-8")
      content = content.replace(/^version:\s*.+$/m, "version: 0.12.0")
      writeFileSync(configPath, content, "utf-8")

      const config = await Config.load(testDir, { version: "0.12.0", silent: true })

      expect(config.configVersion).toBe("0.12.0")
    })
  })
})
