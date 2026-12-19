import { DEFAULT_PARSER_OPTIONS, relevantParserOptions } from "@herb-tools/core"
import { DEFAULT_LINTER_PARSER_OPTIONS } from "./types.js"

import type { ParseResult, HerbBackend, ParserOptions } from "@herb-tools/core"

const ADDITIVE_PARSER_OPTIONS = ["prism_nodes", "prism_program"] as const

type AdditiveParserOption = typeof ADDITIVE_PARSER_OPTIONS[number]

interface CachedParse {
  options: ParserOptions
  result: ParseResult
}

export class ParseCache {
  private herb: HerbBackend
  private baseOptions: Partial<ParserOptions>
  private cache = new Map<string, ParseResult>()
  private parsesByShape = new Map<string, CachedParse[]>()

  constructor(herb: HerbBackend, baseOptions: Partial<ParserOptions> = {}) {
    this.herb = herb
    this.baseOptions = baseOptions
  }

  /**
   * Parses the source, or returns an earlier parse that produced the same tree.
   *
   * Options that cannot change the tree for this source are turned off first, see
   * `relevantParserOptions`. A request then reuses an earlier parse with the same
   * options that also attached the Prism nodes it asks for. A request for
   * `strict: false` also reuses an earlier strict parse when that parse has no errors,
   * because strict mode only adds errors.
   *
   * @param source - The source to parse
   * @param parserOptions - The parser options a rule asks for
   * @returns The parse result
   */
  get(source: string, parserOptions: Partial<ParserOptions> = {}): ParseResult {
    const effectiveOptions = this.effectiveOptions(source, parserOptions)
    const key = source + JSON.stringify(effectiveOptions)

    let result = this.cache.get(key) ?? this.reusableParse(source, effectiveOptions)

    if (!result) {
      result = this.herb.parse(source, effectiveOptions)

      const shape = source + this.shapeKey(effectiveOptions)
      this.parsesByShape.set(shape, [...(this.parsesByShape.get(shape) ?? []), { options: effectiveOptions, result }])
    }

    this.cache.set(key, result)

    return result
  }

  clear(): void {
    this.cache.clear()
    this.parsesByShape.clear()
  }

  /**
   * Widens each set of parser options so that sets which produce the same tree for
   * the source resolve to the same options and share one parse.
   *
   * Options that cannot change the tree for this source are turned off, see
   * `relevantParserOptions`. Sets that then only differ in `prism_nodes` and
   * `prism_program` are widened to the union of both, because those options only
   * attach serialized Prism nodes to the tree the other options produce, so a rule
   * that did not ask for them parses the same tree with them on.
   *
   * @param source - The source the options will parse
   * @param parserOptionsList - The parser options each rule asks for
   * @returns The widened parser options, in the same order
   */
  share(source: string, parserOptionsList: Partial<ParserOptions>[]): ParserOptions[] {
    const resolved = parserOptionsList.map(parserOptions => this.effectiveOptions(source, parserOptions))
    const additiveByShape = new Map<string, Set<AdditiveParserOption>>()

    for (const parserOptions of resolved) {
      const shape = this.shapeKey(parserOptions)
      const additive = additiveByShape.get(shape) ?? new Set<AdditiveParserOption>()

      for (const name of ADDITIVE_PARSER_OPTIONS) {
        if (parserOptions[name]) additive.add(name)
      }

      additiveByShape.set(shape, additive)
    }

    return resolved.map(parserOptions => {
      const additive = additiveByShape.get(this.shapeKey(parserOptions)) ?? new Set<AdditiveParserOption>()

      return { ...parserOptions, ...Object.fromEntries([...additive].map(name => [name, true])) }
    })
  }

  resolveOptions(parserOptions: Partial<ParserOptions>): ParserOptions {
    return {
      ...DEFAULT_PARSER_OPTIONS,
      ...DEFAULT_LINTER_PARSER_OPTIONS,
      ...this.baseOptions,
      ...parserOptions
    }
  }

  private effectiveOptions(source: string, parserOptions: Partial<ParserOptions>): ParserOptions {
    return relevantParserOptions(source, this.resolveOptions(parserOptions))
  }

  private reusableParse(source: string, parserOptions: ParserOptions): ParseResult | undefined {
    const sameShape = this.coveringParse(source, parserOptions)

    if (sameShape || parserOptions.strict) return sameShape

    const strict = this.coveringParse(source, { ...parserOptions, strict: true })

    if (!strict || strict.recursiveErrors().length > 0) return undefined

    return strict
  }

  private coveringParse(source: string, parserOptions: ParserOptions): ParseResult | undefined {
    const candidates = this.parsesByShape.get(source + this.shapeKey(parserOptions)) ?? []

    const candidate = candidates.find(({ options }) => {
      return ADDITIVE_PARSER_OPTIONS.every(name => !parserOptions[name] || options[name])
    })

    return candidate?.result
  }

  private shapeKey(parserOptions: ParserOptions): string {
    const shape: Record<string, unknown> = { ...parserOptions }

    for (const name of ADDITIVE_PARSER_OPTIONS) {
      delete shape[name]
    }

    return JSON.stringify(shape)
  }
}
