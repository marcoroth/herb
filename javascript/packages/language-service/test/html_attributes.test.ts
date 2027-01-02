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

    it("offers nothing for free text and ERB values", () => {
      expect(complete(`<div class="|"></div>`)).toEqual([])
      expect(complete(`<button type="<%= type %>|"></button>`)).toEqual([])
    })
  })

  describe("unfinished tags", () => {
    it("complete values with and without a closing quote", () => {
      const positions = [`<button type="|"`, `<button type="|`, `<button type="s|"`, `<button type="|"\n<p>Text</p>`]

      expect(positions.map(position => complete(position).map(item => item.label))).toEqual(
        positions.map(() => ["submit", "reset", "button"])
      )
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

    it("don't hide the completed tag names", () => {
      const names = (marked: string) => {
        const { document, position } = at(marked)

        return completions.getCompletions(document, position)?.items.map(item => item.label) ?? []
      }

      expect(names(`<di|>`)).toEqual(["dialog", "dir", "div"])
      expect(names(`😀<di|>`)).toEqual(names(`<di|>`))
      expect(names(`😀😀😀<p>😀</p><di|>`)).toEqual(names(`<di|>`))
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

  describe("name completions in Action View helpers", () => {
    function names(marked: string): string[] {
      const { document, position } = at(marked)
      const items = helperCompletions.getCompletions(document, position)?.items ?? []

      return items.filter(item => item.detail?.endsWith(" attribute")).map(item => item.label)
    }

    function item(marked: string, label: string): CompletionItem {
      const { document, position } = at(marked)

      return helperCompletions.getCompletions(document, position)!.items.find(candidate => candidate.label === label)!
    }

    function acceptKey(marked: string, label: string): string {
      return TextDocument.applyEdits(at(marked).document, [item(marked, label).textEdit as any])
    }

    it("offers the attributes of the rendered element", () => {
      const positions = [
        `<%= tag.button | %>`,
        `<%= tag.button ty| %>`,
        `<%= tag.button "Save", ty| %>`,
        `<%= tag.button name: "a", | do %>Save<% end %>`,
        `<%= tag.button |, name: "a" %>`,
        `<%= tag.button name: "a",\n  ty| %>`,
        `<%= content_tag :button, "Save", ty| %>`,
        `<%= content_tag(:button, ty|) do %>Save<% end %>`,
        `<button <%= tag.attributes(ty|) %>>Save</button>`,
        `<%= tag.div do %><%= tag.button ty| %><% end %>`,
      ]

      expect(positions.filter(position => !names(position).includes("type"))).toEqual([])
      expect(names(`<%= link_to "Home", "/", tar| %>`).includes("target")).toBe(true)
      expect(names(`<%= image_tag "a.png", | %>`).includes("loading")).toBe(true)
    })

    it("works in unfinished helpers", () => {
      const positions = [
        `<%= tag.button |`,
        `<%= tag.button ty|`,
        `<%= tag.button(ty|`,
        `<%= tag.button(ty| %>`,
        `<%= tag.button name: "a", ty|`,
        `<%= content_tag :button, "Save", ty|`,
        `<div>\n  <%= tag.button ty|\n</div>`,
      ]

      expect(positions.filter(position => !names(position).includes("type"))).toEqual([])
      expect(names(`<%= tag.div aria: { li|`).includes("live")).toBe(true)
    })

    it("offers nothing where no attribute can be written", () => {
      const positions = [
        `<%= tag.button "ty|" %>`,
        `<%= tag.button class: "a |" %>`,
        `<%= tag.button type: ty| %>`,
        `<%= tag.button foo(ty|) %>`,
        `<%= tag.div class: { ac| } %>`,
        `<%= link_to "Home", tar| %>`,
        `<%= foo ty| %>`,
        `<%# tag.button ty| %>`,
        `<p>ty|</p><%= tag.button %>`,
      ]

      expect(positions.filter(position => names(position).length > 0)).toEqual([])
      expect(completeNames(`<%= tag.button ty| %>`)).toEqual([])
    })

    it("leaves out attributes that are already written", () => {
      const offered = names(`<%= link_to "Home", "/", target: "_top", | %>`)

      expect(["href", "target", "rel"].filter(name => offered.includes(name))).toEqual(["rel"])
    })

    it("writes the value as Ruby", () => {
      expect(acceptKey(`<%= tag.button ty| %>`, "type")).toBe(`<%= tag.button type: "$1" %>`)
      expect(acceptKey(`<%= tag.button dis| %>`, "disabled")).toBe(`<%= tag.button disabled: true %>`)
      expect(acceptKey(`<%= tag.textarea ro| %>`, "rows")).toBe(`<%= tag.textarea rows: $1 %>`)
      expect(acceptKey(`<%= tag.form acc| %>`, "accept-charset")).toBe(`<%= tag.form "accept-charset": "$1" %>`)
      expect(acceptKey(`<%= tag.button na|: "a" %>`, "name")).toBe(`<%= tag.button name: "a" %>`)
      expect(acceptKey(`😀<%= tag.button ty| %>`, "type")).toBe(`😀<%= tag.button type: "$1" %>`)
    })

    it("nests ARIA attributes in a hash", () => {
      expect(acceptKey(`<%= tag.div ar| %>`, "aria")).toBe(`<%= tag.div aria: { $1 } %>`)
      expect(acceptKey(`<%= tag.div aria: { li| } %>`, "live")).toBe(`<%= tag.div aria: { live: "$1" } %>`)
      expect(names(`<%= tag.div | %>`).filter(name => name.startsWith("aria-"))).toEqual([])
      expect(names(`<%= tag.div aria: { live: "off", | } %>`).filter(name => ["live", "label", "class"].includes(name))).toEqual(["label"])
    })

    it("replaces quoted and symbol keys that already have a value", () => {
      expect(acceptKey(`<%= tag.button "ty|": "submit" %>`, "type")).toBe(`<%= tag.button "type": "submit" %>`)
      expect(acceptKey(`<%= tag.button "ty|pe" => "submit" %>`, "type")).toBe(`<%= tag.button "type" => "submit" %>`)
      expect(acceptKey(`<%= tag.button 'ty|pe' => "submit" %>`, "type")).toBe(`<%= tag.button 'type' => "submit" %>`)
      expect(acceptKey(`<%= tag.button :ty|pe => "submit" %>`, "type")).toBe(`<%= tag.button :type => "submit" %>`)
      expect(acceptKey(`<%= tag.form "accept-ch|": "utf-8" %>`, "accept-charset")).toBe(`<%= tag.form "accept-charset": "utf-8" %>`)
      expect(acceptKey(`<%= tag.form acc|: "utf-8" %>`, "accept-charset")).toBe(`<%= tag.form "accept-charset": "utf-8" %>`)
      expect(acceptKey(`<%= tag.p "😀é" %><%= tag.button "ty|": "submit" %>`, "type")).toBe(`<%= tag.p "😀é" %><%= tag.button "type": "submit" %>`)
    })

    it("offers no values inside of adjacent strings", () => {
      expect(completeHelper(`<%= tag.button type: "sub" "m|it" %>`)).toEqual([])
      expect(completeHelper(`<%= tag.button type: "subm|it" %>`)).toEqual(["submit", "reset", "button"])
    })

    it("leaves out hashes that are already written", () => {
      const hashes = (marked: string) => {
        const { document, position } = at(marked)
        const items = helperCompletions.getCompletions(document, position)!.items

        return items.map(item => item.label).filter(label => ["aria", "data"].includes(label))
      }

      expect(hashes(`<%= tag.div | %>`)).toEqual(["aria", "data"])
      expect(hashes(`<%= tag.div aria: { label: "Menu" }, ar| %>`)).toEqual(["data"])
      expect(hashes(`<%= tag.div |, "data" => { id: 1 } %>`)).toEqual(["aria"])
      expect(hashes(`<%= tag.div aria: {}, data: {}, |`)).toEqual([])
      expect(hashes(`<%= tag.div "aria-label": "Menu", | %>`)).toEqual(["aria", "data"])
      expect(hashes(`<%= tag.p aria: {} %><%= tag.div | %>`)).toEqual(["aria", "data"])
    })

    it("opens the values after inserting a name that has some", () => {
      expect(item(`<%= tag.button ty| %>`, "type").command?.command).toBe("editor.action.triggerSuggest")
      expect(item(`<%= tag.button na| %>`, "name").command).toBeUndefined()
      expect(completeHelper(`<%= tag.button type: "|"`)).toEqual(["submit", "reset", "button"])
    })
  })

  describe("name completions", () => {
    it("offers the attributes of the element before the global ones", () => {
      const items = completeNames(`<label |></label>`).sort((a, b) => a.sortText!.localeCompare(b.sortText!))
      const names = items.map(item => item.label)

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

  describe("SVG and MathML", () => {
    const options: FrameworkOptions = { framework: "actionview" }

    function items(provider: CompletionProvider, marked: string): CompletionItem[] {
      const { document, position } = at(marked)

      return provider.getCompletions(document, position)?.items ?? []
    }

    function acceptKey(marked: string, label: string): string {
      const item = items(helperCompletions, marked).find(candidate => candidate.label === label)

      return TextDocument.applyEdits(at(marked).document, [item!.textEdit as any])
    }

    function offered(marked: string, candidates: string[], provider = completions): string[] {
      const labels = items(provider, marked).map(item => item.label)

      return candidates.filter(candidate => labels.includes(candidate))
    }

    it("completes attribute names in the case of the DOM", () => {
      expect(acceptName(`<svg view|></svg>`, "viewBox")).toBe(`<svg viewBox="$1"></svg>`)
      expect(acceptName(`<svg><path stroke|/></svg>`, "stroke-width")).toBe(`<svg><path stroke-width="$1"/></svg>`)
      expect(acceptName(`<math dis|></math>`, "display")).toBe(`<math display="$1"></math>`)
      expect(offered(`<svg viewbox="0 0 1 1" |></svg>`, ["viewBox", "width"])).toEqual(["width"])
    })

    it("offers the attributes of the vocabulary that the element is in", () => {
      const candidates = ["cx", "viewBox", "linethickness", "loading", "aria-label"]

      expect(offered(`<svg |></svg>`, candidates)).toEqual(["viewBox", "aria-label"])
      expect(offered(`<svg><circle |/></svg>`, candidates)).toEqual(["cx", "aria-label"])
      expect(offered(`<svg><g><circle |/></g></svg>`, candidates)).toEqual(["cx", "aria-label"])
      expect(offered(`<math><mfrac |></mfrac></math>`, candidates)).toEqual(["linethickness", "aria-label"])
      expect(offered(`<svg></svg><img |>`, candidates)).toEqual(["loading", "aria-label"])
      expect(offered(`<svg /><img |>`, candidates)).toEqual(["loading", "aria-label"])
    })

    it("goes back to HTML where SVG and MathML can contain it", () => {
      const nested = [
        `<svg><foreignObject><img |></foreignObject></svg>`,
        `<svg><desc><img |></desc></svg>`,
        `<math><mtext><img |></mtext></math>`,
        `<math><annotation-xml encoding="text/html"><img |></annotation-xml></math>`,
      ]

      expect(nested.map(marked => offered(marked, ["loading"]))).toEqual(nested.map(() => ["loading"]))
      expect(offered(`<svg><foreignObject><img></foreignObject><circle |/></svg>`, ["cx", "loading"])).toEqual(["cx"])
      expect(offered(`<svg><foreignObject><svg><circle |/></svg></foreignObject></svg>`, ["cx", "loading"])).toEqual(["cx"])
      expect(offered(`<math><annotation-xml><svg |></svg></annotation-xml></math>`, ["viewBox", "display"])).toEqual(["viewBox", "display"])
    })

    it("keeps the MathML elements that text elements can contain", () => {
      expect(hover(`<math><mtext><mgl|yph></mglyph></mtext></math>`)).toBe(hover(`<math><mgl|yph></mglyph></math>`))
      expect(hover(`<math><mtext><malign|mark></malignmark></mtext></math>`)?.split("\n")[0]).toBe("**`<malignmark>`** element")
      expect(hover(`<math><mgl|yph></mglyph></math>`)?.split("\n")[0]).toBe("**`<mglyph>`** element")
      expect(hover(`<math><mtext><b><mgl|yph></mglyph></b></mtext></math>`)).toBeNull()
      expect(hover(`<math><mtext><di|v></div></mtext></math>`)).toBe(hover(`<di|v></div>`))
    })

    it("goes back to HTML after an element with conditional tags", () => {
      const conditional = (body: string) => `<% if a? %><svg><% end %>${body}<% if a? %></svg><% end %>`

      expect(offered(`${conditional("")}<img |>`, ["viewBox", "loading"])).toEqual(["loading"])
      expect(offered(conditional(`<circle |/>`), ["cx", "loading"])).toEqual(["cx"])
    })

    it("tracks elements that share an opening conditional", () => {
      const open = `<% if a? %><svg><foreignObject><% end %>`
      const closeForeignObject = `<% if a? %></foreignObject><% end %>`
      const closeSVG = `<% if a? %></svg><% end %>`

      expect(offered(`${open}<img |>${closeForeignObject}${closeSVG}`, ["cx", "loading"])).toEqual(["loading"])
      expect(offered(`${open}${closeForeignObject}<circle |/>${closeSVG}`, ["cx", "loading"])).toEqual(["cx"])
      expect(offered(`${open}${closeForeignObject}${closeSVG}<img |>`, ["cx", "loading"])).toEqual(["loading"])
      expect(offered(`<% if a? %><svg><g><circle |/><% end %><% if a? %></g></svg><% end %>`, ["cx", "loading"])).toEqual(["cx"])
      expect(hover(`${open}${closeForeignObject}<cir|cle/>${closeSVG}`)).toBe(hover(`<svg><cir|cle/></svg>`))
    })

    it("looks up every branch of a conditional open tag in the same surroundings", () => {
      const width = hover(`<svg><foreignObject wid|th="1"></foreignObject></svg>`)
      const element = hover(`<svg><foreign|Object></foreignObject></svg>`)

      const positions = [
        [`<foreignObject wid|th="1">`, `<foreignObject>`, `<foreignObject>`],
        [`<foreignObject>`, `<foreignObject wid|th="1">`, `<foreignObject>`],
        [`<foreignObject>`, `<foreignObject>`, `<foreignObject wid|th="1">`],
      ]

      const conditional = ([first, second, third]: string[]) =>
        `<svg><% if a? %>${first}<% elsif b? %>${second}<% else %>${third}<% end %></foreignObject></svg>`

      expect(width?.split("\n")[0]).toBe("**width** · `<foreignObject>` attribute")
      expect(positions.map(position => hover(conditional(position)))).toEqual([width, width, width])
      expect(positions.map(position => offered(conditional(position).replace(`wid|th="1"`, "|"), ["width", "loading"]))).toEqual([["width"], ["width"], ["width"]])
      expect(hover(`<svg><% if a? %><foreignObject><% else %><foreign|Object><% end %></foreignObject></svg>`)).toBe(element)
      expect(hover(`<svg><% unless a? %><foreignObject><% else %><foreignObject wid|th="1"><% end %></foreignObject></svg>`)).toBe(width)
    })

    it("uses the content of a conditional open tag for its body", () => {
      const conditional = (first: string, second: string) =>
        `<math><% if a? %><annotation-xml${first}><% else %><annotation-xml${second}><% end %><img |></annotation-xml></math>`

      expect(offered(`<svg><% if a? %><foreignObject><% else %><foreignObject><% end %><img |></foreignObject></svg>`, ["loading"])).toEqual(["loading"])
      expect(offered(conditional(` encoding="text/html"`, ` encoding="text/html"`), ["loading"])).toEqual(["loading"])
      expect(offered(conditional(` encoding="text/html"`, ""), ["loading"])).toEqual(["loading"])
      expect(offered(conditional("", ""), ["loading"])).toEqual([])
    })

    it("knows that a tag is inside of an Action View helper", () => {
      expect(offered(`<%= tag.svg do %><circle c|/><% end %>`, ["cx", "loading"], helperCompletions)).toEqual(["cx"])
      expect(acceptKey(`<%= tag.svg do %><circle c|/><% end %>`, "cx")).toBe(`<%= tag.svg do %><circle cx="$1"/><% end %>`)
      expect(acceptKey(`<button <%= tag.attributes(ty|: "submit") %>></button>`, "type")).toBe(`<button <%= tag.attributes(type: "submit") %>></button>`)
      expect(hover(`<%= tag.svg do %><cir|cle/><% end %>`, options)).toBe(hover(`<svg><cir|cle/></svg>`))
      expect(hover(`<%= tag.svg do %><circle c|x="1"/><% end %>`, options)).toBe(hover(`<svg><circle c|x="1"/></svg>`))
    })

    it("works in unfinished tags", () => {
      expect(offered(`<svg><circle |`, ["cx"])).toEqual(["cx"])
      expect(offered(`<svg viewBox="0 0 1 1">\n  <circle r="1" |\n`, ["cx"])).toEqual(["cx"])
      expect(offered(`<svg><foreignObject><img |`, ["cx", "loading"])).toEqual(["loading"])
      expect(complete(`<svg><path stroke-linecap="|"`).map(item => item.label)).toEqual(["butt", "round", "square"])
    })

    it("completes attribute values", () => {
      expect(complete(`<svg><path stroke-linecap="|"/></svg>`).map(item => item.label)).toEqual(["butt", "round", "square"])
      expect(complete(`<math display="|"></math>`).map(item => item.label)).toEqual(["block", "inline"])
      expect(completeHelper(`<%= tag.svg do %><%= tag.path "stroke-linecap": "|" %><% end %>`)).toEqual(["butt", "round", "square"])
    })

    it("completes attribute names in Action View helpers", () => {
      expect(acceptKey(`<%= tag.svg view| %>`, "viewBox")).toBe(`<%= tag.svg viewBox: "$1" %>`)
      expect(acceptKey(`<svg><%= tag.path stroke| %></svg>`, "stroke-width")).toBe(`<svg><%= tag.path "stroke-width": "$1" %></svg>`)
      expect(acceptKey(`<svg><%= tag.use hr| %></svg>`, "xlink:href")).toBe(`<svg><%= tag.use "xlink:href": "$1" %></svg>`)
      expect(offered(`<%= tag.svg do %><%= tag.circle | %><% end %>`, ["cx", "loading"], helperCompletions)).toEqual(["cx"])
      expect(offered(`<%= tag.svg do %><%= tag.circle |`, ["cx", "loading"], helperCompletions)).toEqual(["cx"])
    })

    it("completes the names of the elements", () => {
      expect(offered(`<svg><lin|</svg>`, ["linearGradient", "link"])).toEqual(["linearGradient"])
      expect(offered(`<svg><|</svg>`, ["path", "div"])).toEqual(["path"])
      expect(offered(`<math><|</math>`, ["mfrac", "path", "div"])).toEqual(["mfrac"])
      expect(offered(`<svg></svg><|`, ["path", "div"])).toEqual(["div"])
      expect(offered(`<svg><foreignObject><|</foreignObject></svg>`, ["path", "div"])).toEqual(["div"])
      expect(offered(`<svg><%= tag.| %></svg>`, ["path", "font_face", "div"], helperCompletions)).toEqual(["path", "font_face"])
      expect(offered(`<svg><%= content_tag :| %></svg>`, [":path", ":font-face", ":div"], helperCompletions)).toEqual([":path"])
    })

    it("documents elements and attributes", () => {
      expect([
        hover(`<svg view|Box="0 0 1 1"></svg>`),
        hover(`<svg><path stroke-line|cap="round"/></svg>`),
        hover(`<svg><foreign|object></foreignObject></svg>`),
        hover(`<svg><ti|tle></title></svg>`),
        hover(`<math dis|play="block"></math>`),
        hover(`<math><mfr|ac></mfrac></math>`),
      ].join("\n\n---\n\n")).toMatchSnapshot()

      expect(hover(`<%= tag.svg view|Box: "0 0 1 1" %>`, options)).toBe(hover(`<svg view|Box="0 0 1 1"></svg>`))
      expect(hover(`<svg><di|v></div></svg>`)).toBeNull()
      expect(hover(`<svg><foreignObject><di|v></div></foreignObject></svg>`)).toBe(hover(`<di|v></div>`))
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

    it("shows the replacement of an obsolete attribute", () => {
      expect([
        hover(`<td val|ign="top"></td>`),
        hover(`<td val|ign="<%= alignment %>"></td>`),
        hover(`<td sco|pe="row"></td>`),
        hover(`<a na|me="top" id="top"></a>`),
        hover(`<svg><use xlink:hr|ef="#icon"></use></svg>`),
        hover(`<%= link_to "Home", root_path, na|me: "home" %>`, { framework: "actionview" }),
        hover(`<font col|or="red"></font>`),
      ].map(text => text?.split("\n").find(line => line.startsWith("**Obsolete.**")))).toEqual([
        "**Obsolete.** Set `vertical-align: top` with CSS instead.",
        "**Obsolete.** Use the CSS `vertical-align` property instead.",
        "**Obsolete.** Use `<th scope=\"row\">` instead.",
        "**Obsolete.** Remove it, the `id` attribute already has the same value.",
        "**Obsolete.** Use `href=\"#icon\"` instead.",
        "**Obsolete.** Use `id: \"home\"` instead.",
        "**Obsolete.** Avoid it in new markup.",
      ])
    })

    it("shows a hint for the nested table of an obsolete alignment", () => {
      expect(hover(`<div al|ign="center"><table></table></div>`)?.split("\n").find(line => line.startsWith("**Obsolete.**")))
        .toBe("**Obsolete.** Set `text-align: center` with CSS instead. Also set `margin-inline: auto` on the nested table.")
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

    it("shows nothing for custom elements and Action View helpers", () => {
      expect(hover(`<my-but|ton></my-button>`)).toBeNull()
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

    it("documents the attributes of helpers with interpolated values", () => {
      const hovered = (marked: string) => {
        const { document, position } = at(marked)
        const range = hovers.getHover(document, position, { framework: "actionview" })?.range

        return range ? document.getText(range) : null
      }

      expect(hovered(`<%= tag.button ty|pe: "#{kind}" %>`)).toBe("type")
      expect(hovered(`<%= tag.button :ty|pe => "a #{kind} b" %>`)).toBe("type")
      expect(hovered(`<%= tag.div aria: { la|bel: "#{name}" } %>`)).toBe("label")
      expect(hovered(`<%= link_to "Home", "/#{pa|th}" %>`)).toBeNull()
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
