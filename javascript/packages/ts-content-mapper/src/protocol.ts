// https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html

export type PositionEncoding = "utf-8" | "utf-16"

export interface InitializeParams {
  locale?: string
  positionEncodings: PositionEncoding[]
}

export interface InitializeResult {
  positionEncoding: PositionEncoding
  diagnosticSource: string
}

export interface TransformParams {
  fileName: string
  content: string
  projectHandle: string
}

export const SpanMapKind = {
  Verbatim: 0,
  Atom: 1,
} as const

export type SpanMapKind = typeof SpanMapKind[keyof typeof SpanMapKind]

export type SpanMapping = [
  virtualStart: number,
  virtualLength: number,
  originalStart: number,
  originalLength: number,
  kind: SpanMapKind,
]

export interface MapperDiagnostic {
  messageText: string
  start: number
  length: number
  code: number
}

export interface TransformResult {
  text: string
  extension: ".ts"
  mappings: SpanMapping[]
  diagnostics?: MapperDiagnostic[]
}
