import dedent from "dedent"

import { beforeAll, afterEach, describe, expect, test } from "vitest"

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"
import { Linter } from "../src/linter.js"

import { buildPartialIndex } from "@herb-tools/analysis/node"
import { buildRenderGraph } from "@herb-tools/analysis/node"

import { A11yNestedInteractiveElementsRule } from "../src/rules/a11y-nested-interactive-elements.js"
import { A11yNoVisuallyHiddenInteractiveElementsRule } from "../src/rules/a11y-no-visually-hidden-interactive-elements.js"
import { ERBNoUnsafeRawRule } from "../src/rules/erb-no-unsafe-raw.js"
import { HTMLBodyOnlyElementsRule } from "../src/rules/html-body-only-elements.js"
import { HTMLHeadOnlyElementsRule } from "../src/rules/html-head-only-elements.js"
import { HTMLNoNestedFormsRule } from "../src/rules/html-no-nested-forms.js"
import { HTMLNoNestedLinksRule } from "../src/rules/html-no-nested-links.js"
import { HTMLValidContentModelRule } from "../src/rules/html-valid-content-model.js"

import type { RuleClass } from "../src/types.js"

const LAYOUT = dedent`
  <html>
    <head>
      <%= render "shared/meta" %>
    </head>

    <body>
      <main><%= yield %></main>
    </body>
  </html>
`

const projects: string[] = []

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "herb-cross-file-"))

  projects.push(root)

  for (const [path, contents] of Object.entries(files)) {
    const file = join(root, path)

    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents, "utf-8")
  }

  return root
}

interface LintOptions {
  absoluteFileName?: boolean
  enabled?: boolean
}

async function lintInProject(files: Record<string, string>, ruleClass: RuleClass, target: string, options: LintOptions = {}): Promise<string[]> {
  const root = project(files)
  const partials = await buildPartialIndex(Herb, root)
  const partialCallers = await buildRenderGraph(Herb, root, partials)

  const instance = new (ruleClass as any)()
  const ruleConfig = { ...instance.defaultConfig, ...(options.enabled === undefined ? {} : { enabled: options.enabled }) }
  const config = Config.fromObject({ linter: { rules: { [ruleClass.ruleName]: ruleConfig } } })
  const linter = new Linter(Herb, [ruleClass], config)

  const result = linter.lint(files[target], {
    fileName: options.absoluteFileName ? join(root, target) : target,
    partials,
    partialCallers,
    projectPath: root,
  })

  return result.offenses.filter(offense => offense.rule === ruleClass.ruleName).map(offense => offense.message)
}

async function offensesInProject(files: Record<string, string>, ruleClass: RuleClass, target: string, options: LintOptions = {}) {
  const root = project(files)
  const partials = await buildPartialIndex(Herb, root)
  const partialCallers = await buildRenderGraph(Herb, root, partials)

  const instance = new (ruleClass as any)()
  const ruleConfig = { ...instance.defaultConfig, ...(options.enabled === undefined ? {} : { enabled: options.enabled }) }
  const config = Config.fromObject({ linter: { rules: { [ruleClass.ruleName]: ruleConfig } } })
  const linter = new Linter(Herb, [ruleClass], config)

  const result = linter.lint(files[target], { fileName: target, partials, partialCallers, projectPath: root })

  return result.offenses.filter(offense => offense.rule === ruleClass.ruleName)
}

beforeAll(async () => {
  await Herb.load()
})

afterEach(() => {
  while (projects.length > 0) {
    rmSync(projects.pop()!, { recursive: true, force: true })
  }
})

