import { Position, SourceOffsets, Visitor } from "@herb-tools/core"
import { Herb } from "@herb-tools/node-wasm"
import { EnclosingTags, parseHerbDisableContent } from "@herb-tools/linter"
import { Range, TextEdit } from "vscode-languageserver/node"

import type { HerbDirectiveNode, ParseOptions } from "@herb-tools/core"

class DisableDirectiveCollector extends Visitor {
  public readonly directives = new Map<number, HerbDirectiveNode>()

  visitHerbDirectiveNode(node: HerbDirectiveNode): void {
    const { start, end } = node.location

    if (node.key?.value === "disable" && start.line === end.line && !this.directives.has(start.line)) {
      this.directives.set(start.line, node)
    }
  }
}

/**
 * The `herb:disable` comments of a template, and the edits that add rules to them.
 */
export class DisableComments {
  private readonly source: string
  private readonly lines: string[]
  private readonly offsets: SourceOffsets
  private readonly enclosingTags: EnclosingTags
  private readonly directives: Map<number, HerbDirectiveNode>

  constructor(source: string, parserOptions?: ParseOptions) {
    const parseResult = Herb.parse(source, { ...parserOptions, herb_directives: true })
    const collector = new DisableDirectiveCollector()
    collector.visit(parseResult.value)

    this.source = source
    this.lines = source.split(/\r\n|\r|\n/)
    this.offsets = SourceOffsets.for(source)
    this.enclosingTags = new EnclosingTags(parseResult, Herb.lex(source, parserOptions))
    this.directives = collector.directives
  }

  /**
   * The line a comment for an offense starting at `position` belongs on, or `null` when there is none.
   */
  lineFor(position: Position): number | null {
    if (position.line > this.lines.length) return null

    const candidates = this.enclosingTags.disableLinesFor(position)

    return candidates.find(line => this.directives.has(line) || this.enclosingTags.allowsCommentAfter(line)) ?? null
  }

  /**
   * The edit that disables a rule, or `all` rules, in the comment on a line. Returns `null` when
   * the comment already names the rule.
   */
  editFor(line: number, ruleName: string): TextEdit | null {
    const lineText = this.lines[line - 1]
    const range = Range.create(line - 1, 0, line - 1, lineText.length)
    const directive = this.directives.get(line)

    if (!directive) return TextEdit.replace(range, `${lineText} <%# herb:disable ${ruleName} %>`)

    const entries = this.entriesOf(directive)
    const lineScopedNames = entries.flatMap(entry => entry.ruleNames)
    const fileScopedNames = entries.flatMap(entry => entry.fileScopedEntries.map(({ name }) => name))

    if (lineScopedNames.includes("all")) return null
    if ([...lineScopedNames, ...fileScopedNames].includes(ruleName)) return null

    const keptEntries = ruleName === "all" ? entries.filter(entry => entry.fileScopedEntries.length > 0) : entries
    const rules = [...keptEntries.map(entry => entry.rulesString), ruleName].join(", ")

    const lineStart = this.offsets.stringIndexFromPosition(new Position(line, 0))
    const start = this.offsets.stringIndexFromCharacterPosition(directive.location.start)
    const end = this.offsets.stringIndexFromCharacterPosition(directive.location.end)

    if (lineStart === null || start === null || end === null) return null

    const before = this.source.slice(lineStart, start)
    const after = this.source.slice(end, lineStart + lineText.length)

    return TextEdit.replace(range, `${before}<%# herb:disable ${rules} %>${after}`)
  }

  private entriesOf(directive: HerbDirectiveNode) {
    const entries = directive.arguments?.value.split(",") ?? []

    return entries.flatMap(entry => parseHerbDisableContent(`herb:disable ${entry}`) ?? [])
  }
}
