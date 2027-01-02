import dedent from "dedent"
import { describe, test } from "vitest"
import { MAX_ANCESTOR_CHAINS, RenderGraph } from "@herb-tools/analysis"
import { HTMLNoExperimentalAttributesRule } from "../../src/rules/html-no-experimental-attributes.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { LAYOUT, renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { expectNoOffenses, expectInfo, assertOffenses } = createLinterTest(HTMLNoExperimentalAttributesRule)

const PARTIAL = "app/views/shared/_icon.html.erb"

function message(attributeName: string, element: string): string {
  return `The \`${attributeName}\` attribute on ${element} is experimental. It may not work in every browser and can still change or be removed. Remove it, or make sure the page also works without it.`
}

describe("html-no-experimental-attributes", () => {
  describe("HTML", () => {
    test("passes for attributes that aren't experimental", () => {
      expectNoOffenses(dedent`
        <button popovertarget="menu">Menu</button>
        <div id="menu" popover>Content</div>
      `)
    })

    test("passes for an attribute that is only experimental on another element", () => {
      expectNoOffenses(`<img src="/photo.jpg" alt="Photo" loading="lazy">`)
    })

    test("passes for an unknown attribute", () => {
      expectNoOffenses(`<div data-elementtiming="hero" something="else"></div>`)
    })

    test("passes for an element without attributes", () => {
      expectNoOffenses(`<video></video>`)
    })

    test("passes for an attribute of a custom element", () => {
      expectNoOffenses(`<my-card elementtiming="hero"></my-card>`)
    })

    test("passes for an unknown element", () => {
      expectNoOffenses(`<unknown elementtiming="hero"></unknown>`)
    })

    test("passes for an experimental attribute inside of a comment", () => {
      expectNoOffenses(dedent`
        <%# <button interestfor="hint"> %>
        <!-- <button interestfor="hint">Save</button> -->
      `)
    })

    test("passes for an experimental attribute name inside of a value", () => {
      expectNoOffenses(`<button class="interestfor">interestfor</button>`)
    })

    test("fails for an attribute that is experimental on the element", () => {
      expectInfo(message("loading", "`<video>`"), [1, 24])

      assertOffenses(`<video src="/video.mp4" loading="lazy"></video>`)
    })

    test("fails for an experimental attribute on a void element", () => {
      expectInfo(message("controls", "`<img>`"), [1, 32])

      assertOffenses(`<img src="/photo.jpg" alt="Foo" controls>`)
    })

    test("fails for a global experimental attribute", () => {
      expectInfo(message("elementtiming", "`<div>`"))
      expectInfo(message("elementtiming", "`<p>`"))

      assertOffenses(dedent`
        <div elementtiming="hero">
          <p elementtiming="intro">Hello</p>
        </div>
      `)
    })

    test("fails for an experimental attribute without a value", () => {
      expectInfo(message("credentialless", "`<iframe>`"))

      assertOffenses(`<iframe src="/embed" title="Embed" credentialless></iframe>`)
    })

    test("fails for uppercase names", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<BUTTON InterestFor="hint">Save</BUTTON>`)
    })

    test("fails for every experimental attribute of an element", () => {
      expectInfo(message("credentialless", "`<iframe>`"), [1, 8])
      expectInfo(message("csp", "`<iframe>`"), [1, 23])

      assertOffenses(`<iframe credentialless csp="default-src 'self'" src="/embed" title="Embed"></iframe>`)
    })

    test("fails inside of a template element", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<template><button interestfor="hint">Save</button></template>`)
    })
  })

  describe("ERB", () => {
    test("passes for a dynamic attribute name", () => {
      expectNoOffenses(`<button <%= attribute %>="hint">Save</button>`)
    })

    test("fails for a dynamic value", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<button interestfor="<%= dom_id(@hint) %>">Save</button>`)
    })

    test("fails for a conditional attribute", () => {
      expectInfo(message("interestfor", "`<button>`"), [1, 21])

      assertOffenses(`<button <% if hint %>interestfor="hint"<% end %>>Save</button>`)
    })

    test("fails for a conditional open tag", () => {
      expectInfo(message("interestfor", "`<button>`"), [2, 10])

      assertOffenses(dedent`
        <% if hint %>
          <button interestfor="hint">
        <% else %>
          <button>
        <% end %>
          Save
        </button>
      `)
    })

    test("fails inside of control flow", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <% items.each do |item| %>
          <% if item.hint? %>
            <button interestfor="hint">Save</button>
          <% end %>
        <% end %>
      `)
    })
  })

  describe("Action View helpers", () => {
    test("passes for an attribute that isn't experimental on the rendered element", () => {
      expectNoOffenses(`<%= image_tag "photo.jpg", alt: "Photo", loading: "lazy" %>`, { framework: "actionview" })
    })

    test("fails for a tag helper", () => {
      expectInfo(message("interestfor", "`<button>`"), [1, 23])

      assertOffenses(`<%= tag.button "Save", interestfor: "hint" %>`, { framework: "actionview" })
    })

    test("fails for content_tag", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<%= content_tag :button, "Save", interestfor: "hint" %>`, { framework: "actionview" })
    })

    test("fails for link_to", () => {
      expectInfo(message("interestfor", "`<a>`"))

      assertOffenses(`<%= link_to "Profile", "/profile", interestfor: "hint" %>`, { framework: "actionview" })
    })
  })

  describe("SVG", () => {
    test("passes for an attribute that is only experimental on the SVG element of the same name", () => {
      expectNoOffenses(dedent`
        <script src="/application.js" defer></script>
        <a href="/" ping="/ping">Home</a>
      `)
    })

    test("passes for HTML after an SVG element", () => {
      expectNoOffenses(`<svg></svg><a href="/" ping="/ping">Home</a>`)
    })

    test("passes for HTML inside of a foreignObject element", () => {
      expectNoOffenses(dedent`
        <svg>
          <foreignObject>
            <a href="/" ping="/ping">Home</a>
          </foreignObject>
        </svg>
      `)
    })

    test("fails for an experimental attribute on the svg element", () => {
      expectInfo(message("playbackorder", "SVG `<svg>`"))

      assertOffenses(`<svg playbackorder="all"></svg>`)
    })

    test("fails for an experimental attribute on an element inside of SVG", () => {
      expectInfo(message("ping", "SVG `<a>`"), [3, 16])

      assertOffenses(dedent`
        <svg>
          <g>
            <a href="/" ping="/ping"><text>Home</text></a>
          </g>
        </svg>
      `)
    })

    test("fails for SVG after a foreignObject element", () => {
      expectInfo(message("defer", "SVG `<script>`"))

      assertOffenses(dedent`
        <svg>
          <foreignObject><p>Hello</p></foreignObject>
          <script href="/application.js" defer></script>
        </svg>
      `)
    })

    test("fails for experimental HTML attributes inside of a foreignObject element", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<svg><foreignObject><button interestfor="hint">Save</button></foreignObject></svg>`)
    })

    test("fails inside of a conditional svg element", () => {
      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(dedent`
        <% if icon? %>
          <svg>
        <% end %>
          <a href="/" ping="/ping">Home</a>
        <% if icon? %>
          </svg>
        <% end %>
      `)
    })

    test("fails for a tag that shares an opening conditional with the svg element", () => {
      expectInfo(message("ping", "SVG `<a>`"), [1, 33])

      assertOffenses(dedent`
        <% if wrapped %><svg><a href="/" ping="/ping"><% end %>
          Home
        <% if wrapped %></a></svg><% end %>
      `)
    })

    test("passes for HTML after a foreignObject element in a shared opening conditional", () => {
      expectNoOffenses(dedent`
        <% if wrapped %><svg><foreignObject><a href="/" ping="/ping"><% end %>
          Home
        <% if wrapped %></a></foreignObject></svg><% end %>
      `)
    })

    test("fails for SVG after the inner elements of a shared opening conditional", () => {
      expectInfo(message("ping", "SVG `<a>`"), [4, 14])

      assertOffenses(dedent`
        <% if wrapped %><svg><foreignObject><% end %>
          <a href="/" ping="/ping">Home</a>
        <% if wrapped %></foreignObject><% end %>
          <a href="/" ping="/ping">Home</a>
        <% if wrapped %></svg><% end %>
        <a href="/" ping="/ping">Home</a>
      `)
    })

    test("passes for HTML in a content_for block inside of an svg", () => {
      expectNoOffenses(dedent`
        <svg>
          <% content_for :nav do %><a href="/" ping="/ping">Home</a><% end %>
        </svg>
      `)
    })

    test("fails for experimental HTML attributes in a content_for block inside of an svg", () => {
      expectInfo(message("interestfor", "`<button>`"), [2, 35])
      expectInfo(message("ping", "SVG `<a>`"), [3, 14])

      assertOffenses(dedent`
        <svg>
          <% content_for :nav do %><button interestfor="hint">Save</button><% end %>
          <a href="/" ping="/ping">Home</a>
        </svg>
      `)
    })

    test("fails for an svg inside of a content_for block", () => {
      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(`<div><% content_for :icons do %><svg><a href="/" ping="/ping">Home</a></svg><% end %></div>`)
    })

    test("fails inside of an svg element whose open tag depends on a condition", () => {
      expectInfo(message("ping", "SVG `<a>`"), [2, 14])

      assertOffenses(dedent`
        <% if large? %><svg class="large"><% else %><svg class="small"><% end %>
          <a href="/" ping="/ping">Home</a>
        </svg>
        <a href="/" ping="/ping">Home</a>
      `)
    })
  })

  describe("partials", () => {
    test("fails in a partial that is always rendered inside an svg", () => {
      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(`<a href="/" ping="/ping">Home</a>`, renderedFrom(PARTIAL, ["body", "svg"]))
    })

    test("passes in a partial whose callers disagree or are unknown", () => {
      expectNoOffenses(`<a href="/" ping="/ping">Home</a>`, renderedFrom(PARTIAL, ["body", "svg"], ["body"]))
      expectNoOffenses(`<a href="/" ping="/ping">Home</a>`, renderedFromNowhere(PARTIAL))
    })

    test("fails in a partial whose callers disagree for an attribute that is experimental everywhere", () => {
      expectInfo(message("interestfor", "`<a>`"))

      assertOffenses(`<a href="/" interestfor="hint">Home</a>`, renderedFrom(PARTIAL, ["body", "svg"], ["body"]))
    })

    test("passes for an HTML element in a partial that is always rendered inside an svg", () => {
      expectNoOffenses(`<button interestfor="hint">Save</button>`, renderedFrom(PARTIAL, ["body", "svg"]))
    })

    test("passes in a partial with more callers than the render graph keeps", () => {
      const callers = Array.from({ length: 40 }, (_, index) => ["body", ...Array.from({ length: index }, () => "div"), "svg"])

      expectNoOffenses(`<a href="/" ping="/ping">Home</a>`, renderedFrom(PARTIAL, ...callers))
    })

    test("fails in a partial with exactly as many callers as the render graph keeps", () => {
      const callSites = Array.from({ length: MAX_ANCESTOR_CHAINS }, (_, index) => (
        { caller: "app/views/shared/_logo.html.erb", locals: [], ancestors: [...Array.from({ length: index }, () => "div"), "svg"] }
      ))

      const partialCallers = new RenderGraph(new Map([[PARTIAL, callSites]]), new Map(), new Set([LAYOUT]), new Map(), new Set())

      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(`<a href="/" ping="/ping">Home</a>`, { fileName: PARTIAL, partialCallers })
    })

    test("fails for an svg in a partial with more callers than the render graph keeps", () => {
      const callers = Array.from({ length: 40 }, (_, index) => ["body", ...Array.from({ length: index }, () => "div")])

      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(`<svg><a href="/" ping="/ping">Home</a></svg>`, renderedFrom(PARTIAL, ...callers))
    })

    test("fails in a partial rendered inside an svg by a partial without known callers", () => {
      const partialCallers = new RenderGraph(
        new Map([[PARTIAL, [{ caller: "app/views/shared/_logo.html.erb", locals: [], ancestors: ["svg"] }]]]),
        new Map(), new Set([LAYOUT]), new Map(), new Set(),
      )

      expectInfo(message("ping", "SVG `<a>`"))

      assertOffenses(`<a href="/" ping="/ping">Home</a>`, { fileName: PARTIAL, partialCallers })
    })

    test("depends on the encoding of the annotation that renders a partial", () => {
      const annotation = (attributes: Record<string, string>) => ({
        fileName: PARTIAL,
        partialCallers: new RenderGraph(
          new Map([[PARTIAL, [{ caller: LAYOUT, locals: [], ancestors: ["math", "annotation-xml"], ancestorAttributes: [{}, attributes] }]]]),
          new Map(), new Set([LAYOUT]), new Map(), new Set(),
        ),
      })

      expectNoOffenses(`<button interestfor="hint">Save</button>`, annotation({}))

      expectInfo(message("interestfor", "`<button>`"))
      assertOffenses(`<button interestfor="hint">Save</button>`, annotation({ encoding: "text/html" }))
    })
  })

  describe("conditional SVG open tags", () => {
    test("fails for an experimental SVG attribute after the open tag in a branch", () => {
      expectInfo(message("drawable", "SVG `<path>`"))
      expectInfo(message("drawable", "SVG `<path>`"))

      assertOffenses(`<% if icon %><svg><% if filled? %><path drawable></path><% end %><% else %><svg><% end %><path drawable></path></svg>`)
    })
  })

  describe("unpaired tags in a conditional open tag", () => {
    test("fails for an experimental HTML attribute inside of a foreignObject", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <% if icon %>
          <svg>
            <foreignObject><button interestfor="hint">Save</button></foreignObject>
        <% else %>
          <svg>
        <% end %>
        </svg>
      `)
    })

    test("fails for an experimental SVG attribute after a foreignObject", () => {
      expectInfo(message("interestfor", "`<button>`"))
      expectInfo(message("drawable", "SVG `<path>`"))

      assertOffenses(dedent`
        <% if icon %>
          <svg>
            <% if labeled? %><foreignObject><button interestfor="hint">Save</button></foreignObject><% end %>
            <path drawable />
        <% else %>
          <svg>
        <% end %>
        </svg>
      `)
    })

    test("fails for an experimental HTML attribute inside of a MathML text element", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <% if wide %>
          <math class="wide"><mtext><button interestfor="hint">Save</button></mtext>
        <% else %>
          <math>
        <% end %>
        </math>
      `)
    })

    test("fails for an experimental SVG attribute inside of an SVG element before the open tag", () => {
      expectInfo(message("drawable", "SVG `<path>`"))

      assertOffenses(dedent`
        <% if icon %>
          <% if badge? %><svg><path drawable></path></svg><% end %>
          <div class="icon">
        <% else %>
          <div>
        <% end %>
        </div>
      `)
    })

    test("checks the next branch as HTML", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <% if icon %>
          <svg>
        <% else %>
          <% if labeled? %><button interestfor="hint">Save</button><% end %>
          <svg>
        <% end %>
        </svg>
      `)
    })
  })

  describe("conditional open tags with several elements", () => {
    test("fails for an experimental SVG attribute on a nested open tag", () => {
      expectInfo(message("drawable", "SVG `<path>`"))

      assertOffenses(`<% if icon %><svg><g><% end %><path drawable></path><% if icon %></g></svg><% end %>`)
    })
  })

  describe("MathML", () => {
    test("passes for MathML attributes", () => {
      expectNoOffenses(`<math display="block"><mfrac linethickness="2"><mi>a</mi><mi>b</mi></mfrac></math>`)
    })

    test("passes for an HTML element directly inside of MathML", () => {
      expectNoOffenses(`<math><annotation-xml><button interestfor="hint">Save</button></annotation-xml></math>`)
    })

    test("fails for experimental HTML attributes inside of a MathML text element", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<math><mtext><button interestfor="hint">Save</button></mtext></math>`)
    })

    test.each(["mglyph", "malignmark"])("fails for an experimental MathML attribute on %s inside of a MathML text element", tagName => {
      expectInfo(message("drawable", `MathML \`<${tagName}>\``))

      assertOffenses(`<math><mtext><${tagName} drawable></${tagName}></mtext></math>`)
    })

    test("passes for mglyph inside of an HTML element in a MathML text element", () => {
      expectNoOffenses(`<math><mtext><b><mglyph drawable></mglyph></b></mtext></math>`)
    })

    test("passes for an HTML element inside of mglyph in a MathML text element", () => {
      expectNoOffenses(`<math><mtext><mglyph><button interestfor="hint">Save</button></mglyph></mtext></math>`)
    })

    test("fails for experimental HTML attributes inside of an annotation with HTML", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(`<math><annotation-xml encoding="text/html"><button interestfor="hint">Save</button></annotation-xml></math>`)
    })

    test("fails inside of a conditional annotation with HTML", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <math>
          <% if wrapped %><annotation-xml encoding="text/html"><% end %>
            <button interestfor="hint">Save</button>
          <% if wrapped %></annotation-xml><% end %>
        </math>
      `)
    })

    test("fails inside of an annotation with HTML that has a conditional open tag", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <math>
          <% if wide %><annotation-xml encoding="text/html" class="wide"><% else %><annotation-xml encoding="text/html"><% end %>
            <button interestfor="hint">Save</button>
          </annotation-xml>
        </math>
      `)
    })

    test("passes inside of a conditional annotation without HTML", () => {
      expectNoOffenses(dedent`
        <math>
          <% if wrapped %><annotation-xml encoding="MathML-Content"><% end %>
            <button interestfor="hint">Save</button>
          <% if wrapped %></annotation-xml><% end %>
        </math>
      `)
    })

    test("fails for HTML in an annotation whose conditional open tags all have an HTML encoding", () => {
      expectInfo(message("interestfor", "`<button>`"))

      assertOffenses(dedent`
        <math>
          <% if html? %><annotation-xml encoding="text/html"><% else %><annotation-xml encoding="application/xhtml+xml"><% end %>
            <button interestfor="hint">Save</button>
          </annotation-xml>
        </math>
      `)
    })

    test("passes in an annotation whose encoding depends on a condition, unless it's experimental for every encoding", () => {
      expectInfo(message("drawable", "`<a>`"), [3, 16])

      assertOffenses(dedent`
        <math>
          <% if html? %><annotation-xml encoding="text/html"><% else %><annotation-xml encoding="MathML-Content"><% end %>
            <a href="/" drawable interestfor="hint">Home</a>
          </annotation-xml>
        </math>
      `)
    })
  })
})
