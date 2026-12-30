import { beforeAll, describe, expect, it } from "vitest"
import { CompletionItemKind } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Herb } from "@herb-tools/node-wasm"
import { CompletionProvider } from "../src/completion_provider"
import { HoverProvider } from "../src/hover_provider"
import { ParserService } from "../src/parser_service"

describe("HTML attributes", () => {
  let completions: CompletionProvider
  let hovers: HoverProvider

  beforeAll(async () => {
    await Herb.load()

    const parserService = new ParserService(Herb)
    completions = new CompletionProvider(parserService)
    hovers = new HoverProvider(parserService)
  })

  function at(marked: string) {
    const offset = marked.indexOf("|")
    const document = TextDocument.create("file:///test.html.erb", "erb", 1, marked.replace("|", ""))

    return { document, position: document.positionAt(offset) }
  }

  function complete(marked: string) {
    const { document, position } = at(marked)

    return completions.getCompletions(document, position)?.items.filter(item => item.kind === CompletionItemKind.Value) ?? []
  }

  function accept(marked: string, label: string): string {
    const { document } = at(marked)
    const item = complete(marked).find(candidate => candidate.label === label)

    return TextDocument.applyEdits(document, [item!.textEdit as any])
  }

  function hover(marked: string): string | null {
    const { document, position } = at(marked)

    return (hovers.getHover(document, position)?.contents as any)?.value ?? null
  }

  describe("value completions", () => {
    it("offers the values of the element's attribute", () => {
      expect(complete(`<button type="|"></button>`).map(item => item.label)).toEqual(["submit", "reset", "button"])
      expect(complete(`<img loading="|">`).map(item => item.label)).toEqual(["eager", "lazy"])
      expect(complete(`<div aria-live="|"></div>`).map(item => item.label)).toEqual(["off", "polite", "assertive"])
    })

    it("replaces the value under the cursor", () => {
      expect(accept(`<button type="sum|bit"></button>`, "submit")).toBe(`<button type="submit"></button>`)
    })

    it("replaces one word of a value with several", () => {
      expect(accept(`<a rel="noopener no| external"></a>`, "nofollow")).toBe(`<a rel="noopener nofollow external"></a>`)
    })

    it("works inside ERB control flow", () => {
      expect(complete(`<img <% if lazy? %>loading="|"<% end %>>`).map(item => item.label)).toEqual(["eager", "lazy"])
    })

    it("offers nothing for free text, ERB values and SVG", () => {
      expect(complete(`<div class="|"></div>`)).toEqual([])
      expect(complete(`<button type="<%= type %>|"></button>`)).toEqual([])
      expect(complete(`<svg><a target="|"></a></svg>`)).toEqual([])
    })
  })

  describe("hover", () => {
    it("documents attributes", () => {
      expect([
        hover(`<button ty|pe="submit"></button>`),
        hover(`<input dis|abled>`),
        hover(`<textarea ro|ws="3"></textarea>`),
        hover(`<table bg|color="red"></table>`),
        hover(`<form tar|get="_top"></form>`),
        hover(`<a hr|ef="/"></a>`),
        hover(`<label f|or="email"></label>`),
        hover(`<a re|l="noopener"></a>`),
      ].join("\n\n---\n\n")).toMatchSnapshot()
    })

    it("shows nothing for unknown attributes and values", () => {
      expect(hover(`<button fo|o="b"></button>`)).toBeNull()
      expect(hover(`<button type="sub|mit"></button>`)).toBeNull()
    })

    it("documents elements", () => {
      expect([
        hover(`<but|ton></button>`),
        hover(`<h2>Title</h|2>`),
        hover(`<s|vg></svg>`),
        hover(`<mar|quee></marquee>`),
        hover(`<bli|nk></blink>`),
      ].join("\n\n---\n\n")).toMatchSnapshot()
    })

    it("shows nothing for custom elements, SVG elements and Action View helpers", () => {
      expect(hover(`<my-but|ton></my-button>`)).toBeNull()
      expect(hover(`<svg><ti|tle></title></svg>`)).toBeNull()
      expect(hover(`<%= tag.d|iv %>`)).toBeNull()
    })

    it("marks experimental attributes", () => {
      expect(hover(`<iframe creden|tialless></iframe>`)).toBe([
        "**credentialless** · `<iframe>` attribute",
        "",
        "Whether the page loads without credentials",
        "",
        "**Experimental.** Browser support is limited and it may still change.",
        "",
        "On whenever the attribute is present, whatever its value.",
        "",
        "[MDN Reference](https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/iframe#credentialless)",
      ].join("\n"))
    })
  })
})
