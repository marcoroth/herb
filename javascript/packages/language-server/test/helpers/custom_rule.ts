import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export function writeCustomRule(root: string, ruleName: string): void {
  const directory = join(root, ".herb/rules")

  mkdirSync(directory, { recursive: true })

  writeFileSync(join(directory, `${ruleName}.mjs`), [
    "export default class CustomRule {",
    `  static ruleName = "${ruleName}"`,
    "  check() { return [] }",
    "}",
  ].join("\n"))
}
