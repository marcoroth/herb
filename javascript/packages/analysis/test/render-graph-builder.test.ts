import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"

import { beforeAll, afterEach, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { RenderGraph } from "../src/render-graph"
import { knownAncestors, strictLocalsDeclaration } from "../src/render-graph-utils"

import { buildPartialIndex } from "../src/partial-index-builder"
import { buildRenderGraph } from "../src/render-graph-builder"

const projects: string[] = []

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "herb-render-graph-"))

  projects.push(root)

  for (const [path, contents] of Object.entries(files)) {
    const file = join(root, path)

    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents, "utf-8")
  }

  return root
}

async function indexFor(files: Record<string, string>) {
  const root = project(files)
  const partials = await buildPartialIndex(Herb, root)

  return { callers: await buildRenderGraph(Herb, root, partials), partials }
}

beforeAll(async () => {
  await Herb.load()
})

afterEach(() => {
  while (projects.length > 0) {
    rmSync(projects.pop()!, { recursive: true, force: true })
  }
})

describe("buildRenderGraph", () => {
  test("collects the local that an object or collection render passes", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1></h1>`,
      "app/views/posts/index.html.erb": [
        `<%= render partial: "posts/card", object: @post %>`,
        `<%= render partial: "posts/card", collection: @posts, as: :post %>`,
        `<%= render partial: "posts/card", object: @post, as: "entry" %>`,
        `<%= render partial: "posts/card", object: @post, as: name %>`,
        `<%= render "posts/card" %>`,
      ].join("\n"),
    })

    expect(callers.callersOf("app/views/posts/_card.html.erb").map(callSite => callSite.objectLocal)).toEqual(["card", "post", "entry", undefined, undefined])
  })

  test("collects the locals every call site passes", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: @post.title %>`,
      "app/views/home/show.html.erb": `<%= render "posts/card", title: "Hi", footer: true %>`,
    })

    const inferred = callers.inferSignature("app/views/posts/_card.html.erb")

    expect(inferred.locals.map(local => local.name)).toEqual(["footer", "title"])
    expect(inferred.callSiteCount).toBe(2)
    expect(inferred.keywordRest).toBe(false)
  })

  test("resolves a partial named relative to the rendering template", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "card", title: @post.title %>`,
    })

    expect(callers.inferSignature("app/views/posts/_card.html.erb").locals.map(local => local.name)).toEqual(["title"])
  })

  test("counts a dynamic partial name as unresolved and asks for keyword rest", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: "Hi" %>\n<%= render "posts/#{@kind}" %>`,
    })

    const inferred = callers.inferSignature("app/views/posts/_card.html.erb")

    expect(callers.unresolvedRenderCount).toBe(1)
    expect(inferred.locals.map(local => local.name)).toEqual(["title"])
    expect(inferred.keywordRest).toBe(true)
  })

  test("counts an implicit object render as unresolved", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_post.html.erb": `<h1><%= post.title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render @posts %>`,
    })

    expect(callers.unresolvedRenderCount).toBe(1)
  })

  test("ignores a render whose partial does not exist", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/missing" %>`,
    })

    expect(callers.callersOf("app/views/posts/_card.html.erb")).toEqual([])
    expect(callers.unresolvedRenderCount).toBe(1)
  })

  test("records a partial rendered with no locals", async () => {
    const { callers } = await indexFor({
      "app/views/shared/_footer.html.erb": `<footer>hi</footer>`,
      "app/views/posts/index.html.erb": `<%= render "shared/footer" %>`,
    })

    const inferred = callers.inferSignature("app/views/shared/_footer.html.erb")

    expect(inferred.locals).toEqual([])
    expect(inferred.callSiteCount).toBe(1)
  })

  test("finds call sites inside other partials", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/_list.html.erb": `<%= render "posts/card", title: "Nested" %>`,
    })

    expect(callers.callersOf("app/views/posts/_card.html.erb").map(site => site.caller)).toEqual([
      "app/views/posts/_list.html.erb",
    ])
  })

  test("finds call sites in postfix conditionals and ternaries", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1></h1>`,
      "app/views/posts/_empty.html.erb": `<p></p>`,
      "app/views/posts/index.html.erb": [
        `<%= render "posts/card", post: post if post %>`,
        `<%= render "posts/empty" unless post %>`,
        `<%= post ? render("posts/card", index: index) : (render "posts/empty", title: "None") %>`,
      ].join("\n"),
    })

    expect(callers.callersOf("app/views/posts/_card.html.erb").map(callSite => callSite.locals)).toEqual([["post"], ["index"]])
    expect(callers.callersOf("app/views/posts/_empty.html.erb").map(callSite => callSite.locals)).toEqual([[], ["title"]])
  })

  test("reports no call sites for a partial nothing renders", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_orphan.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<h1>nothing</h1>`,
    })

    expect(callers.inferSignature("app/views/posts/_orphan.html.erb").callSiteCount).toBe(0)
  })

  test("survives a round trip through JSON", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: "Hi" %>`,
    })

    const restored = await import("../src/render-graph").then(module => module.RenderGraph.from(JSON.parse(JSON.stringify(callers))))

    expect(restored.inferSignature("app/views/posts/_card.html.erb").locals.map(local => local.name)).toEqual(["title"])
  })

  test("scans additional templates from include patterns", async () => {
    const root = project({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/legacy.rhtml": `<%= render "posts/card", author: "me" %>`,
    })

    const partials = await buildPartialIndex(Herb, root)
    const withoutInclude = await buildRenderGraph(Herb, root, partials)
    const withInclude = await buildRenderGraph(Herb, root, partials, { include: ["**/*.rhtml"] })

    expect(withoutInclude.inferSignature("app/views/posts/_card.html.erb").locals).toEqual([])
    expect(withInclude.inferSignature("app/views/posts/_card.html.erb").locals.map(local => local.name)).toEqual(["author"])
  })

  test("treats an excluded template as incompleteness rather than absence", async () => {
    const root = project({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: "Hi" %>`,
      "app/views/legacy/old.html.erb": `<%= render "posts/card", legacy: true %>`,
    })

    const partials = await buildPartialIndex(Herb, root)
    const callers = await buildRenderGraph(Herb, root, partials, { exclude: ["app/views/legacy/**"] })

    expect(callers.skippedFileCount).toBe(1)
    expect(callers.isComplete).toBe(false)
    expect(callers.inferSignature("app/views/posts/_card.html.erb").keywordRest).toBe(true)
  })

  test("is complete when nothing is skipped and every render resolves", async () => {
    const { callers } = await indexFor({
      "app/views/posts/_card.html.erb": `<h1><%= title %></h1>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: "Hi" %>`,
    })

    expect(callers.isComplete).toBe(true)
    expect(callers.inferSignature("app/views/posts/_card.html.erb").keywordRest).toBe(false)
  })
})

