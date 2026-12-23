import dedent from "dedent"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname, resolve } from "node:path"

import { afterEach, describe, expect, test } from "vitest"

const projects: string[] = []

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "herb-cli-chain-"))

  projects.push(root)

  for (const [path, contents] of Object.entries(files)) {
    const file = join(root, path)

    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents, "utf-8")
  }

  return root
}

function runLinterIn(cwd: string, ...args: string[]): { output: string, exitCode: number } {
  const { execFileSync } = require("child_process")
  const bin = resolve(process.cwd(), "bin/herb-lint")
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
  const options = { cwd, encoding: "utf-8" as const, env, stdio: ["ignore", "pipe", "pipe"] as const }

  try {
    return { output: execFileSync("node", [bin, ...args, "--no-timing", "--no-wrap-lines"], options).trim(), exitCode: 0 }
  } catch (error: any) {
    const stdout = error.stdout ? error.stdout.toString().trim() : ""
    const stderr = error.stderr ? error.stderr.toString().trim() : ""

    return { output: (stdout + "\n" + stderr).trim(), exitCode: error.status }
  }
}

const LAYOUT = dedent`
  <html>
    <head>
      <title>Site</title>
    </head>

    <body>
      <main><%= yield %></main>
    </body>
  </html>
`

afterEach(() => {
  while (projects.length > 0) {
    rmSync(projects.pop()!, { recursive: true, force: true })
  }
})

