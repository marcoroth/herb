export interface ChangedRules {
  added: string[]
  changed: string[]
  removed: string[]
}

export interface CorpusOffense {
  rule: string
  file: string
  line: number
  column: number
  severity: string
  message: string
}

export interface CorpusRun {
  rules: string[]
  apps: number
  templates: number
  failures: { app: string, error: string }[]
  offenses: CorpusOffense[]
}