describe("render call names", () => {
  const ROW = "app/views/posts/_row.html.erb"
  const CARD = "app/views/posts/_card.html.erb"

  async function placementsFor(source: string) {
    const { callers } = await indexFor({
      "app/views/posts/index.html.erb": source,
      [ROW]: `<li></li>`,
      [CARD]: `<b></b>`,
    })

    const placements = (file: string) => callers.callersOf(file).map(({ ancestors, detached }) => ({ ancestors, detached: detached ?? false }))

    return { row: placements(ROW), card: placements(CARD), unresolved: callers.unresolvedRenderCount }
  }

  test("a positional name wins over a local called partial", async () => {
    expect(await placementsFor(`<ul><%= render "posts/row", partial: "posts/card" %></ul>`)).toEqual({
      row: [{ ancestors: ["ul"], detached: false }],
      card: [],
      unresolved: 0,
    })
  })

  test.each([
    ["if", `<ul><%= render "posts/row" do %>x<% end if a? %></ul>`],
    ["unless", `<ul><%= render partial: "posts/row" do %>x<% end unless a? %></ul>`],
  ])("resolves a render with a block and a trailing %s", async (_name, source) => {
    expect(await placementsFor(source)).toEqual({
      row: [{ ancestors: ["ul"], detached: false }],
      card: [],
      unresolved: 0,
    })
  })

  test("records a render without output as detached", async () => {
    expect(await placementsFor(`<ul><% render "posts/row" %></ul>`)).toEqual({
      row: [{ ancestors: [], detached: true }],
      card: [],
      unresolved: 0,
    })
  })

  test("doesn't guess a partial from the name of a variable", async () => {
    expect(await placementsFor(`<ul><%= render partial: row %></ul>`)).toEqual({ row: [], card: [], unresolved: 1 })
  })
})