describe("a11y-no-visually-hidden-interactive-elements across files", () => {
  const partial = "app/views/shared/_control.html.erb"
  const control = `<button>Save</button>`

  test("reports a control rendered inside a visually hidden ancestor", async () => {
    const offenses = await offensesInProject({
      [partial]: control,
      "app/views/settings/show.html.erb": `<div class="sr-only"><%= render "shared/control" %></div>`,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, partial, { enabled: true })

    expect(offenses).toHaveLength(1)
    expect(offenses[0].message).toContain("Every call site renders the keyboard-focusable `<button>` element inside an ancestor hidden by `sr-only`")
    expect(offenses[0].message).toContain("The displayed call chain identifies the hidden `<div>` in `app/views/settings/show.html.erb`.")
    expect(offenses[0].renderedFrom?.frames[0].file).toBe("app/views/settings/show.html.erb")
  })

  test("reports the offending chain when only some callers are visually hidden", async () => {
    const offenses = await offensesInProject({
      [partial]: control,
      "app/views/settings/show.html.erb": `<div class="sr-only"><%= render "shared/control" %></div>`,
      "app/views/settings/edit.html.erb": `<div><%= render "shared/control" %></div>`,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, partial, { enabled: true })

    expect(offenses).toHaveLength(1)
    expect(offenses[0].message).toContain("At least one call site renders the keyboard-focusable `<button>` element inside an ancestor hidden by `sr-only`")
    expect(offenses[0].message).toContain("The displayed call chain identifies the hidden `<div>` in `app/views/settings/show.html.erb`.")
    expect(offenses[0].renderedFrom?.frames[0].file).toBe("app/views/settings/show.html.erb")
  })

  test("resolves visually hidden ancestors transitively", async () => {
    const wrapper = "app/views/shared/_wrapper.html.erb"
    const offenses = await offensesInProject({
      [partial]: control,
      [wrapper]: `<%= render "shared/control" %>`,
      "app/views/settings/show.html.erb": `<section class="sr-only"><%= render "shared/wrapper" %></section>`,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, partial, { enabled: true })

    expect(offenses).toHaveLength(1)
    expect(offenses[0].message).toContain("The displayed call chain identifies the hidden `<section>` in `app/views/settings/show.html.erb`.")
    expect(offenses[0].renderedFrom?.frames.map(frame => frame.file)).toEqual([
      "app/views/settings/show.html.erb",
      wrapper,
    ])
  })

  test("reports a control hidden by an ancestor around a layout yield", async () => {
    const view = "app/views/settings/show.html.erb"
    const offenses = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html><body><main class="sr-only"><%= yield %></main></body></html>`,
      [view]: control,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, view, { enabled: true })

    expect(offenses).toHaveLength(1)
    expect(offenses[0].message).toContain("The displayed call chain identifies the hidden `<main>` in `app/views/layouts/application.html.erb`.")
    expect(offenses[0].renderedFrom?.frames[0].via).toBe("layout")
  })

  test("passes when focus-within reveals the caller ancestor", async () => {
    const offenses = await lintInProject({
      [partial]: control,
      "app/views/settings/show.html.erb": `<div class="sr-only focus-within:not-sr-only"><%= render "shared/control" %></div>`,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, partial, { enabled: true })

    expect(offenses).toEqual([])
  })

  test("stays quiet when caller context is unknown", async () => {
    const offenses = await lintInProject({
      [partial]: control,
    }, A11yNoVisuallyHiddenInteractiveElementsRule, partial, { enabled: true })

    expect(offenses).toEqual([])
  })
})

describe("html-head-only-elements across files", () => {
  test("reports a head-only element in a partial rendered into the body", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/shared/_footer.html.erb": `<footer>hi</footer>\n<meta name="stray" content="x">`,
      "app/views/posts/index.html.erb": `<%= render "shared/footer" %>`,
    }, HTMLHeadOnlyElementsRule, "app/views/shared/_footer.html.erb")

    expect(offenses).toEqual(["Element `<meta>` must be placed inside the `<head>` tag."])
  })

  test("stays quiet for a partial rendered into the head", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">\n<title>Site</title>`,
      "app/views/posts/index.html.erb": `<h1>Posts</h1>`,
    }, HTMLHeadOnlyElementsRule, "app/views/shared/_meta.html.erb")

    expect(offenses).toEqual([])
  })

  test("reports a partial rendered into both, naming the body call site", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <head><%= render "shared/thing" %></head>\n  <body><%= render "shared/thing" %></body>\n</html>`,
      "app/views/shared/_thing.html.erb": `<meta charset="utf-8">`,
    }, HTMLHeadOnlyElementsRule, "app/views/shared/_thing.html.erb")

    expect(offenses).toEqual(["Element `<meta>` must be placed inside the `<head>` tag. At least one call site renders this file inside the `<body>`."])
  })

  test("resolves the same answer from an absolute file name", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/shared/_footer.html.erb": `<meta name="stray" content="x">`,
      "app/views/posts/index.html.erb": `<%= render "shared/footer" %>`,
    }, HTMLHeadOnlyElementsRule, "app/views/shared/_footer.html.erb", { absoluteFileName: true })

    expect(offenses).toEqual(["Element `<meta>` must be placed inside the `<head>` tag."])
  })
})

describe("html-body-only-elements across files", () => {
  test("reports a body-only element in a partial rendered into the head", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<div>Not allowed here</div>`,
    }, HTMLBodyOnlyElementsRule, "app/views/shared/_meta.html.erb")

    expect(offenses).toEqual(["Element `<div>` must be placed inside the `<body>` tag."])
  })
})

