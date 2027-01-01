import { describe, test, expect } from "vitest"

import {
  CommentProvider,
  CompletionProvider,
  DefinitionProvider,
  DocumentHighlightProvider,
  DocumentSymbolProvider,
  FoldingRangeProvider,
  HoverProvider,
  InlayHintProvider,
  ParserService,
  Position,
  Range,
  RewriteCodeActionProvider,
  SelectionRangeProvider,
  TextDocument,
} from "../src/index.js"

import { Herb, createDocument, createService, setupHerb } from "./helpers.js"

const ACTION_VIEW = { framework: "actionview" } as const

function positionOf(document: TextDocument, text: string, offset = 0): Position {
  return document.positionAt(document.getText().indexOf(text) + offset)
}

function toggleLineComment(source: string, line = 0): string {
  const document = createDocument(source)
  const edits = new CommentProvider(new ParserService(Herb)).toggleLineComment(document, Range.create(line, 0, line, 0))

  return TextDocument.applyEdits(document, edits)
}

describe("positions after characters outside of the Basic Multilingual Plane", () => {
  setupHerb()

  test("reports parser errors on the markup", () => {
    const document = createDocument("😀<div></span></div>")
    const { diagnostics } = new ParserService(Herb).parseDocument(document)

    expect(diagnostics.map(diagnostic => document.getText(diagnostic.range))).toEqual(["</span>"])
  })

  test("selects the enclosing nodes", () => {
    const document = createDocument("😀<b>one 😀 two</b>😀")
    const [selection] = new SelectionRangeProvider(new ParserService(Herb)).getSelectionRanges(document, [positionOf(document, "two")])
    const selected: string[] = []

    for (let current: typeof selection | undefined = selection; current; current = current.parent) {
      selected.push(document.getText(current.range))
    }

    expect(selected).toEqual(["one 😀 two", "<b>one 😀 two</b>", "😀<b>one 😀 two</b>😀"])
  })

  test("highlights both tags of an element", () => {
    const document = createDocument("😀<b>😀</b>")
    const highlights = new DocumentHighlightProvider(new ParserService(Herb)).getDocumentHighlights(document, positionOf(document, "</b>", 1))

    expect(highlights.map(highlight => document.getText(highlight.range))).toEqual(["<b", ">", "</b>"])
  })

  test("highlights client state and the places that read it", () => {
    const document = createDocument([
      '<%# herb:state (label: "😀", pending: false) %>',
      '<button title="😀" data-herb-toggle="pending"></button>😀<%= pending %>',
    ].join("\n"))

    const highlights = new DocumentHighlightProvider(new ParserService(Herb)).getDocumentHighlights(document, positionOf(document, "pending"))

    expect(highlights.map(highlight => document.getText(highlight.range))).toEqual(["pending", "pending", "pending", "false"])
  })

  test("nests document symbols", () => {
    const document = createDocument('😀<div title="😀" id="one"></div>')
    const [element] = new DocumentSymbolProvider(new ParserService(Herb)).getDocumentSymbols(document)

    expect(document.getText(element.range)).toBe('<div title="😀" id="one"></div>')
    expect(document.getText(element.selectionRange)).toBe("div")
    expect(element.children!.map(symbol => document.getText(symbol.range))).toEqual(['title="😀"', 'id="one"'])
  })

  test("folds from the end of the open tag", () => {
    const document = createDocument("😀<div>\n\n\n</div>")
    const [range] = new FoldingRangeProvider(new ParserService(Herb)).getFoldingRanges(document)

    expect(range.startCharacter).toBe("😀<div>".length)
  })

  test("places inlay hints after the close tag", () => {
    const document = createDocument('<div id="one">\n😀</div>')
    const hints = new InlayHintProvider(new ParserService(Herb)).getInlayHints(document, { minimumLines: 0 })

    expect(hints.map(hint => hint.position)).toEqual([Position.create(1, "😀</div>".length)])
  })

  test("resolves the name of a rendered partial", () => {
    const document = createDocument('😀<%= render partial: "posts/card", locals: { icon: "😀" } %>')
    const provider = new DefinitionProvider(new ParserService(Herb), () => true, () => null, () => null)
    const reference = provider.referenceAt(document, positionOf(document, "card"))

    expect(document.getText(reference!.originRange)).toBe("posts/card")
  })

  test("hovers Action View helpers", () => {
    const document = createDocument('😀<%= link_to "😀", root_path %>')
    const hover = new HoverProvider(new ParserService(Herb)).getHover(document, positionOf(document, "link_to"), ACTION_VIEW)

    expect(document.getText(hover!.range!)).toBe("link_to")
  })

  test("rewrites a helper without touching the text around it", () => {
    const document = createDocument('😀<%= tag.div class: "😀" %>😀')
    const position = positionOf(document, "tag.div")
    const [action] = new RewriteCodeActionProvider(new ParserService(Herb)).getCodeActions(document, Range.create(position, position), ACTION_VIEW)

    expect(TextDocument.applyEdits(document, action.edit!.changes![document.uri])).toBe('😀<div class="😀"></div>😀')
  })

  test("completes tag names", () => {
    const document = createDocument("😀<butt></butt>")
    const completions = new CompletionProvider(new ParserService(Herb)).getCompletions(document, positionOf(document, "<butt>", 5))

    expect(completions!.items.map(item => item.label)).toEqual(["button"])
  })

  test("hovers attributes through the HTML document", () => {
    const service = createService()
    const document = createDocument(`<i>${"😀".repeat(40)}</i><div class="one"></div>`)
    const hover = service.doHover(document, positionOf(document, "class"), service.parseHTMLDocument(document))

    expect(document.getText(hover!.range!)).toBe("class")
  })

  test("comments ERB tags between HTML", () => {
    const source = "<% if a %>😀<b>😀</b><% end %>"

    expect(toggleLineComment(source)).toBe("<%# if a %><!-- 😀<b>😀</b> --><%# end %>")
  })

  test("uncomments an HTML comment", () => {
    expect(toggleLineComment("<!-- 😀 <b>one</b> -->")).toBe("😀 <b>one</b>")
  })

  test("keeps the first line of an HTML comment that spans several lines", () => {
    expect(toggleLineComment("<!--😀\nx -->")).toBe("<% if false %><!--😀<% end %>\nx -->")
  })
})
