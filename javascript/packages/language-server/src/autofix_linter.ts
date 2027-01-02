import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "@herb-tools/linter"

import type { Config } from "@herb-tools/config"
import type { RuleClass } from "@herb-tools/linter"
import type { Project } from "./project"

/**
 * Keeps the linter that fixes offenses on the same rules as the one that reports them, which
 * includes the custom rules of the project.
 */
export class AutofixLinter {
  private readonly project: Project
  private config?: Config
  private linter?: Linter
  private availableRules?: RuleClass[]

  constructor(project: Project, config?: Config) {
    this.project = project
    this.config = config
  }

  setConfig(config: Config): void {
    this.config = config
    this.linter = undefined
  }

  async load(): Promise<Linter> {
    const availableRules = await this.project.linterService.loadAvailableRules()

    if (!this.linter || this.availableRules !== availableRules) {
      const { enabled } = Linter.filterRulesByConfig(availableRules, this.config?.linter?.rules, this.config?.configVersion)

      this.linter = new Linter(Herb, enabled, this.config, availableRules)
      this.availableRules = availableRules
    }

    return this.linter
  }
}