describe("unknown wrappers", () => {
  const ROW = "app/views/posts/_row.html.erb"

  async function chainsFor(source: string) {
    const { callers } = await indexFor({
      "app/views/layouts/application.html.erb": `<html><body><%= yield %></body></html>`,
      "app/views/posts/index.html.erb": source,
      [ROW]: `<li></li>`,
    })

    const { chains, resolved } = callers.contextOf(ROW)

    return { resolved, chains: chains.map(chain => ({ tags: chain.tags, known: knownAncestors(chain) })) }
  }

  const uncertain = { resolved: true, chains: [{ tags: ["html", "body", "ul"], known: [] }] }

  test.each([
    ["an output block helper", `<ul><%= sortable do %><%= render "posts/row" %><% end %></ul>`],
    ["an output block helper with braces", `<ul><%= sortable { %><%= render "posts/row" %><% } %></ul>`],
    ["a component block", `<ul><%= render ListComponent.new do %><%= render "posts/row" %><% end %></ul>`],
    ["a render layout block", `<ul><%= render layout: "posts/wrap" do %><%= render "posts/row" %><% end %></ul>`],
    ["a content_tag with a dynamic name", `<ul><%= content_tag @tag do %><%= render "posts/row" %><% end %></ul>`],
    ["a tag with a dynamic name", `<ul><<%= @tag %>><%= render "posts/row" %></<%= @tag %>></ul>`],
    ["a tag named by a yield", `<ul><<%= yield :tag %>><%= render "posts/row" %></<%= yield :tag %>></ul>`],
    ["a conditional element", `<ul><% if link? %><a href="/"><% end %><%= render "posts/row" %><% if link? %></a><% end %></ul>`],
    ["branches opening different elements", `<ul><% if a? %><div><% else %><span><% end %><%= render "posts/row" %><% if a? %></div><% else %></span><% end %></ul>`],
    ["an unclosed element", `<ul><section><%= render "posts/row" %></ul>`],
  ])("stops the known ancestors at %s", async (_name, source) => {
    expect(await chainsFor(source)).toEqual(uncertain)
  })

  test.each([
    ["an iteration block", `<ul><% @posts.each do |post| %><%= render "posts/row" %><% end %></ul>`],
    ["a conditional", `<ul><% if any? %><%= render "posts/row" %><% end %></ul>`],
    ["a closed wrapper", `<ul><%= sortable do %><b></b><% end %><%= render "posts/row" %></ul>`],
    ["a preceding render", `<ul><%= render "posts/row" %></ul>`],
  ])("keeps the known ancestors through %s", async (_name, source) => {
    expect(await chainsFor(source)).toEqual({
      resolved: true,
      chains: [{ tags: ["html", "body", "ul"], known: ["html", "body", "ul"] }],
    })
  })

  test("knows the element a conditional open tag opens either way", async () => {
    expect(await chainsFor(`<% if a? %><ul class="a"><% else %><ul><% end %><%= render "posts/row" %></ul>`)).toEqual({
      resolved: true,
      chains: [{ tags: ["html", "body", "ul"], known: ["html", "body", "ul"] }],
    })
  })

  test("knows the elements inside a wrapper again", async () => {
    expect(await chainsFor(`<div><%= card do %><ul><%= render "posts/row" %></ul><% end %></div>`)).toEqual({
      resolved: true,
      chains: [{ tags: ["html", "body", "div", "ul"], known: ["ul"] }],
    })
  })

  test("carries a wrapper through an intermediate partial", async () => {
    const { callers } = await indexFor({
      "app/views/layouts/application.html.erb": `<html><body><%= yield %></body></html>`,
      "app/views/posts/index.html.erb": `<div><%= card do %><%= render "posts/list" %><% end %></div>`,
      "app/views/posts/_list.html.erb": `<ul><%= render "posts/row" %></ul>`,
      [ROW]: `<li></li>`,
    })

    const { chains } = callers.contextOf(ROW)

    expect(chains.map(chain => [chain.tags, knownAncestors(chain)])).toEqual([[["html", "body", "div", "ul"], ["ul"]]])
  })

  test("carries a wrapper around a layout's yield", async () => {
    const { callers } = await indexFor({
      "app/views/layouts/application.html.erb": `<html><body><%= shell do %><%= yield %><% end %></body></html>`,
      "app/views/posts/index.html.erb": `<ul></ul>`,
    })

    const { chains } = callers.contextOf("app/views/posts/index.html.erb")

    expect(chains.map(chain => [chain.tags, knownAncestors(chain)])).toEqual([[["html", "body"], []]])
  })

  test("keeps a wrapped and a direct call site apart", async () => {
    expect(await chainsFor(`<ul><%= render "posts/row" %><%= sortable do %><%= render "posts/row" %><% end %></ul>`)).toEqual({
      resolved: true,
      chains: [
        { tags: ["html", "body", "ul"], known: ["html", "body", "ul"] },
        { tags: ["html", "body", "ul"], known: [] },
      ],
    })
  })

  test("doesn't take elements inside a wrapper for the template's roots", async () => {
    const { callers } = await indexFor({ [ROW]: `<%= card do %><li></li><% end %>` })

    expect(callers.rootsOf(ROW)).toEqual({ tags: [], conditionalTags: [], renders: [], resolved: false })
  })
})

