export { Config, resolveSeverity, ALL_RULES_KEY, defaultPersonalSettings } from "./config.js"
export { HerbConfigSchema, FRAMEWORKS, FRAMEWORK_NAMES } from "./config-schema.js"
export { ENVIRONMENT_NAMES } from "./config-schema.js"
export { addHerbExtensionRecommendation, getExtensionsJsonRelativePath } from "./vscode.js"
export { addTypeScriptContentMapper, CONTENT_MAPPER_PACKAGE, HERB_TSCONFIG_FILE } from "./typescript.js"

export type {
  EnableRulesResult,
  DisableRulesResult,
  Framework,
  TemplateEngine,
  HerbConfig,
  HerbConfigOptions,
  LinterConfig,
  FormatterConfig,
  EngineConfig,
  RuleConfig,
  FilesConfig,
  LoadOptions,
  FromObjectOptions,
  ConfigValidationError,
  SeverityConfig,
  LinterMode,
  PersonalHerbSettings,
  Environment,
} from "./config.js"

export type { VSCodeExtensionsJson } from "./vscode.js"