describe("CLI call chain output", () => {
  test.each(["1", "2"])("--no-cross-file keeps local offenses and file selection with --jobs %s", (jobs) => {
    const files: Record<string, string> = {
      "app/views/posts/index.html.erb": `<a href="/posts"><%= render "posts/card" %></a>`,
      "app/views/posts/_card.html.erb": `<%# locals: (title:) %>\n<a href="/post"><%= title %></a>`,
      "app/views/posts/show.html.erb": `<a href="/outer"><a href="/inner">Inner</a></a>`,
      "app/views/other/index.html.erb": `<a href="/outer"><a href="/inner">Inner</a></a>`,
    }

    // Reach the threshold for worker threads when --jobs is 2.
    for (let i = 0; i < 7; i++) files[`app/views/posts/page${i}.html.erb`] = "<p>Page</p>"

    const root = project(files)
    const args = ["app/views/posts/*.html.erb", "--jobs", jobs, "--json", "--only", "actionview-no-strict-locals-error,html-no-nested-links"]
    const indexed = JSON.parse(runLinterIn(root, ...args).output)

    expect(indexed.offenses).toHaveLength(3)
    expect(indexed.offenses).toContainEqual(expect.objectContaining({ filename: "app/views/posts/index.html.erb", code: "actionview-no-strict-locals-error" }))
    expect(indexed.offenses).toContainEqual(expect.objectContaining({ filename: "app/views/posts/_card.html.erb", code: "html-no-nested-links" }))

    const { output, exitCode } = runLinterIn(root, ...args, "--no-cross-file")
    const result = JSON.parse(output)

    expect(result.summary.filesChecked).toBe(10)
    expect(result.offenses).toMatchObject([{ filename: "app/views/posts/show.html.erb", code: "html-no-nested-links" }])
    expect(exitCode).toBe(1)
  }, 15_000)

  test("--no-cross-file preserves counted and inline suppressions for missing locals", () => {
    const index = "app/views/posts/index.html.erb"
    const source = dedent`
      <%# herb:disable actionview-no-strict-locals-error 1 %>
      <%= render "posts/card" %>
      <%= render "posts/card" %> <%# herb:disable actionview-no-strict-locals-error %>
    ` + "\n"
    const root = project({
      ".herb.yml": 'version: "0.11.3"\nframework: actionview\n',
      "app/views/posts/_card.html.erb": `<%# locals: (title:) %>\n<h2><%= title %></h2>\n`,
      [index]: source,
    })

    expect(JSON.parse(runLinterIn(root, "--no-cross-file", "--json").output).offenses).toEqual([])
    expect(runLinterIn(root, "--no-cross-file", "--fix").exitCode).toBe(0)
    expect(readFileSync(join(root, index), "utf-8")).toBe(source)
    expect(JSON.parse(runLinterIn(root, "--json").output).offenses).toEqual([])
  }, 15_000)

  test("--no-cross-file honors a count covering both local and cross-file offenses in workers", () => {
    const card = "app/views/posts/_card.html.erb"
    const source = `<%# herb:disable html-no-nested-links 2 %>\n<a href="/outer"><a href="/inner">Inner</a></a>\n`
    const files: Record<string, string> = {
      "app/views/posts/index.html.erb": `<a href="/posts"><%= render "posts/card" %></a>`,
      [card]: source,
    }

    for (let i = 0; i < 8; i++) files[`app/views/posts/page${i}.html.erb`] = "<p>Page</p>"

    const root = project(files)
    const args = ["--jobs", "2", "--only", "html-no-nested-links,herb-disable-comment-out-of-date", "--json"]
    const result = runLinterIn(root, ...args, "--no-cross-file", "--fix")

    expect(JSON.parse(result.output).offenses).toEqual([])
    expect(readFileSync(join(root, card), "utf-8")).toBe(source)
    expect(JSON.parse(runLinterIn(root, ...args).output).offenses).toEqual([])
  }, 15_000)

  test("--no-cross-file --fix preserves SVG casing and still lowercases HTML", () => {
    const card = "app/views/posts/_card.html.erb"
    const index = "app/views/posts/index.html.erb"
    const gradient = `<linearGradient id="foo"></linearGradient>`
    const root = project({
      [index]: `<DIV><svg><%= render "posts/card" %></svg></DIV>`,
      [card]: gradient,
    })
    const args = ["--only", "html-tag-name-lowercase,svg-tag-name-capitalization"]

    expect(runLinterIn(root, ...args, "--no-cross-file", "--fix").exitCode).toBe(0)
    expect(readFileSync(join(root, card), "utf-8")).toBe(gradient)
    expect(readFileSync(join(root, index), "utf-8")).toBe(`<div><svg><%= render "posts/card" %></svg></div>`)
    expect(runLinterIn(root, ...args).exitCode).toBe(0)
  })

  test("--no-cross-file still reports excess offenses and invalid rule names", () => {
    const root = project({
      "app/views/posts/index.html.erb": dedent`
        <%# herb:disable html-tag-name-lowercase 1 %>
        <DIV></DIV>
        <%# herb:disable unknown-rule %>
      `,
    })
    const args = ["--no-cross-file", "--json", "--only", "html-tag-name-lowercase,herb-disable-comment-valid-rule-name,herb-disable-comment-out-of-date"]
    const result = JSON.parse(runLinterIn(root, ...args).output)

    expect(result.offenses).toHaveLength(2)
    expect(result.offenses).toContainEqual(expect.objectContaining({ code: "html-tag-name-lowercase" }))
    expect(result.offenses).toContainEqual(expect.objectContaining({ code: "herb-disable-comment-valid-rule-name" }))

    const ignoring = JSON.parse(runLinterIn(root, ...args, "--ignore-disable-comments").output)

    expect(ignoring.offenses).toHaveLength(3)
  })

  test("--no-cross-file still checks disable comments for rules that don't read other templates", () => {
    const root = project({
      "app/views/posts/index.html.erb": dedent`
        <%# herb:disable html-no-duplicate-ids 2 %>
        <p id="a"></p><p id="a"></p>
        <p>Local</p> <%# herb:disable html-no-duplicate-ids %>
        <p>Cross-file</p> <%# herb:disable html-no-nested-links %>
      `,
    })
    const args = ["--json", "--only", "html-no-duplicate-ids,html-no-nested-links,herb-disable-comment-unnecessary,herb-disable-comment-out-of-date"]
    const codes = (output: string) => JSON.parse(output).offenses.map((offense: { code: string, location: { start: { line: number } } }) => `${offense.location.start.line}:${offense.code}`).sort()

    expect(codes(runLinterIn(root, ...args).output)).toEqual([
      "1:herb-disable-comment-out-of-date",
      "2:html-no-duplicate-ids",
      "3:herb-disable-comment-unnecessary",
      "4:herb-disable-comment-unnecessary",
    ])

    expect(codes(runLinterIn(root, ...args, "--no-cross-file").output)).toEqual([
      "1:herb-disable-comment-out-of-date",
      "2:html-no-duplicate-ids",
      "3:herb-disable-comment-unnecessary",
    ])
  })

  test.each(["--upgrade", "--disable-failing", "--update-disable-counts"])("--no-cross-file can't be combined with %s", (flag) => {
    const index = "app/views/posts/index.html.erb"
    const config = 'version: "0.11.3"\nframework: actionview\n'
    const source = `<%# herb:disable actionview-no-strict-locals-error 1 %>\n<%= render "posts/card" %>\n<%= render "posts/card" %>\n`
    const root = project({
      ".herb.yml": config,
      "app/views/posts/_card.html.erb": `<%# locals: (title:) %>\n<h2><%= title %></h2>\n`,
      [index]: source,
    })

    const { output, exitCode } = runLinterIn(root, "--no-cross-file", flag)

    expect(exitCode).toBe(1)
    expect(output).toBe(`Error: --no-cross-file and ${flag} can't be combined.`)
    expect(readFileSync(join(root, ".herb.yml"), "utf-8")).toBe(config)
    expect(readFileSync(join(root, index), "utf-8")).toBe(source)
  })

  test("prints the call chain under a cross-file offense", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<section class="list">\n  <%= render "posts/card" %>\n</section>\n`,
      "app/views/posts/_card.html.erb": `<div class="card">\n  <style>.card { color: red }</style>\n</div>\n`,
    })

    const { output, exitCode } = runLinterIn(root, "--only", "html-head-only-elements")

    expect(output).toMatchSnapshot()
    expect(exitCode).toBe(1)
  })

  test("labels every path in the output project relative", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<section>\n  <%= render "posts/card" %>\n</section>\n`,
      "app/views/posts/_card.html.erb": `<div>\n  <style>.card {}</style>\n</div>\n`,
    })

    const { output } = runLinterIn(root, "--only", "html-head-only-elements")

    expect(output).toMatchSnapshot()
    expect(output).not.toContain(root)
  })

  test("prints no call chain for an offense the file explains on its own", () => {
    const root = project({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <style>.x {}</style>\n  </body>\n</html>\n`,
    })

    const { output } = runLinterIn(root, "--only", "html-head-only-elements")

    expect(output).toMatchSnapshot()
  })

  test("reports the offending call site when only one call site nests the file", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<div>\n  <%= render "posts/badge" %>\n</div>\n`,
      "app/views/posts/show.html.erb": `<a href="/all">\n  <%= render "posts/badge" %>\n</a>\n`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>\n`,
    })

    const { output } = runLinterIn(root, "--only", "html-no-nested-links")

    expect(output).toMatchSnapshot()
    expect(output).not.toContain("rendered from app/views/posts/index.html.erb")
  })

  test("reports a partial rendered into both the head and the body", () => {
    const root = project({
      "app/views/layouts/application.html.erb": `<html>\n  <head>\n    <title>Site</title>\n    <%= render "posts/card" %>\n  </head>\n\n  <body>\n    <main><%= yield %></main>\n  </body>\n</html>\n`,
      "app/views/posts/index.html.erb": `<h1>Posts</h1>\n<section class="list">\n  <%= render "posts/card" %>\n</section>\n`,
      "app/views/posts/_card.html.erb": `<div class="card">\n  <style>.card { color: red }</style>\n</div>\n`,
    })

    const { output } = runLinterIn(root, "--only", "html-head-only-elements")

    expect(output).toMatchSnapshot()
    expect(output).not.toContain("rendered from app/views/layouts/application.html.erb:4")
  })

  test("points a missing strict local at the declaration it violates", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<h1>Posts</h1>\n\n<section class="list">\n  <%= render "posts/card" %>\n</section>\n`,
      "app/views/posts/_card.html.erb": `<%# locals: (title:) %>\n<h2><%= title %></h2>\n`,
    })

    const { output } = runLinterIn(root, "--only", "actionview-no-strict-locals-error")

    expect(output).toMatchSnapshot()
    expect(output).not.toContain("rendered into")
  })

  test("points an undeclared strict local at the declaration too", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<%= render "posts/card", title: "Hi", extra: true %>\n`,
      "app/views/posts/_card.html.erb": `<%# locals: (title:) %>\n<h2><%= title %></h2>\n`,
    })

    const { output } = runLinterIn(root, "--only", "actionview-no-strict-locals-error")

    expect(output).toMatchSnapshot()
  })

  test("prints no frame for a partial without a strict locals declaration", () => {
    const root = project({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/posts/index.html.erb": `<%= render "posts/card" %>\n`,
      "app/views/posts/_card.html.erb": `<h2>Card</h2>\n`,
    })

    const { output } = runLinterIn(root, "--only", "actionview-no-strict-locals-error")

    expect(output).toMatchSnapshot()
  })
})