describe("detached blocks", () => {
  const META = "app/views/shared/_meta.html.erb"

  async function contextFor(source: string) {
    const { callers } = await indexFor({
      "app/views/layouts/application.html.erb": `<html><head><%= yield :head %></head><body><%= yield %></body></html>`,
      "app/views/posts/index.html.erb": source,
      [META]: `<meta name="a">`,
    })

    return { callers, context: callers.contextOf(META) }
  }

  test.each([
    ["content_for", `<div><% content_for :head do %><%= render "shared/meta" %><% end %></div>`],
    ["content_for with parentheses", `<div><% content_for(:head) do %><%= render "shared/meta" %><% end %></div>`],
    ["provide", `<div><% provide :head do %><%= render "shared/meta" %><% end %></div>`],
    ["provide with a splat", `<div><% provide *arguments do %><%= render "shared/meta" %><% end %></div>`],
    ["capture with a spaced negation", `<div><% capture ! hidden do %><%= render "shared/meta" %><% end %></div>`],
    ["content_for with a spaced negation", `<div><% content_for ! @hidden ? :head : :aside do %><%= render "shared/meta" %><% end %></div>`],
    ["an assigned capture", `<div><% meta = capture do %><%= render "shared/meta" %><% end %></div>`],
    ["a helper after another statement", `<div><% title = "Posts"; content_for :head do %><%= render "shared/meta" %><% end %></div>`],
    ["a helper with an iterator in its arguments", `<div><% content_for :head, posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["a block opened inside a helper's block", `<div><% content_for(:head) { posts.each do %><%= render "shared/meta" %><% end } %></div>`],
    ["a capture assigned to an index", `<div><% metas["shared"] = capture do %><%= render "shared/meta" %><% end %></div>`],
    ["a capture passed as an argument", `<div><% card :posts, meta: capture { %><%= render "shared/meta" %><% } %></div>`],
    ["a memoized capture", `<div><% @meta ||= capture do %><%= render "shared/meta" %><% end %></div>`],
  ])("drops the ancestors around %s", async (_name, source) => {
    const { context } = await contextFor(source)

    expect(context.resolved).toBe(false)
    expect(context.chains.map(chain => chain.tags)).toEqual([[]])
  })

  test("keeps the ancestors inside the block", async () => {
    const { context } = await contextFor(`<div><% content_for :head do %><noscript><%= render "shared/meta" %></noscript><% end %></div>`)

    expect(context.resolved).toBe(false)
    expect(context.chains.map(chain => chain.tags)).toEqual([["noscript"]])
  })

  test("resumes with the surrounding ancestors after the block", async () => {
    const { context } = await contextFor(`<div><% content_for :head do %><b></b><% end %><%= render "shared/meta" %></div>`)

    expect(context.resolved).toBe(true)
    expect(context.chains.map(chain => chain.tags)).toEqual([["html", "body", "div"]])
  })

  test.each([
    ["a helper that only ends in the name", `<div><% my_content_for :head do %><%= render "shared/meta" %><% end %></div>`],
    ["a call on a receiver", `<div><% capture.each do %><%= render "shared/meta" %><% end %></div>`],
    ["an assignment to a variable named like a helper", `<div><% capture = posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["an operator assignment to a variable named like a helper", `<div><% provide += posts.map do %><%= render "shared/meta" %><% end %></div>`],
    ["a subtraction on a variable named like a helper", `<div><% capture - posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["an append on a variable named like a helper", `<div><% capture << posts.map do %><%= render "shared/meta" %><% end %></div>`],
    ["a logical or on a variable named like a helper", `<div><% capture || posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["a logical or without a space on a variable named like a helper", `<div><% capture ||posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["a logical and without a space on a variable named like a helper", `<div><% capture &&posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["an or on a variable named like a helper", `<div><% capture or posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["an and on a variable named like a helper", `<div><% capture and posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["a call chained onto a helper", `<div><% content_for(:head).then do %><%= render "shared/meta" %><% end %></div>`],
    ["a lambda in a call that mentions a name starting like a helper", `<div><% field :provider, hint: -> do %><%= render "shared/meta" %><% end %></div>`],
    ["a helper in the arguments of the call", `<div><% wrap content_for(:head) do %><%= render "shared/meta" %><% end %></div>`],
    ["an inequality on a variable named like a helper", `<div><% capture != posts.each do %><%= render "shared/meta" %><% end %></div>`],
    ["a negated match on a variable named like a helper", `<div><% capture !~ posts.each do %><%= render "shared/meta" %><% end %></div>`],
  ])("keeps the ancestors around %s", async (_name, source) => {
    const { context } = await contextFor(source)

    expect(context.chains.map(chain => chain.tags)).toEqual([["html", "body", "div"]])
  })

  test("doesn't take elements inside the block for the template's roots", async () => {
    const { callers } = await indexFor({ [META]: `<% content_for :head do %><meta><% end %><p></p>` })

    expect(callers.rootsOf(META)).toEqual({ tags: ["p"], conditionalTags: [], renders: [], resolved: true })
  })

  test("survives a round trip through JSON", async () => {
    const { callers } = await contextFor(`<div><% content_for :head do %><%= card do %><%= render "shared/meta" %><% end %><% end %></div>`)
    const restored = RenderGraph.from(JSON.parse(JSON.stringify(callers)))

    expect(restored.callersOf(META)).toEqual(callers.callersOf(META))
    expect(restored.callersOf(META).map(({ ancestors, opaqueAt, detached }) => ({ ancestors, opaqueAt, detached }))).toEqual([
      { ancestors: [], opaqueAt: 0, detached: true },
    ])
  })
})

describe("render call edge cases", () => {
  const ENTRY = "app/views/posts/index.html.erb"
  const PARTIAL = "app/views/posts/_row.html.erb"

  async function graphFor(files: Record<string, string>) {
    const root = project({ [PARTIAL]: "<li></li>", ...files })

    return buildRenderGraph(Herb, root, await buildPartialIndex(Herb, root))
  }

  test.each(["rescue", "else", "ensure"])("treats a render block with only %s contents as an unknown wrapper", async (clause) => {
    const graph = await graphFor({ [ENTRY]: `<div><%= render layout: "posts/box" do %><% ${clause} %><%= render "posts/row" %><% end %></div>` })

    expect(graph.callersOf(PARTIAL).map(({ ancestors, opaqueAt }) => ({ ancestors, opaqueAt }))).toEqual([{ ancestors: ["div"], opaqueAt: 1 }])
  })

  test("resolves a partial name split across lines", async () => {
    const graph = await graphFor({ [ENTRY]: `<ul><%= render "posts/\\\nrow" %></ul>` })

    expect(graph.callersOf(PARTIAL).map(site => site.ancestors)).toEqual([["ul"]])
    expect(graph.unresolvedRenderCount).toBe(0)
  })

  test("doesn't guess a partial from an expression split across lines", async () => {
    const graph = await graphFor({ [ENTRY]: `<ul><%= render partial: row_for(\n  post\n) %></ul>` })

    expect(graph.callersOf(PARTIAL)).toEqual([])
    expect(graph.unresolvedRenderCount).toBe(1)
  })

  test("doesn't take a partial for a document when its html element is in a detached block", async () => {
    const graph = await graphFor({
      [PARTIAL]: `<% content_for :frame do %><html></html><% end %><li></li>`,
      [ENTRY]: `<ul><%= render "posts/row" %></ul>`,
    })

    expect(graph.contextOf(PARTIAL).chains.map(chain => chain.tags)).toEqual([["ul"]])
  })
})

describe("strictLocalsDeclaration", () => {
  test("names every local as optional", () => {
    expect(strictLocalsDeclaration({ locals: [{ name: "title", required: false }, { name: "body", required: false }], callSiteCount: 2, keywordRest: false })).toBe(
      `<%# locals: (title: nil, body: nil) %>`,
    )
  })

  test("appends keyword rest when the caller set is incomplete", () => {
    expect(strictLocalsDeclaration({ locals: [{ name: "title", required: false }], callSiteCount: 1, keywordRest: true })).toBe(
      `<%# locals: (title: nil, **) %>`,
    )
  })

  test("produces an empty declaration when nothing was observed", () => {
    expect(strictLocalsDeclaration({ locals: [], callSiteCount: 0, keywordRest: false })).toBe(`<%# locals: () %>`)
  })

  test("renders required locals without a default", () => {
    expect(strictLocalsDeclaration({
      locals: [{ name: "title", required: true }, { name: "footer", required: false }],
      callSiteCount: 1,
      keywordRest: false,
    })).toBe(`<%# locals: (title:, footer: nil) %>`)
  })
})

describe("layouts", () => {
  const ENTRY = "app/views/posts/index.html.erb"

  async function graphFor(files: Record<string, string>) {
    const root = project(files)
    const partials = await buildPartialIndex(Herb, root)

    return buildRenderGraph(Herb, root, partials, { resolveLayouts: true })
  }

  test("records the layout as the caller", async () => {
    const graph = await graphFor({
      "app/views/layouts/application.html.erb": "<html><body><%= yield %></body></html>",
      [ENTRY]: "<p>hello</p>",
    })

    expect(graph.callersOf(ENTRY).map(site => site.caller)).toEqual(["app/views/layouts/application.html.erb"])
  })

  test("a layout of another format does not block the fallback", async () => {
    const graph = await graphFor({
      "app/views/layouts/application.html.erb": "<html><body><%= yield %></body></html>",
      "app/views/layouts/posts.turbo_stream.erb": "<turbo-stream></turbo-stream>",
      [ENTRY]: "<p>hello</p>",
    })

    expect(graph.callersOf(ENTRY).map(site => site.caller)).toEqual(["app/views/layouts/application.html.erb"])
  })

  test("a layout matching the caller format wins its name", async () => {
    const turbo = "app/views/posts/index.turbo_stream.erb"
    const graph = await graphFor({
      "app/views/layouts/application.html.erb": "<html><body><%= yield %></body></html>",
      "app/views/layouts/posts.turbo_stream.erb": "<turbo-stream><%= yield %></turbo-stream>",
      [turbo]: "<p>hello</p>",
    })

    expect(graph.callersOf(turbo).map(site => site.caller)).toEqual(["app/views/layouts/posts.turbo_stream.erb"])
  })

  test("a locale only layout still contributes its yields", async () => {
    const graph = await graphFor({
      "app/views/layouts/application.en.erb": "<html><body><%= yield %></body></html>",
      [ENTRY]: "<p>hello</p>",
    })

    expect(graph.callersOf(ENTRY).map(site => site.caller)).toEqual(["app/views/layouts/application.en.erb"])
  })

  test("a layout without a yield contributes no call sites", async () => {
    const graph = await graphFor({
      "app/views/layouts/application.html.erb": "<html><body><%= yield %></body></html>",
      "app/views/layouts/posts.html.erb": "<html><section></section></html>",
      [ENTRY]: "<p>hello</p>",
    })

    expect(graph.callersOf(ENTRY)).toEqual([])
    expect(graph.size).toBe(0)
  })
})
