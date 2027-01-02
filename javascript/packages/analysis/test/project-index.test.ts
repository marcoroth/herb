import { describe, test, expect, beforeAll, afterEach } from "vitest"

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"

import { Herb } from "@herb-tools/node-wasm"

import { ProjectIndex } from "../src/project-index"

const FILES = {
  "app/views/posts/index.html.erb": `<%= render "posts/card", post: post %>\n`,
  "app/views/posts/_card.html.erb": `<%# locals: (post:) %>\n<article></article>\n`,
  "app/views/shared/_header.html.erb": `<header></header>\n`,
}

describe("ProjectIndex", () => {
  let root: string

  beforeAll(async () => {
    await Herb.load()
  })

  afterEach(() => {
    if (root) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  function projectWith(files: Record<string, string>): string {
    root = mkdtempSync(join(tmpdir(), "herb-index-"))

    for (const [path, contents] of Object.entries(files)) {
      const file = join(root, path)

      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, contents, "utf-8")
    }

    return root
  }

  function uriFor(path: string): string {
    return pathToFileURL(join(root, path)).toString()
  }

  async function analyzerFor(files: Record<string, string> = FILES, resolveLayouts = false): Promise<ProjectIndex> {
    const index = new ProjectIndex({ root: projectWith(files), backend: Herb, resolveLayouts })

    await index.indexAll()

    return index
  }

  describe("indexAll", () => {
    test("indexes the partials and the call sites together", async () => {
      const index = await analyzerFor()

      expect(index.partials?.size).toBe(2)
      expect(index.callers?.size).toBeGreaterThan(0)
    })

    test("reports the view root it found", async () => {
      const index = await analyzerFor()

      expect(index.viewRoots).toEqual(["app/views"])
    })

    test("falls back to the project root when there is no app/views", async () => {
      const index = await analyzerFor({ "templates/_card.html.erb": `<article></article>\n` })

      expect(index.viewRoots).toEqual(["."])
    })
  })

  describe("relativePathFor", () => {
    test("answers with a project relative path", async () => {
      const index = await analyzerFor()

      expect(index.relativePathFor(uriFor("app/views/posts/_card.html.erb"))).toBe("app/views/posts/_card.html.erb")
    })

    test("refuses a document outside the project", async () => {
      const index = await analyzerFor()

      expect(index.relativePathFor("file:///somewhere/else/a.html.erb")).toBeNull()
    })

    test("refuses a document that has no path", async () => {
      const index = await analyzerFor()

      expect(index.relativePathFor("untitled:Untitled-1")).toBeNull()
    })
  })

  describe("handleCreate", () => {
    test("indexes a created partial before it rebuilds the caller graph", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.turbo_stream.erb": `<%= render "posts/card" %>\n`,
        "app/views/posts/_card.html.erb": `<article></article>\n`,
      })

      const created = "app/views/posts/_card.turbo_stream.erb"

      writeFileSync(join(root, created), `<turbo-stream></turbo-stream>\n`, "utf-8")

      await index.handleCreate(uriFor(created))

      expect(index.partials?.lookup("posts/card", "app/views/posts/index.turbo_stream.erb")?.file).toBe(created)
      expect(index.callers?.callersOf(created).map(site => site.caller)).toEqual(["app/views/posts/index.turbo_stream.erb"])
    })

    test("keeps the open buffer declaration when the created partial is being edited", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.html.erb": `<%= render "posts/card" %>\n`,
      })

      const created = "app/views/posts/_card.html.erb"

      writeFileSync(join(root, created), `<%# locals: (post:) %>\n<article></article>\n`, "utf-8")

      await index.handleCreate(uriFor(created), `<%# locals: (post:, featured:) %>\n<article></article>\n`)

      expect(index.partials?.lookup("posts/card", "app/views/posts/index.html.erb")?.locals.map(local => local.name)).toEqual(["post", "featured"])
    })

    test("keeps the unsaved caller edges after a partial is created", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.html.erb": `<div></div>\n`,
        "app/views/posts/_card.html.erb": `<article></article>\n`,
      })

      const caller = "app/views/posts/index.html.erb"

      index.handleChange(uriFor(caller), `<%= render "shared/header" %>\n`)

      const created = "app/views/shared/_header.html.erb"

      mkdirSync(dirname(join(root, created)), { recursive: true })
      writeFileSync(join(root, created), `<header></header>\n`, "utf-8")

      await index.handleCreate(uriFor(created))

      expect(index.callers?.callersOf(created).map(site => site.caller)).toEqual([caller])
    })

    test("keeps the layout edges of an unsaved yield", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"
      const created = "app/views/posts/_card.html.erb"

      index.handleChange(uriFor(layout), `<main><%= yield %></main>`)
      writeFileSync(join(root, created), `<article></article>`, "utf-8")

      await index.handleCreate(uriFor(created))

      expect(index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.caller)).toEqual([layout])
    })

    test("keeps the unsaved ancestors of the views the layout wraps", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const ancestors = () => index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.ancestors)

      index.handleChange(uriFor("app/views/layouts/application.html.erb"), `<main><%= yield %></main>`)

      expect(ancestors()).toEqual([["main"]])

      const created = "app/views/posts/_card.html.erb"

      writeFileSync(join(root, created), `<article></article>`, "utf-8")

      await index.handleCreate(uriFor(created))

      expect(ancestors()).toEqual([["main"]])
    })
  })

  describe("forget", () => {
    test("drops the cached buffer so a later removal reads the caller from disk", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.html.erb": `<div></div>\n`,
        "app/views/posts/_card.html.erb": `<article></article>\n`,
        "app/views/shared/_header.html.erb": `<header></header>\n`,
      })

      const caller = "app/views/posts/index.html.erb"
      const header = "app/views/shared/_header.html.erb"

      index.handleChange(uriFor(caller), `<%= render "shared/header" %>\n`)

      expect(index.callers?.callersOf(header).map(site => site.caller)).toEqual([caller])

      index.forget(uriFor(caller))

      rmSync(join(root, "app/views/posts/_card.html.erb"))
      index.remove(uriFor("app/views/posts/_card.html.erb"))

      expect(index.callers?.callersOf(header)).toEqual([])
    })
  })

  describe("handleChange", () => {
    test("takes a new strict locals declaration from the given source", async () => {
      const index = await analyzerFor()
      const uri = uriFor("app/views/posts/_card.html.erb")

      expect(index.handleChange(uri, `<%# locals: (post:, featured: false) %>\n`)).toBe(true)

      const declaration = index.partials?.lookup("posts/card", undefined)

      expect(declaration?.locals.map(local => local.name)).toContain("featured")
    })

    test("reads from disk once the editor update is replaced by a saved change", async () => {
      const index = await analyzerFor({
        "app/views/posts/_card.html.erb": "<div></div>",
        "app/views/shared/_header.html.erb": "<header></header>",
        "app/views/posts/index.html.erb": `<%= render "posts/card" %>`,
      })

      const caller = "app/views/posts/index.html.erb"

      index.handleChange(uriFor(caller), `<%= render "posts/card" %>`)

      writeFileSync(join(root, caller), `<%= render "shared/header" %>`, "utf-8")

      index.handleChange(uriFor(caller))

      expect(index.callers?.callersOf("app/views/shared/_header.html.erb").map(site => site.caller)).toEqual([caller])
      expect(index.callers?.callersOf("app/views/posts/_card.html.erb")).toEqual([])
    })

    test("reads from disk when no source is given", async () => {
      const index = await analyzerFor()

      writeFileSync(join(root, "app/views/posts/_card.html.erb"), `<%# locals: (post:, rank: 1) %>\n`, "utf-8")

      expect(index.handleChange(uriFor("app/views/posts/_card.html.erb"))).toBe(true)
      expect(index.partials?.lookup("posts/card", undefined)?.locals.map(local => local.name)).toContain("rank")
    })

    test("picks up a render call added to a template", async () => {
      const index = await analyzerFor()
      const uri = uriFor("app/views/posts/index.html.erb")

      index.handleChange(uri, `<%= render "shared/header" %>\n`)

      expect(index.callers?.contextOf("app/views/shared/_header.html.erb")).toBeDefined()
    })

    test("ignores a document outside the project", async () => {
      const index = await analyzerFor()

      expect(index.handleChange("file:///elsewhere/_card.html.erb", `<article></article>`)).toBe(false)
    })

    test("ignores a file that is not a template", async () => {
      const index = await analyzerFor()

      expect(index.handleChange(uriFor("app/views/posts/card.rb"), `class Card; end`)).toBe(false)
    })

    test.each([
      ["moves into a detached block", `<html></html>`, `<% content_for :aside do %><html></html><% end %>`],
      ["is removed", `<html></html>`, `<p></p>`],
      ["is added", `<p></p>`, `<html></html>`],
    ])("lands in the same state as a full index when the document root %s", async (_change, before, after) => {
      const card = "app/views/posts/_card.html.erb"
      const entry = { "app/views/posts/index.html.erb": `<div><%= render "posts/card" %></div>` }

      const index = await analyzerFor({ ...entry, [card]: before })
      const contextBefore = index.callers?.contextOf(card)

      writeFileSync(join(root, card), after, "utf-8")

      const expected = new ProjectIndex({ root, backend: Herb, resolveLayouts: false })
      await expected.indexAll()

      expect(contextBefore).not.toEqual(expected.callers?.contextOf(card))

      index.handleChange(uriFor(card), after)

      expect(index.callers?.contextOf(card)).toEqual(expected.callers?.contextOf(card))
      expect(index.callers?.toJSON()).toEqual(expected.callers?.toJSON())
    })

    test("reports a change when only the document root of a layout changed", async () => {
      const layout = "app/views/layouts/application.html.erb"
      const entry = "app/views/posts/index.html.erb"
      const before = `<div><html></html><%= yield %></div>`
      const after = `<div><span></span><%= yield %></div>`

      const index = await analyzerFor({ [layout]: before, [entry]: `<p></p>` }, true)

      expect(index.callers?.contextOf(entry).resolved).toBe(true)

      expect(index.handleChange(uriFor(layout), after)).toBe(true)
      expect(index.callers?.contextOf(entry).resolved).toBe(false)

      expect(index.handleChange(uriFor(layout), after)).toBe(false)

      expect(index.handleChange(uriFor(layout), before)).toBe(true)
      expect(index.callers?.contextOf(entry).resolved).toBe(true)
    })
  })

  describe("remove", () => {
    test("drops the document root and the root tags of the template", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.html.erb": `<h1></h1>`,
        "app/views/posts/print.html.erb": `<html><%= yield :title %></html>`,
      })

      const print = "app/views/posts/print.html.erb"

      rmSync(join(root, print))

      const reindexed = new ProjectIndex({ root, backend: Herb })
      await reindexed.indexAll()

      expect(index.remove(uriFor(print))).toBe(true)
      expect(index.callers?.toJSON()).toEqual(reindexed.callers?.toJSON())
      expect(index.remove(uriFor(print))).toBe(false)
    })

    test("drops the partial from the index", async () => {
      const index = await analyzerFor()

      expect(index.remove(uriFor("app/views/posts/_card.html.erb"))).toBe(true)
      expect(index.partials?.lookup("posts/card", undefined)?.file).toBeUndefined()
    })

    test("re-resolves callers of a removed candidate to the surviving one", async () => {
      const index = await analyzerFor({
        "app/views/posts/_card.html.erb": "<div></div>",
        "app/views/posts/_card.turbo_stream.erb": "<div></div>",
        "app/views/posts/index.turbo_stream.erb": `<%= render "posts/card" %>`,
      })

      const turbo = "app/views/posts/_card.turbo_stream.erb"
      const html = "app/views/posts/_card.html.erb"

      expect(index.callers?.callersOf(turbo).map(site => site.caller)).toEqual(["app/views/posts/index.turbo_stream.erb"])

      index.remove(uriFor(turbo))

      expect(index.callers?.callersOf(html).map(site => site.caller)).toEqual(["app/views/posts/index.turbo_stream.erb"])
    })

    test("re-resolves from the editor's source instead of the saved file", async () => {
      const index = await analyzerFor({
        "app/views/posts/_card.html.erb": "<div></div>",
        "app/views/posts/_card.turbo_stream.erb": "<div></div>",
        "app/views/shared/_header.html.erb": "<div></div>",
        "app/views/posts/index.turbo_stream.erb": `<%= render "posts/card" %>`,
      })

      const caller = "app/views/posts/index.turbo_stream.erb"

      index.handleChange(uriFor(caller), `<%= render "posts/card" %><%= render "shared/header" %>`)

      expect(index.callers?.callersOf("app/views/shared/_header.html.erb").map(site => site.caller)).toEqual([caller])

      index.remove(uriFor("app/views/posts/_card.turbo_stream.erb"))

      expect(index.callers?.callersOf("app/views/shared/_header.html.erb").map(site => site.caller)).toEqual([caller])
    })

    test("keeps the unresolved render count when re-resolving a caller", async () => {
      const index = await analyzerFor({
        "app/views/posts/_card.html.erb": "<div></div>",
        "app/views/posts/_card.turbo_stream.erb": "<div></div>",
        "app/views/posts/index.turbo_stream.erb": `<%= render "posts/card" %><%= render "posts/missing" %>`,
      })

      expect(index.callers?.unresolvedRenderCount).toBe(1)

      index.remove(uriFor("app/views/posts/_card.turbo_stream.erb"))

      expect(index.callers?.unresolvedRenderCount).toBe(1)
    })

    test("keeps the layout context of a caller it re-resolves", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= render "posts/card" %><%= yield %></body>`,
        "app/views/posts/_card.html.erb": "<div></div>",
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"

      expect(index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.via)).toEqual(["layout"])

      index.remove(uriFor("app/views/posts/_card.html.erb"))

      expect(index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.caller)).toEqual([layout])
    })

    test("drops the layout edge when the layout stops yielding", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"

      expect(index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.caller)).toEqual([layout])

      index.handleChange(uriFor(layout), `<body></body>`)

      expect(index.callers?.callersOf("app/views/posts/index.html.erb")).toEqual([])
    })

    test("restores the layout edge when the layout yields again", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"
      const callers = () => index.callers?.callersOf("app/views/posts/index.html.erb")
      const before = callers()

      expect(index.handleChange(uriFor(layout), `<body></body>`)).toBe(true)
      expect(callers()).toEqual([])

      expect(index.handleChange(uriFor(layout))).toBe(true)
      expect(index.handleChange(uriFor(layout))).toBe(false)
      expect(callers()).toEqual(before)
    })

    test("adds layout edges only to the views using the layout that starts to yield", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/layouts/posts.html.erb": `<body></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
        "app/views/home/index.html.erb": `<h1></h1>`,
      }, true)

      const callersOf = (file: string) => index.callers?.callersOf(file).map(site => site.caller)

      expect(callersOf("app/views/posts/index.html.erb")).toEqual([])
      expect(index.handleChange(uriFor("app/views/layouts/posts.html.erb"), `<main><%= yield %></main>`)).toBe(true)
      expect(callersOf("app/views/posts/index.html.erb")).toEqual(["app/views/layouts/posts.html.erb"])
      expect(callersOf("app/views/home/index.html.erb")).toEqual(["app/views/layouts/application.html.erb"])
    })

    describe("compared to a full reindex", () => {
      const layout = "app/views/layouts/application.html.erb"
      const view = "app/views/posts/index.html.erb"

      function write(path: string, contents: string): void {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), contents, "utf-8")
      }

      async function expectFullReindex(index: ProjectIndex, files: string[]): Promise<void> {
        const expected = new ProjectIndex({ root, backend: Herb, resolveLayouts: true })

        await expected.indexAll()

        for (const file of files) {
          expect(index.callers?.callersOf(file)).toEqual(expected.callers?.callersOf(file))
        }
      }

      test("adds the layout edge of a view added after the initial index", async () => {
        const index = await analyzerFor({ [layout]: `<body><%= yield %></body>\n` }, true)

        write(view, `<p></p>\n`)

        expect(index.handleChange(uriFor(view))).toBe(true)
        expect(index.handleChange(uriFor(view))).toBe(false)
        expect(index.callers?.callersOf(view).map(site => site.caller)).toEqual([layout])
        await expectFullReindex(index, [view])

        expect(index.remove(uriFor(view))).toBe(true)
        expect(index.handleChange(uriFor(view))).toBe(true)
        await expectFullReindex(index, [view])
      })

      test("adds the unsaved yield of a layout to a view added after the initial index", async () => {
        const index = await analyzerFor({ [layout]: `<body></body>\n` }, true)

        write(view, `<p></p>\n`)
        index.handleChange(uriFor(layout), `<main><%= yield %></main>\n`)

        expect(index.handleChange(uriFor(view))).toBe(true)
        expect(index.callers?.callersOf(view).map(site => site.ancestors)).toEqual([["main"]])
      })

      test("detaches views from their layout when a more specific layout without a yield is added", async () => {
        const posts = "app/views/layouts/posts.html.erb"
        const index = await analyzerFor({ [layout]: `<body><%= yield %></body>\n`, [view]: `<p></p>\n` }, true)

        write(posts, `<main></main>\n`)

        expect(index.handleChange(uriFor(posts))).toBe(true)
        expect(index.handleChange(uriFor(posts))).toBe(false)
        expect(index.callers?.callersOf(view)).toEqual([])
        await expectFullReindex(index, [view])
      })

      test("reports no change when an added layout is not used by any view", async () => {
        const comments = "app/views/layouts/comments.html.erb"
        const index = await analyzerFor({ [layout]: `<body><%= yield %></body>\n`, [view]: `<p></p>\n` }, true)

        write(comments, `<body></body>\n`)

        expect(index.handleChange(uriFor(comments))).toBe(false)
        await expectFullReindex(index, [view])
      })

      test("moves views to the next matching layout when their layout is deleted", async () => {
        const posts = "app/views/layouts/posts.html.erb"
        const index = await analyzerFor({ [layout]: `<body><%= yield %></body>\n`, [posts]: `<main><%= yield %></main>\n`, [view]: `<p></p>\n` }, true)

        rmSync(join(root, posts))

        expect(index.remove(uriFor(posts))).toBe(true)
        expect(index.remove(uriFor(posts))).toBe(false)
        expect(index.callers?.callersOf(view).map(site => site.caller)).toEqual([layout])
        await expectFullReindex(index, [view])
      })

      test("reports no change and keeps the contexts for an unchanged template that renders partials", async () => {
        const row = "app/views/posts/_row.html.erb"
        const index = await analyzerFor({
          "app/views/posts/show.html.erb": `<table><%= render "posts/row" %></table>\n`,
          [view]: `<table><%= render "posts/row", post: post %></table><%= render "posts/missing" %>\n`,
          [row]: `<tr></tr>\n`,
        }, true)
        const context = index.callers?.contextOf(row)

        expect(index.handleChange(uriFor(view))).toBe(false)
        expect(index.callers?.contextOf(row)).toBe(context)
        await expectFullReindex(index, [row])
      })

      test("forgets the edges of an unsaved layout that is missing on disk", async () => {
        const index = await analyzerFor({ [view]: `<p></p>\n` }, true)

        index.handleChange(uriFor(layout), `<body><%= yield %></body>\n`)

        expect(index.callers?.callersOf(view)).toHaveLength(1)
        expect(index.forget(uriFor(layout))).toBe(true)
        expect(index.forget(uriFor(layout))).toBe(false)
        expect(index.callers?.callersOf(view)).toEqual([])
      })

      test("moves views back to the saved layout when an unsaved layout is missing on disk", async () => {
        const posts = "app/views/layouts/posts.html.erb"
        const index = await analyzerFor({ [layout]: `<body><%= yield %></body>\n`, [view]: `<p></p>\n` }, true)

        index.handleChange(uriFor(posts), `<main><%= yield %></main>\n`)

        expect(index.forget(uriFor(posts))).toBe(true)
        await expectFullReindex(index, [view])
      })

      test("forgets an unsaved partial that is missing on disk", async () => {
        const row = "app/views/posts/_row.html.erb"
        const index = await analyzerFor({ [view]: `<p></p>\n` }, true)

        index.handleChange(uriFor(row), `<tr></tr>\n`)

        expect(index.forget(uriFor(row))).toBe(true)
        expect(index.partials?.size).toBe(0)
      })
    })

    test("does not restore the layout edge of a deleted view", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
        "app/views/posts/show.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"

      index.handleChange(uriFor(layout), `<body></body>`)
      index.remove(uriFor("app/views/posts/index.html.erb"))
      index.handleChange(uriFor(layout))

      expect(index.callers?.callersOf("app/views/posts/index.html.erb")).toEqual([])
      expect(index.callers?.callersOf("app/views/posts/show.html.erb").map(site => site.caller)).toEqual([layout])
    })

    test("does not add layout edges when layouts are not resolved", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      })

      expect(index.handleChange(uriFor("app/views/layouts/application.html.erb"))).toBe(false)
      expect(index.callers?.callersOf("app/views/posts/index.html.erb")).toEqual([])
    })

    test("keeps the layout edge when the layout changes around its yield", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"

      expect(index.handleChange(uriFor(layout), `<body><%= yield %></body>`)).toBe(false)
      expect(index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.caller)).toEqual([layout])
    })

    test("records the encoding of the ancestors", async () => {
      const index = await analyzerFor({
        "app/views/posts/index.html.erb": `<math><annotation-xml encoding="text/html"><%= render "posts/note" %></annotation-xml></math>`,
        "app/views/posts/_note.html.erb": `<p></p>`,
      }, true)

      expect(index.callers?.callersOf("app/views/posts/_note.html.erb").map(site => site.ancestorAttributes)).toEqual([[{}, { encoding: "text/html" }]])
    })

    test("refreshes the ancestor attributes when only those change in the layout", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body class="one"><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"
      const attributes = () => index.callers?.callersOf("app/views/posts/index.html.erb").map(site => site.ancestorAttributes)

      expect(attributes()).toEqual([[{ class: "one" }]])

      expect(index.handleChange(uriFor(layout), `<body class="two"><%= yield %></body>`)).toBe(true)
      expect(attributes()).toEqual([[{ class: "two" }]])
    })

    test("refreshes the known ancestors when a wrapper appears around the yield in the layout", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"
      const placements = () => index.callers?.callersOf("app/views/posts/index.html.erb").map(({ ancestors, opaqueAt, detached }) => ({ ancestors, opaqueAt, detached }))

      expect(placements()).toEqual([{ ancestors: ["body"] }])

      expect(index.handleChange(uriFor(layout), `<body><%= card do %><%= yield %><% end %></body>`)).toBe(true)
      expect(placements()).toEqual([{ ancestors: ["body"], opaqueAt: 1 }])
    })

    test("refreshes the call site when the yield in the layout moves into a detached block", async () => {
      const index = await analyzerFor({
        "app/views/layouts/application.html.erb": `<body><%= yield %></body>`,
        "app/views/posts/index.html.erb": `<h1></h1>`,
      }, true)

      const layout = "app/views/layouts/application.html.erb"
      const placements = () => index.callers?.callersOf("app/views/posts/index.html.erb").map(({ ancestors, opaqueAt, detached }) => ({ ancestors, opaqueAt, detached }))

      expect(placements()).toEqual([{ ancestors: ["body"] }])

      expect(index.handleChange(uriFor(layout), `<body><% content_for :main do %><%= yield %><% end %></body>`)).toBe(true)
      expect(placements()).toEqual([{ ancestors: [], detached: true }])
    })

    test("reports a change when only the root tags of a template changed", async () => {
      const index = await analyzerFor({ "app/views/posts/index.html.erb": `<div><%= yield :aside %></div>` })
      const uri = uriFor("app/views/posts/index.html.erb")

      expect(index.handleChange(uri, `<section><%= yield :aside %></section>`)).toBe(true)
      expect(index.handleChange(uri, `<section class="wide"><%= yield :aside %></section>`)).toBe(false)
      expect(index.remove(uri)).toBe(true)
      expect(index.remove(uri)).toBe(false)
    })

    test("refreshes the root tags of a changed template", async () => {
      const index = await analyzerFor()
      const card = "app/views/posts/_card.html.erb"

      expect(index.callers?.rootsOf(card).tags).toEqual(["article"])

      index.handleChange(uriFor(card), `<% content_for :aside do %><article></article><% end %><section></section>`)

      expect(index.callers?.rootsOf(card).tags).toEqual(["section"])
    })

    test("says nothing changed for a file it never indexed", async () => {
      const index = await analyzerFor()

      expect(index.remove("file:///elsewhere/_card.html.erb")).toBe(false)
    })
  })

  describe("without an index", () => {
    test("stays quiet rather than throwing", async () => {
      const index = new ProjectIndex({ root: projectWith(FILES), backend: Herb })

      expect(index.partials).toBeUndefined()
      expect(index.callers).toBeUndefined()
      expect(index.handleChange(uriFor("app/views/posts/_card.html.erb"), `<article></article>`)).toBe(false)
      expect(index.remove(uriFor("app/views/posts/_card.html.erb"))).toBe(false)
    })
  })
})
