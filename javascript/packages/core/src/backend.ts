import type { SerializedParseResult } from "./parse-result.js"
import type { SerializedLexResult } from "./lex-result.js"
import type { SerializedAutofixResult, SerializedLintResult } from "./lint-result.js"
import type { ParseOptions } from "./parser-options.js"
import type { LexOptions, ParseOptions } from "./parser-options.js"
import type { ExtractRubyOptions } from "./extract-ruby-options.js"
import type { DiffOptions, DiffResult } from "./diff-result.js"

interface LibHerbBackendFunctions {
  lex: (source: string, options?: LexOptions) => SerializedLexResult

  parse: (source: string, options?: ParseOptions) => SerializedParseResult

  diff: (oldSource: string, newSource: string, options?: DiffOptions) => DiffResult

  extractRuby: (source: string, options?: ExtractRubyOptions) => string
  extractHTML: (source: string) => string

  parseRuby: (source: string) => Uint8Array | null

  defaultERBOpenings: () => string[]

  version: () => string
}

interface LibHerbLinterBackendFunctions {
  lint: (source: string, configJson?: string, fileName?: string) => SerializedLintResult
  lintRuleCount: () => number
  lintRuleNames: () => string[]
  autofix: (source: string, configJson: string | undefined, fileName: string | undefined, includeUnsafe: boolean) => SerializedAutofixResult
}

export type BackendPromise = () => Promise<LibHerbBackend>

const expectedFunctions = [
  "parse",
  "lex",
  "diff",
  "extractRuby",
  "extractHTML",
  "parseRuby",
  "defaultERBOpenings",
  "version",
] as const

const optionalLinterFunctions = [
  "lint",
  "lintRuleCount",
  "lintRuleNames",
  "autofix",
] as const

type LibHerbBackendFunctionName = (typeof expectedFunctions)[number]

type CheckFunctionsExistInInterface =
  LibHerbBackendFunctionName extends keyof LibHerbBackendFunctions
    ? true
    : "Error: Not all expectedFunctions are defined in LibHerbBackendFunctions"

type CheckInterfaceKeysInFunctions =
  keyof LibHerbBackendFunctions extends LibHerbBackendFunctionName
    ? true
    : "Error: LibHerbBackendFunctions has keys not listed in expectedFunctions"

type OptionalLinterFunctionName = (typeof optionalLinterFunctions)[number]

type CheckLinterFunctionsExistInInterface =
  OptionalLinterFunctionName extends keyof LibHerbLinterBackendFunctions
    ? true
    : "Error: Not all optionalLinterFunctions are defined in LibHerbLinterBackendFunctions"

type CheckLinterInterfaceKeysInFunctions =
  keyof LibHerbLinterBackendFunctions extends OptionalLinterFunctionName
    ? true
    : "Error: LibHerbLinterBackendFunctions has keys not listed in optionalLinterFunctions"

// NOTE: This function should never be called and is only for type checking
// so we can make sure `expectedFunctions` matches the functions defined
// in `LibHerbBackendFunctions` and the other way around.
//
export function _TYPECHECK() {
  const checkFunctionsExist: CheckFunctionsExistInInterface = true
  const checkInterfaceComplete: CheckInterfaceKeysInFunctions = true
  const checkLinterFunctionsExist: CheckLinterFunctionsExistInInterface = true
  const checkLinterInterfaceComplete: CheckLinterInterfaceKeysInFunctions = true

  return { checkFunctionsExist, checkInterfaceComplete, checkLinterFunctionsExist, checkLinterInterfaceComplete }
}

// Exported Types + Functions

export type LibHerbBackend = {
  [K in LibHerbBackendFunctionName]: LibHerbBackendFunctions[K]
}

export type LibHerbLinterBackend = LibHerbBackend & LibHerbLinterBackendFunctions

export function isLibHerbBackend(
  object: any,
  libherbpath: string = "unknown",
): object is LibHerbBackend {
  for (const expectedFunction of expectedFunctions) {
    if (object[expectedFunction] === undefined) {
      throw new Error(
        `Libherb at "${libherbpath}" doesn't expose function "${expectedFunction}".`,
      )
    }

    if (typeof object[expectedFunction] !== "function") {
      throw new Error(
        `Libherb at "${libherbpath}" has "${expectedFunction}" but it's not a function.`,
      )
    }
  }

  return true
}

export function hasLinterBackend(object: any): object is LibHerbLinterBackend {
  for (const functionName of optionalLinterFunctions) {
    if (typeof object[functionName] !== "function") {
      return false
    }
  }

  return true
}

export function ensureLibHerbBackend(
  object: any,
  libherbpath: string = "unknown",
): LibHerbBackend {
  isLibHerbBackend(object, libherbpath)
  return object
}
