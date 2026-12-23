export interface ChangedRules {
  added: string[]
  changed: string[]
  removed: string[]
}

export interface CorpusPosition {
  line: number
  column: number
}

export interface CorpusOffense {
  rule: string
  file: string
  start: CorpusPosition
  end: CorpusPosition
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
