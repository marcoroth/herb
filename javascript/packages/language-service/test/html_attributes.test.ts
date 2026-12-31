import { beforeAll, describe, expect, it } from "vitest"
import { CompletionItemKind, CompletionItemTag } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Herb } from "@herb-tools/node-wasm"
import { CompletionProvider } from "../src/completion_provider"
import { HoverProvider } from "../src/hover_provider"
import { ParserService } from "../src/parser_service"

import type { CompletionItem } from "vscode-languageserver-types"
import type { FrameworkOptions } from "../src/types"

describe("HTML attributes", () => {
  let completions: CompletionProvider
  let helperCompletions: CompletionProvider
  let hovers: HoverProvider

  beforeAll(async () => {
    await Herb.load()

    const parserService = new ParserService(Herb)
    completions = new CompletionProvider(parserService)
    helperCompletions = new CompletionProvider(parserService)
    helperCompletions.setConfig({ framework: "actionview" })
    hovers = new HoverProvider(parserService)
  })

  function at(marked: string) {
    const offset = marked.indexOf("|")
    const document = TextDocument.create("file:///test.html.erb", "erb", 1, marked.slice(0, offset) + marked.slice(offset + 1))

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

  function completeHelper(marked: string): string[] {
    const { document, position } = at(marked)
    const items = helperCompletions.getCompletions(document, position)?.items ?? []

    return items.filter(item => item.kind === CompletionItemKind.Value).map(item => item.label)
  }

  function completeNames(marked: string): CompletionItem[] {
    const { document, position } = at(marked)

    return completions.getCompletions(document, position)?.items.filter(item => item.detail?.endsWith(" attribute")) ?? []
  }

  function acceptName(marked: string, label: string): string {
    const { document } = at(marked)
    const item = completeNames(marked).find(candidate => candidate.label === label)

    return TextDocument.applyEdits(document, [item!.textEdit as any])
  }

  function hover(marked: string, options?: FrameworkOptions): string | null {
    const { document, position } = at(marked)

    return (hovers.getHover(document, position, options)?.contents as any)?.value ?? null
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

  describe("character references", () => {
    function labels(marked: string): string[] {
      const { document, position } = at(marked)

      return completions.getCompletions(document, position)?.items.map(item => item.label) ?? []
    }

    it("are completed in values that have their own completions", () => {
      const references = labels(`<a href="&am|"></a>`)

      expect(references.length).toBeGreaterThan(0)
      expect(labels(`<a target="&am|"></a>`)).toEqual(references)
      expect(labels(`<a rel="noopener &am|"></a>`)).toEqual(references)
    })
  })

  describe("characters outside of the Basic Multilingual Plane", () => {
    it("don't shift the completed value", () => {
      expect(accept(`😀<button type="s|ubmit"></button>`, "submit")).toBe(`😀<button type="submit"></button>`)
      expect(accept(`<button name="😀" type="s|ubmit"></button>`, "submit")).toBe(`<button name="😀" type="submit"></button>`)
      expect(accept(`😀\n<button type="s|ubmit"></button>`, "submit")).toBe(`😀\n<button type="submit"></button>`)
    })

    it("don't shift the completed name", () => {
      expect(acceptName(`😀😀<button ty|></button>`, "type")).toBe(`😀😀<button type="$1"></button>`)
      expect(completeNames(`😀😀<button |></button>`).length).toBeGreaterThan(0)
    })

    it("don't shift the hover", () => {
      const hovered = (marked: string, options?: FrameworkOptions) => {
        const { document, position } = at(marked)
        const range = hovers.getHover(document, position, options)?.range

        return range ? document.getText(range) : null
      }

      expect(hovered(`😀😀<button |type="submit"></button>`)).toBe("type")
      expect(hovered(`😀😀<|button></button>`)).toBe("button")
      expect(hovered(`😀😀<%= tag.button |type: "submit" %>`, { framework: "actionview" })).toBe("type")
    })
  })

  describe("value completions in Action View helpers", () => {
    it("offers the values of the attribute", () => {
      expect(completeHelper(`<%= tag.button type: "|" do %>Save<% end %>`)).toEqual(["submit", "reset", "button"])
      expect(completeHelper(`<%= content_tag :button, "Save", type: "|" %>`)).toEqual(["submit", "reset", "button"])
      expect(completeHelper(`<%= tag.div aria: { live: "|" } %>`)).toEqual(["off", "polite", "assertive"])
      expect(completeHelper(`<button <%= tag.attributes(type: "|") %>>Save</button>`)).toEqual(["submit", "reset", "button"])
    })

    it("offers nothing for arguments, lists and other frameworks", () => {
      expect(completeHelper(`<%= link_to "Home", "/|" %>`)).toEqual([])
      expect(completeHelper(`<%= tag.a rel: ["no|follow"] %>`)).toEqual([])
      expect(complete(`<%= tag.button type: "|" %>`)).toEqual([])
    })
  })

  describe("name completions", () => {
    it("offers the attributes of the element before the global ones", () => {
      const names = completeNames(`<label |></label>`).map(item => item.label)

      expect(names.slice(0, 3)).toMatchInlineSnapshot(`
        [
          "for",
          "form",
          "about",
        ]
      `)
      expect(names).toContain("aria-label")
      expect(names).not.toContain("type")
      expect(new Set(names).size).toBe(names.length)
    })

    it("works wherever an attribute can start", () => {
      const positions = [
        `<button |`,
        `<button ty|></button>`,
        `<button name="a" |></button>`,
        `<button\n  |\n  name="a"></button>`,
        `<button <% if a? %> | <% end %>></button>`,
        `<button <%= a %> |></button>`,
        `<div><button |\n</div>`,
        `<input |/>`,
      ]

      expect(positions.filter(position => !completeNames(position).some(item => item.label === "type"))).toEqual([])
    })

    it("offers nothing elsewhere", () => {
      const positions = [
        `<but|ton></button>`,
        `<button|></button>`,
        `<button name="a"|></button>`,
        `<button name="a |b"></button>`,
        `<button |name="a"></button>`,
        `<button <%= | %>></button>`,
        `<button> | </button>`,
        `<button></button |>`,
        `<svg><a |></a></svg>`,
      ]

      expect(positions.filter(position => completeNames(position).length > 0)).toEqual([])
    })

    it("offers no tag names inside attribute values", () => {
      const { document, position } = at(`<button name="|"></button>`)

      expect(completions.getCompletions(document, position)).toBeNull()
    })

    it("leaves out attributes the element already has", () => {
      const names = completeNames(`<button type="submit" NAME="a" <% if a? %>value="a"<% end %> |></button>`).map(item => item.label)

      expect(names).not.toContain("type")
      expect(names).not.toContain("name")
      expect(names).toContain("value")
    })

    it("adds quotes only when the attribute takes a value and has none", () => {
      expect(acceptName(`<button ty|></button>`, "type")).toBe(`<button type="$1"></button>`)
      expect(acceptName(`<button dis|></button>`, "disabled")).toBe(`<button disabled></button>`)
      expect(acceptName(`<button na|="save"></button>`, "name")).toBe(`<button name="save"></button>`)
    })

    it("marks obsolete attributes and sorts them last", () => {
      const items = [...completeNames(`<table |></table>`)].sort((a, b) => a.sortText!.localeCompare(b.sortText!))
      const firstObsolete = items.findIndex(item => item.tags?.includes(CompletionItemTag.Deprecated))

      expect(firstObsolete).toBeGreaterThan(0)
      expect(items.slice(firstObsolete).every(item => item.tags?.includes(CompletionItemTag.Deprecated))).toBe(true)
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

    it("documents the attributes of Action View helpers", () => {
      const options: FrameworkOptions = { framework: "actionview" }
      const documentation = hover(`<button ty|pe="submit"></button>`)

      expect(hover(`<%= tag.button ty|pe: "submit" do %>Save<% end %>`, options)).toBe(documentation)
      expect(hover(`<%= content_tag :button, "Save", ty|pe: "submit" %>`, options)).toBe(documentation)
      expect(hover(`<%= tag.input dis|abled: true %>`, options)).toBe(hover(`<input dis|abled>`))
      expect(hover(`<%= tag.div aria: { li|ve: "polite" } %>`, options)).toBe(hover(`<div aria-li|ve="polite"></div>`))
      expect(hover(`<%= link_to "Home", "/ho|me" %>`, options)).toBeNull()
      expect(hover(`<%= tag.button ty|pe: "submit" %>`)).toBeNull()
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