describe("html-no-nested-links across files", () => {
  test("reports a link in a partial rendered inside a link", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<a href="/all"><%= render "posts/badge" %></a>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_badge.html.erb")

    expect(offenses).toEqual(["Nested `<a>` elements are not allowed. Every call site renders this file inside an `<a>` element."])
  })

  test("still reports when only one call site nests it inside a link", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<a href="/all"><%= render "posts/badge" %></a>`,
      "app/views/posts/show.html.erb": `<div><%= render "posts/badge" %></div>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_badge.html.erb")

    expect(offenses).toEqual(["Nested `<a>` elements are not allowed. At least one call site renders this file inside an `<a>` element."])
  })

  test("points the call chain at the offending call site, not an innocent one", async () => {
    const [offense] = await offensesInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<div><%= render "posts/badge" %></div>`,
      "app/views/posts/show.html.erb": `<a href="/all"><%= render "posts/badge" %></a>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_badge.html.erb")

    expect(offense.message).toContain("At least one call site")
    expect(offense.renderedFrom!.tags).toContain("a")
    expect(offense.renderedFrom!.frames.at(-1)!.file).toBe("app/views/posts/show.html.erb")
  })
})

describe("html-no-nested-forms across files", () => {
  test("reports a form in a partial rendered inside a form", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<form action="/outer"><%= render "posts/fields" %></form>`,
      "app/views/posts/_fields.html.erb": `<form action="/inner"></form>`,
    }, HTMLNoNestedFormsRule, "app/views/posts/_fields.html.erb")

    expect(offenses).toEqual(["Nested `<form>` elements are not allowed. Every call site renders this file inside a `<form>`, so associate its controls using the `form` attribute instead."])
  })
})

describe("a11y-nested-interactive-elements across files", () => {
  test("reports an interactive element in a partial rendered inside a button", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<button><%= render "posts/badge" %></button>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, A11yNestedInteractiveElementsRule, "app/views/posts/_badge.html.erb", { enabled: true })

    expect(offenses).toEqual(["Found `<a>` nested inside of `<button>`. Every call site renders this file inside a `<button>`. Nesting interactive elements produces invalid HTML, and assistive technologies, such as screen readers, might ignore or respond unexpectedly to such nested controls."])
  })
})

describe("html-valid-content-model across files", () => {
  const partial = "app/views/shared/_button.html.erb"
  const button = `<div><button>Save</button></div>`

  const forbidden = "Element `<button>` cannot be placed inside element `<a>`. `<a>` cannot contain interactive content at any depth."

  const callers = (offense: { renderedFrom?: { frames: { file: string }[] } }) => offense.renderedFrom?.frames.map(frame => frame.file)

  test("reports forbidden content when every call site nests the partial", async () => {
    const offenses = await offensesInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
      "app/views/posts/show.html.erb": `<section><a href="#"><%= render "shared/button" %></a></section>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses.map(offense => offense.message)).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
    expect(offenses.map(callers)).toEqual([["app/views/posts/index.html.erb"]])
  })

  test("points at the call site at fault when only some of them nest the partial", async () => {
    const offenses = await offensesInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<section><%= render "shared/button" %></section>`,
      "app/views/posts/show.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses.map(offense => offense.message)).toEqual([`${forbidden} At least one call site renders this file inside \`<a>\`.`])
    expect(offenses.map(callers)).toEqual([["app/views/posts/show.html.erb"]])
  })

  test.each([
    ["an if", `<% if focusable %><button>Save</button><% end %>`],
    ["an else", `<% if inside_link %><b>Save</b><% else %><button>Save</button><% end %>`],
    ["an unless", `<% unless inside_link %><div><button>Save</button></div><% end %>`],
    ["a case", `<% case kind %><% when :button %><button>Save</button><% end %>`],
    ["a pattern match", `<% case kind %><% in :button %><button>Save</button><% end %>`],
    ["a conditional element", `<% if focusable %><button><% end %>Save<% if focusable %></button><% end %>`],
  ])("only reports content inside %s when every call site forbids it", async (_name, conditional) => {
    const linkCaller = { "app/views/posts/show.html.erb": `<a href="#"><%= render "shared/button" %></a>` }
    const sectionCaller = { "app/views/posts/index.html.erb": `<section><%= render "shared/button" %></section>` }

    expect(await lintInProject({ [partial]: conditional, ...linkCaller, ...sectionCaller }, HTMLValidContentModelRule, partial)).toEqual([])
    expect(await lintInProject({ [partial]: conditional, ...linkCaller }, HTMLValidContentModelRule, partial)).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
  })

  test("reports content after a conditional when only some call sites forbid it", async () => {
    const offenses = await lintInProject({
      [partial]: `<% if title %><b>Title</b><% end %><button>Save</button>`,
      "app/views/posts/index.html.erb": `<section><%= render "shared/button" %></section>`,
      "app/views/posts/show.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} At least one call site renders this file inside \`<a>\`.`])
  })

  test("doesn't claim that every call site has the same element when they differ", async () => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
      "app/views/posts/show.html.erb": `<button><%= render "shared/button" %></button>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} At least one call site renders this file inside \`<a>\`.`])
  })

  test.each([
    ["a template", `<a href="#"><template><%= render "shared/button" %></template></a>`],
    ["an SVG link", `<svg><a href="#"><foreignObject><%= render "shared/button" %></foreignObject></a></svg>`],
  ])("doesn't claim that every call site has the same element when one is inside %s", async (_name, caller) => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
      "app/views/posts/show.html.erb": caller,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} At least one call site renders this file inside \`<a>\`.`])
  })

  test("follows the call sites through other partials", async () => {
    const offenses = await offensesInProject({
      [partial]: button,
      "app/views/shared/_toolbar.html.erb": `<div><%= render "shared/button" %></div>`,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/toolbar" %></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses.map(offense => offense.message)).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
    expect(offenses.map(callers)).toEqual([["app/views/posts/index.html.erb", "app/views/shared/_toolbar.html.erb"]])
  })

  test("follows the yield of a layout", async () => {
    const template = "app/views/posts/index.html.erb"

    const offenses = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html><body><footer><%= yield %></footer></body></html>`,
      [template]: `<section><header>Posts</header></section>`,
    }, HTMLValidContentModelRule, template)

    expect(offenses.map(offense => offense.message)).toEqual([
      "Element `<header>` cannot be placed inside element `<footer>`. `<footer>` cannot contain `<header>` elements at any depth. Every call site renders this file inside `<footer>`.",
    ])
    expect(offenses.map(callers)).toEqual([["app/views/layouts/application.html.erb"]])
  })

  test("follows call sites inside Action View helpers", async () => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<%= link_to "#" do %><%= render "shared/button" %><% end %>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
  })

  test("only follows the call sites that resolve to the partial", async () => {
    const files = {
      "app/views/posts/_button.html.erb": button,
      "app/views/comments/_button.html.erb": button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "button" %></a>`,
      "app/views/comments/index.html.erb": `<section><%= render "button" %></section>`,
    }

    expect(await lintInProject(files, HTMLValidContentModelRule, "app/views/posts/_button.html.erb")).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
    expect(await lintInProject(files, HTMLValidContentModelRule, "app/views/comments/_button.html.erb")).toEqual([])
  })

  test("resolves the same answer from an absolute file name", async () => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
    }, HTMLValidContentModelRule, partial, { absoluteFileName: true })

    expect(offenses).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
  })

  test("stays quiet when no call site is known", async () => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><%= render partial_name %></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([])
  })

  test("stays quiet about the direct parent at a call site", async () => {
    const offenses = await lintInProject({
      "app/views/posts/_post.html.erb": `<div>Post</div>`,
      "app/views/posts/index.html.erb": `<ul><%= render ListItemComponent.new do %><%= render "posts/post" %><% end %></ul>`,
    }, HTMLValidContentModelRule, "app/views/posts/_post.html.erb")

    expect(offenses).toEqual([])
  })

  test.each([
    ["an SVG integration point", `<a href="#"><svg><foreignObject><%= render "shared/button" %></foreignObject></svg></a>`],
    ["a MathML text integration point", `<a href="#"><math><mtext><%= render "shared/button" %></mtext></math></a>`],
    ["a MathML annotation with HTML", `<a href="#"><math><semantics><annotation-xml encoding="text/html"><%= render "shared/button" %></annotation-xml></semantics></math></a>`],
    ["a link inside a template", `<template><a href="#"><%= render "shared/button" %></a></template>`],
  ])("follows a call site inside %s", async (_name, caller) => {
    const offenses = await lintInProject({ [partial]: button, "app/views/posts/index.html.erb": caller }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
  })

  test.each([
    ["a MathML annotation", `<a href="#"><math><semantics><annotation-xml encoding="application/mathml-presentation+xml"><%= render "shared/button" %></annotation-xml></semantics></math></a>`],
    ["a MathML annotation with a dynamic encoding", `<a href="#"><math><semantics><annotation-xml encoding="<%= encoding %>"><%= render "shared/button" %></annotation-xml></semantics></math></a>`],
    ["an SVG", `<a href="#"><svg><%= render "shared/button" %></svg></a>`],
    ["an SVG link", `<svg><a href="#"><foreignObject><%= render "shared/button" %></foreignObject></a></svg>`],
    ["a template inside a link", `<a href="#"><div><template><div><%= render "shared/button" %></div></template></div></a>`],
    ["a script", `<a href="#"><script type="text/template"><%= render "shared/button" %></script></a>`],
    ["a textarea", `<label><textarea><%= render "shared/button" %></textarea></label>`],
  ])("stays quiet for a call site inside %s", async (_name, caller) => {
    const label = `<div><button>Save</button><label>Name</label></div>`

    expect(await lintInProject({ [partial]: label, "app/views/posts/index.html.erb": caller }, HTMLValidContentModelRule, partial)).toEqual([])
  })

  test.each([
    ["an SVG", `<a href="#"><foreignObject><button>Save</button></foreignObject></a>`, `<svg><%= render "shared/button" %></svg>`],
    ["an SVG at every call site", `<a href="#"><foreignObject><button>Save</button></foreignObject></a>`, `<svg><%= render "shared/button" %><g><%= render "shared/button" %></g></svg>`],
    ["a MathML element", `<a href="#"><mtext><button>Save</button></mtext></a>`, `<math><%= render "shared/button" %></math>`],
  ])("checks the partial as the content of %s", async (_name, source, caller) => {
    expect(await lintInProject({ [partial]: source, "app/views/posts/index.html.erb": caller }, HTMLValidContentModelRule, partial)).toEqual([])
  })

  test.each([
    ["an SVG", `<foreignObject><button>Save</button></foreignObject>`, `<a href="#"><svg><%= render "shared/button" %></svg></a>`],
    ["a MathML element", `<mtext><button>Save</button></mtext>`, `<a href="#"><math><%= render "shared/button" %></math></a>`],
  ])("follows a call site inside %s to the HTML in the partial", async (_name, source, caller) => {
    expect(await lintInProject({ [partial]: source, "app/views/posts/index.html.erb": caller }, HTMLValidContentModelRule, partial)).toEqual([
      `${forbidden} Every call site renders this file inside \`<a>\`.`,
    ])
  })

  test("checks the HTML inside an integration point of a partial rendered into an SVG", async () => {
    const offenses = await lintInProject({
      [partial]: `<foreignObject><a href="#"><button>Save</button></a></foreignObject>`,
      "app/views/posts/index.html.erb": `<svg><%= render "shared/button" %></svg>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`])
  })

  test.each([
    ["a script", `<script type="text/template"><%= render "shared/button" %></script>`],
    ["a textarea", `<textarea><%= render "shared/button" %></textarea>`],
    ["an SVG and a MathML element", `<svg><%= render "shared/button" %></svg><math><%= render "shared/button" %></math>`],
    ["an SVG and a script", `<svg><%= render "shared/button" %></svg><script type="text/template"><%= render "shared/button" %></script>`],
  ])("stays quiet about the partial itself when it is only rendered into %s", async (_name, caller) => {
    const source = `<a href="#"><button>Save</button></a>`

    expect(await lintInProject({ [partial]: source, "app/views/posts/index.html.erb": caller }, HTMLValidContentModelRule, partial)).toEqual([])
  })

  test("still checks content_for blocks in a partial that is only rendered into a script", async () => {
    const offenses = await lintInProject({
      [partial]: `<a href="#"><button>Save</button></a><% content_for :modal do %><a href="#"><button>Close</button></a><% end %>`,
      "app/views/posts/index.html.erb": `<script type="text/template"><%= render "shared/button" %></script>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`])
  })

  test("reports the HTML inside the integration points of every namespace it is rendered into", async () => {
    const offenses = await offensesInProject({
      [partial]: `<foreignObject><a href="#"><button>Save</button></a></foreignObject>\n<mtext><a href="#"><button>Save</button></a></mtext>`,
      "app/views/posts/index.html.erb": `<svg><%= render "shared/button" %></svg>`,
      "app/views/posts/show.html.erb": `<math><%= render "shared/button" %></math>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses.map(offense => offense.location.start.line)).toEqual([1, 2])
  })

  test.each([
    ["a script", `<script type="text/template"><%= render "shared/button" %></script>`],
    ["an SVG", `<svg><%= render "shared/button" %></svg>`],
  ])("reports content once when it is rendered as HTML and into %s", async (_name, caller) => {
    const offenses = await lintInProject({
      [partial]: `<a href="#"><button>Save</button></a><% content_for :modal do %><a href="#"><button>Close</button></a><% end %>`,
      "app/views/posts/index.html.erb": caller,
      "app/views/posts/show.html.erb": `<section><%= render "shared/button" %></section>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual(Array(2).fill(`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`))
  })

  test.fails("reports conditional content that is forbidden by both an SVG and a MathML call site", async () => {
    const offenses = await lintInProject({
      [partial]: `<% if show %><foreignObject><mtext><button>Save</button></mtext></foreignObject><% end %>`,
      "app/views/posts/index.html.erb": `<a href="#"><svg><%= render "shared/button" %></svg></a>`,
      "app/views/posts/show.html.erb": `<a href="#"><math><%= render "shared/button" %></math></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Every call site renders this file inside \`<a>\`.`])
  })

  test("checks a content_for block as HTML in a partial rendered into an SVG", async () => {
    const offenses = await lintInProject({
      [partial]: `<% content_for :modal do %><a href="#"><button>Save</button></a><% end %>`,
      "app/views/posts/index.html.erb": `<svg><%= render "shared/button" %></svg>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`])
  })

  test("keeps the namespace of the call sites inside other blocks of the partial", async () => {
    const offenses = await lintInProject({
      [partial]: `<% links.each do |link| %><a href="#"><foreignObject><button>Save</button></foreignObject></a><% end %><% cache link do %><a href="#"><foreignObject><button>Save</button></foreignObject></a><% end %>`,
      "app/views/posts/index.html.erb": `<svg><%= render "shared/button" %></svg>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([])
  })

  test("checks the partial as HTML when only some call sites are inside an SVG", async () => {
    const offenses = await lintInProject({
      [partial]: `<a href="#"><button>Save</button></a>`,
      "app/views/posts/index.html.erb": `<svg><%= render "shared/button" %></svg>`,
      "app/views/posts/show.html.erb": `<section><%= render "shared/button" %></section>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`])
  })

  test("stays quiet when the partial is rendered into a template element", async () => {
    const offenses = await lintInProject({
      [partial]: button,
      "app/views/posts/index.html.erb": `<a href="#"><template><%= render "shared/button" %></template></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([])
  })

  test("stays quiet for content of the partial that renders somewhere else", async () => {
    const offenses = await lintInProject({
      [partial]: `<% content_for :modal do %><button>Close</button><% end %><template><button>Open</button></template>`,
      "app/views/posts/index.html.erb": `<a href="#"><%= render "shared/button" %></a>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([])
  })

  test("leaves nested links and forms to their own rules", async () => {
    const offenses = await lintInProject({
      [partial]: `<a href="#">Link</a><form></form>`,
      "app/views/posts/index.html.erb": `<form><a href="#"><%= render "shared/button" %></a></form>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses).toEqual([])
  })

  test("reports content that the partial itself misplaces without a call chain", async () => {
    const offenses = await offensesInProject({
      [partial]: `<a href="#"><button>Save</button></a>`,
      "app/views/posts/index.html.erb": `<label><%= render "shared/button" %></label>`,
    }, HTMLValidContentModelRule, partial)

    expect(offenses.map(offense => offense.message)).toEqual([`${forbidden} Move the \`<button>\` out of the \`<a>\`, or remove it and style the \`<a>\` like a button.`])
    expect(offenses.map(callers)).toEqual([undefined])
  })
})

describe("erb-no-unsafe-raw across files", () => {
  test("stays quiet for a partial rendered inside a script", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<script><%= render "posts/payload" %></script>`,
      "app/views/posts/_payload.html.erb": `<%= raw(payload) %>`,
    }, ERBNoUnsafeRawRule, "app/views/posts/_payload.html.erb")

    expect(offenses).toEqual([])
  })

  test("still reports when a call site is outside a script", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<script><%= render "posts/payload" %></script>`,
      "app/views/posts/show.html.erb": `<div><%= render "posts/payload" %></div>`,
      "app/views/posts/_payload.html.erb": `<%= raw(payload) %>`,
    }, ERBNoUnsafeRawRule, "app/views/posts/_payload.html.erb")

    expect(offenses).toEqual(["Avoid `raw()` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities."])
  })
})

describe("layout yield across files", () => {
  test("reports a head-only element in a plain template through the layout yield", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<h1>Posts</h1>\n<title>Wrong place</title>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/index.html.erb")

    expect(offenses).toEqual(["Element `<title>` must be placed inside the `<head>` tag."])
  })

  test("carries the layout context through a template into the partial it renders", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<%= render "posts/card" %>`,
      "app/views/posts/_card.html.erb": `<title>Wrong place</title>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/_card.html.erb")

    expect(offenses).toEqual(["Element `<title>` must be placed inside the `<head>` tag."])
  })

  test("uses a controller-specific layout over the application one", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/layouts/posts.html.erb": `<html><head><%= yield %></head><body></body></html>`,
      "app/views/posts/index.html.erb": `<div>Not allowed in head</div>`,
    }, HTMLBodyOnlyElementsRule, "app/views/posts/index.html.erb")

    expect(offenses).toEqual(["Element `<div>` must be placed inside the `<body>` tag."])
  })

  test("stays quiet for a template whose layout is missing", async () => {
    const offenses = await lintInProject({
      "app/views/posts/index.html.erb": `<title>No layout to judge this by</title>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/index.html.erb")

    expect(offenses).toEqual([])
  })

  test("stays quiet for a layout linted on its own", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
    }, HTMLHeadOnlyElementsRule, "app/views/layouts/application.html.erb")

    expect(offenses).toEqual([])
  })
})

describe("content_for across files", () => {
  test("stays quiet for a head-only element inside a content_for block", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <head><%= yield :head %></head>\n  <body><main><%= yield %></main></body>\n</html>`,
      "app/views/posts/index.html.erb": `<% content_for :head do %>\n  <title>Posts</title>\n  <meta name="robots" content="noindex">\n<% end %>\n<h1>Posts</h1>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/index.html.erb")

    expect(offenses).toEqual([])
  })

  test("stays quiet inside a content_for block in a partial too", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<%= render "posts/card" %>`,
      "app/views/posts/_card.html.erb": `<% content_for :head do %>\n  <title>Card</title>\n<% end %>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/_card.html.erb")

    expect(offenses).toEqual([])
  })

  test("stays quiet for a partial rendered inside a content_for block", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": `<html><head><%= yield :head %></head><body><%= yield %></body></html>`,
      "app/views/posts/index.html.erb": `<% content_for :head do %>\n  <%= render "shared/meta" %>\n<% end %>\n<h1>Posts</h1>`,
      "app/views/shared/_meta.html.erb": `<meta name="robots" content="noindex">`,
    }, HTMLHeadOnlyElementsRule, "app/views/shared/_meta.html.erb")

    expect(offenses).toEqual([])
  })

  test("doesn't nest a partial in the link around its content_for block", async () => {
    const offenses = await lintInProject({
      "app/views/posts/index.html.erb": `<a href="/"><% content_for :footer do %><%= render "shared/link" %><% end %>Home</a>`,
      "app/views/shared/_link.html.erb": `<a href="/about">About</a>`,
    }, HTMLNoNestedLinksRule, "app/views/shared/_link.html.erb")

    expect(offenses).toEqual([])
  })

  test("reports a partial nested in a link inside the content_for block", async () => {
    const offenses = await lintInProject({
      "app/views/posts/index.html.erb": `<% content_for :footer do %><a href="/"><%= render "shared/link" %></a><% end %>`,
      "app/views/shared/_link.html.erb": `<a href="/about">About</a>`,
    }, HTMLNoNestedLinksRule, "app/views/shared/_link.html.erb")

    expect(offenses).toEqual(["Nested `<a>` elements are not allowed. Every call site renders this file inside an `<a>` element."])
  })

  test("still reports a head-only element outside the content_for block", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <head><%= yield :head %></head>\n  <body><main><%= yield %></main></body>\n</html>`,
      "app/views/posts/index.html.erb": `<% content_for :head do %>\n  <title>Posts</title>\n<% end %>\n<meta name="stray" content="x">`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/index.html.erb")

    expect(offenses).toEqual(["Element `<meta>` must be placed inside the `<head>` tag."])
  })

  test("keeps reporting inside a content_for block in a whole document", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <% content_for :sidebar do %>\n      <meta name="stray" content="x">\n    <% end %>\n  </body>\n</html>`,
    }, HTMLHeadOnlyElementsRule, "app/views/layouts/application.html.erb")

    expect(offenses).toEqual(["Element `<meta>` must be placed inside the `<head>` tag."])
  })

  test("resumes judging by the call sites after the content_for block closes", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<a href="/all"><%= render "posts/badge" %></a>`,
      "app/views/posts/_badge.html.erb": `<% content_for :head do %>\n  <a href="/head">Head</a>\n<% end %>\n<a href="/inner">Inner</a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_badge.html.erb")

    expect(offenses).toEqual(["Nested `<a>` elements are not allowed. Every call site renders this file inside an `<a>` element."])
  })
})

describe("renderedFrom on the offense", () => {
  test("carries the frames that justified a cross-file offense", async () => {
    const [offense] = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <main><%= yield %></main>\n  </body>\n</html>`,
      "app/views/posts/index.html.erb": `<section><%= render "posts/card" %></section>`,
      "app/views/posts/_card.html.erb": `<style>.card {}</style>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/_card.html.erb")

    expect(offense.renderedFrom).toBeDefined()
    expect(offense.renderedFrom!.tags).toEqual(["html", "body", "main", "section"])
    expect(offense.renderedFrom!.frames.map(frame => [frame.file, frame.via])).toEqual([
      ["app/views/layouts/application.html.erb", "layout"],
      ["app/views/posts/index.html.erb", "render"],
    ])
    expect(offense.renderedFrom!.frames.every(frame => frame.location !== null)).toBe(true)
  })

  test("leaves renderedFrom unset for an offense decided by the file alone", async () => {
    const [offense] = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <style>.x {}</style>\n  </body>\n</html>`,
    }, HTMLHeadOnlyElementsRule, "app/views/layouts/application.html.erb")

    expect(offense.renderedFrom).toBeUndefined()
  })

  test("leaves renderedFrom unset when the local nesting explains the offense", async () => {
    const [offense] = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <main><%= yield %></main>\n  </body>\n</html>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card" %>`,
      "app/views/posts/_card.html.erb": `<a href="/outer"><a href="/inner">Inner</a></a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_card.html.erb")

    expect(offense.message).toContain("Links cannot contain other links")
    expect(offense.renderedFrom).toBeUndefined()
  })

  test("counts the other call sites that nest the file the same way", async () => {
    const [offense] = await offensesInProject({
      "app/views/layouts/application.html.erb": `<html>\n  <body>\n    <main><%= yield %></main>\n  </body>\n</html>`,
      "app/views/posts/index.html.erb": `<%= render "posts/card" %>\n<%= render "posts/card" %>`,
      "app/views/posts/_card.html.erb": `<style>.card {}</style>`,
    }, HTMLHeadOnlyElementsRule, "app/views/posts/_card.html.erb")

    expect(offense.renderedFrom!.occurrences).toBe(2)
  })
})

describe("Action View helper call sites", () => {
  test("reports a link in a partial rendered inside a link_to block", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<%= link_to "/all" do %><%= render "posts/badge" %><% end %>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, HTMLNoNestedLinksRule, "app/views/posts/_badge.html.erb")

    expect(offenses).toEqual(["Nested `<a>` elements are not allowed. Every call site renders this file inside an `<a>` element."])
  })

  test("reports an interactive element rendered inside a content_tag button", async () => {
    const offenses = await lintInProject({
      "app/views/layouts/application.html.erb": LAYOUT,
      "app/views/shared/_meta.html.erb": `<meta charset="utf-8">`,
      "app/views/posts/index.html.erb": `<%= content_tag :button do %><%= render "posts/badge" %><% end %>`,
      "app/views/posts/_badge.html.erb": `<a href="/inner">Inner</a>`,
    }, A11yNestedInteractiveElementsRule, "app/views/posts/_badge.html.erb", { enabled: true })

    expect(offenses).toEqual(["Found `<a>` nested inside of `<button>`. Every call site renders this file inside a `<button>`. Nesting interactive elements produces invalid HTML, and assistive technologies, such as screen readers, might ignore or respond unexpectedly to such nested controls."])
  })
})
