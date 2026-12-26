import dedent from "dedent"

import { describe, it, expect, beforeAll } from "vitest"
import { Range, CodeActionKind } from "vscode-languageserver/node"
import { TextDocument } from "vscode-languageserver-textdocument"

import { RewriteCodeActionProvider } from "../src/rewrite_code_action_provider"

import type { FrameworkOptions } from "../src/types"
import { ParserService } from "../src/parser_service"
import { Herb } from "@herb-tools/node-wasm"

import type { ParseOptions, ParseResult } from "@herb-tools/core"

describe("RewriteCodeActionProvider", () => {
  let parserService: ParserService
  let service: RewriteCodeActionProvider

  beforeAll(async () => {
    await Herb.load()
    parserService = new ParserService(Herb)
    service = new RewriteCodeActionProvider(parserService)
  })

  function createDocument(content: string): TextDocument {
    return TextDocument.create("file:///test.html.erb", "erb", 1, content)
  }

  function getCodeActions(content: string, startLine: number, startChar: number, endLine: number, endChar: number, options: FrameworkOptions = { framework: "actionview" }) {
    const document = createDocument(content)
    const range = Range.create(startLine, startChar, endLine, endChar)
    return service.getCodeActions(document, range, options)
  }

  describe("ActionView to HTML", () => {
    it("offers convert to HTML for tag.div", () => {
      const content = dedent`
        <%= tag.div do %>
          Content
        <% end %>
      `

      const actions = getCodeActions(content, 0, 0, 0, 17)

      const convertAction = actions.find(a => a.title.includes("Convert to"))
      expect(convertAction).toBeDefined()
      expect(convertAction!.title).toBe("Herb: Convert to `<div>`")
      expect(convertAction!.kind).toBe(CodeActionKind.RefactorRewrite)
    })

    it("includes a text edit that replaces with HTML", () => {
      const content = dedent`
        <%= tag.div do %>
          Content
        <% end %>
      `

      const actions = getCodeActions(content, 0, 0, 0, 17)

      const convertAction = actions.find(a => a.title.includes("<div>"))
      expect(convertAction).toBeDefined()
      expect(convertAction!.edit).toBeDefined()

      const changes = convertAction!.edit!.changes!["file:///test.html.erb"]
      expect(changes).toHaveLength(1)
      expect(changes[0].newText).toContain("<div>")
      expect(changes[0].newText).toContain("</div>")
    })

    it("does not offer actions when cursor is on child content", () => {
      const content = dedent`
        <%= tag.div do %>
          Content
        <% end %>
      `

      const actions = getCodeActions(content, 1, 2, 1, 9)

      const convertAction = actions.find(a => a.title.includes("<div>"))
      expect(convertAction).toBeUndefined()
    })

    it("offers convert for tag.span", () => {
      const content = '<%= tag.span "text" %>'

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("<span>"))
      expect(convertAction).toBeDefined()
      expect(convertAction!.title).toBe("Herb: Convert to `<span>`")
    })

    it("offers convert for tag with attributes", () => {
      const content = '<%= tag.div class: "container" do %><% end %>'

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("<div>"))
      expect(convertAction).toBeDefined()

      const changes = convertAction!.edit!.changes!["file:///test.html.erb"]
      expect(changes[0].newText).toContain("container")
    })

    it("only rewrites the selected nested tag helper", () => {
      const content = dedent`
        <%= tag.div do %>
          <%= tag.span "text" %>
        <% end %>
      `

      const actions = getCodeActions(content, 0, 0, 0, 17)
      const convertAction = actions.find(a => a.title.includes("<div>"))
      const changes = convertAction!.edit!.changes!["file:///test.html.erb"]

      expect(actions).toHaveLength(1)
      expect(changes[0].newText).toBe(dedent`
        <div>
          <%= tag.span "text" %>
        </div>
      `)
    })

    it("offers nothing when a runtime escape option could change a value", () => {
      const content = '<%= tag.div "text", title: "&amp;", escape: @escape %>'

      expect(getCodeActions(content, 0, 0, 0, content.length)).toEqual([])
    })
  })

  describe("HTML to ActionView", () => {
    it("offers convert to tag helper for div", () => {
      const content = "<div>hello</div>"

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("tag.div"))
      expect(convertAction).toBeDefined()
      expect(convertAction!.title).toBe("Herb: Convert to `tag.div`")
      expect(convertAction!.kind).toBe(CodeActionKind.RefactorRewrite)
    })

    it("offers convert to link_to for anchor tags", () => {
      const content = '<a href="/home">Home</a>'

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("link_to"))
      expect(convertAction).toBeDefined()
      expect(convertAction!.title).toBe("Herb: Convert to `link_to`")
    })

    it("includes a text edit that replaces with tag helper", () => {
      const content = "<div>hello</div>"

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("tag.div"))
      expect(convertAction).toBeDefined()

      const changes = convertAction!.edit!.changes!["file:///test.html.erb"]
      expect(changes).toHaveLength(1)
      expect(changes[0].newText).toContain("tag.div")
    })

    it("offers convert for span with attributes", () => {
      const content = '<span class="highlight">text</span>'

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const convertAction = actions.find(a => a.title.includes("tag.span"))
      expect(convertAction).toBeDefined()
    })

    it("does not offer actions when cursor is on child content", () => {
      const content = dedent`
        <div>
          Content
        </div>
      `

      const actions = getCodeActions(content, 1, 2, 1, 9)

      const convertAction = actions.find(a => a.title.includes("tag.div"))
      expect(convertAction).toBeUndefined()
    })

    it("offers actions when cursor is on a later line of a multiline opening tag", () => {
      const content = dedent`
        <div
          class="panel">
          Content
        </div>
      `

      const actions = getCodeActions(content, 1, 2, 1, 7)

      const convertAction = actions.find(a => a.title.includes("tag.div"))
      expect(convertAction).toBeDefined()
    })

    it("only rewrites the selected nested HTML element", () => {
      const content = dedent`
        <div>
          <span>text</span>
        </div>
      `

      const actions = getCodeActions(content, 0, 0, 0, 5)
      const convertAction = actions.find(a => a.title.includes("tag.div"))
      const changes = convertAction!.edit!.changes!["file:///test.html.erb"]

      expect(actions).toHaveLength(1)
      expect(changes[0].newText).toContain("<span>text</span>")
    })
  })

  describe("no actions", () => {
    it("returns no rewrite actions for plain text", () => {
      const content = "just some text"

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const rewriteActions = actions.filter(a => a.kind === CodeActionKind.RefactorRewrite)
      expect(rewriteActions).toHaveLength(0)
    })

    it("returns no rewrite actions for regular ERB", () => {
      const content = "<%= some_method %>"

      const actions = getCodeActions(content, 0, 0, 0, content.length)

      const rewriteActions = actions.filter(a => a.kind === CodeActionKind.RefactorRewrite)
      expect(rewriteActions).toHaveLength(0)
    })

    it("does not offer actions when cursor is outside element range", () => {
      const content = dedent`
        <p>before</p>
        <%= tag.div do %>
          Content
        <% end %>
        <p>after</p>
      `

      const actions = getCodeActions(content, 0, 0, 0, 14)

      const divAction = actions.find(a => a.title.includes("<div>"))
      expect(divAction).toBeUndefined()
    })
  })
  describe("framework scoping", () => {
    const content = '<%= tag.div class: "x" %>'

    it("offers conversions for an Action View project", () => {
      expect(getCodeActions(content, 0, 0, 0, 11).length).toBeGreaterThan(0)
    })

    it("offers nothing when the framework is not Action View", () => {
      expect(getCodeActions(content, 0, 0, 0, 11, { framework: "sinatra" })).toEqual([])
    })

    it("offers nothing when no framework is configured", () => {
      expect(getCodeActions(content, 0, 0, 0, 11, {})).toEqual([])
    })
  })

  describe("parse result reuse", () => {
    class CachingParserService extends ParserService {
      private cache = new Map<string, ParseResult>()

      parseContent(content: string, options?: ParseOptions, uri?: string): ParseResult {
        const key = `${uri} ${JSON.stringify(options ?? null)} ${content}`
        const cached = this.cache.get(key)

        if (cached) return cached

        const result = super.parseContent(content, options, uri)
        this.cache.set(key, result)

        return result
      }
    }

    it("leaves a shared parse result alone, so later requests still see the helper", () => {
      const content = '<%= tag.div class: "x" %>'
      const document = createDocument(content)
      const caching = new CachingParserService(Herb)
      const provider = new RewriteCodeActionProvider(caching)
      const options = { action_view_helpers: true, track_whitespace: true }

      expect((caching.parseContent(content, options, document.uri).value.children[0] as any).element_source).toBe("ActionView::Helpers::TagHelper#tag")

      provider.getCodeActions(document, Range.create(0, 0, 0, 11), { framework: "actionview" })

      expect((caching.parseContent(content, options, document.uri).value.children[0] as any).element_source).toBe("ActionView::Helpers::TagHelper#tag")
    })
  })
})
