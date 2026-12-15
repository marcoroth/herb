# Herb and ReActionView

Herb and ReActionView are built together, and their docs live on two sites. This page says which project does what, so you know which site to open for a given question.

## Two layers

**Herb is the template language and its tools.** It reads HTML+ERB, reports what is wrong with a template, formats it, and compiles it with `Herb::Engine`. It also defines the reactive syntax, such as `herb:state`, `herb:slots` and the `data-herb-*` actions, and ships the client runtime that reads the compiled markers in the browser. Herb is a Ruby library with no Rails dependency, and this site documents it.

**ReActionView is the Rails integration.** It plugs `Herb::Engine` into Action View, and it switches on the parts of Herb that need a running Rails app. That covers reactive templates, the validation overlays, debug mode and the dev tools, the embedded dev server and runtime instrumentation. Its docs are at [reactionview.dev](https://reactionview.dev).

Phoenix draws the same line between HEEx, the template language, and Phoenix LiveView, which keeps a HEEx template live in the browser.

## What a reactive page needs

The reactive constructs are written in the template, so Herb defines them. The parser reads them, the linter checks them, the engine compiles them into slot markers and the [client runtime](/projects/client) updates the page from those markers.

A template that declares state does not react on its own, though. It has to be compiled with slots, the page has to load the client runtime, and when a change needs Ruby, a server has to answer the client's request. In a Rails app, ReActionView does all three. `config.slots` compiles templates with slots and answers the client's requests through your controller actions, `import "reactionview"` loads the client runtime, and `herb_state` reads the browser's states in a controller.

Each reactive page on this site starts with a box that names what it needs and links to the ReActionView guide for the same feature.

## Where to read about each feature

The Language pages on this site are reference. Each one says what a construct accepts, what it rejects and what it compiles to. The guides on reactionview.dev start from a Rails app, build a working page, and link back here for the exact rules.

| Feature | Project | Herb docs | ReActionView docs |
| --- | --- | --- | --- |
| Parser and syntax tree | Herb | [Working with the Tree](/bindings/tree) | |
| `.herb.yml` | Herb | [Configuration](/configuration) | |
| `Herb::Engine` and validators | Herb | [Engine](/projects/engine) | [Validation Overlays](https://reactionview.dev/guides/validation-overlays) |
| Rendering `.html.erb` with Herb in Rails | ReActionView, or Rails 8.2 on its own | [Engine](/projects/engine) | [Rails Integration](https://reactionview.dev/integrations/rails) |
| Linter | Herb | [Linter](/projects/linter) | [Development Tools](https://reactionview.dev/guides/development-tools#the-linter) |
| Formatter | Herb | [Formatter](/projects/formatter) | |
| Language server and editors | Herb | [Language Server](/projects/language-server) | [Development Tools](https://reactionview.dev/guides/development-tools#in-your-editor) |
| Dev server | Herb, started inside Rails by ReActionView | [Dev Server](/projects/dev-server) | [Development Tools](https://reactionview.dev/guides/development-tools#the-dev-server) |
| Dev tools and debug mode | Herb, put on the page by ReActionView | [Dev Tools](/projects/dev-tools) | [Debug Mode](https://reactionview.dev/guides/debug-mode) |
| Runtime instrumentation | Herb, configured by ReActionView | [Instrumentation](/projects/engine#instrumentation) | [Runtime Instrumentation](https://reactionview.dev/guides/runtime-instrumentation) |
| Slots and `herb:slots` | Herb, turned on by ReActionView | [Slots](/language/slots) | [Server and Client Rendering](https://reactionview.dev/guides/rendering-modes) |
| `herb:state` | Herb, read by `herb_state` in ReActionView | [State](/language/state) | [State and Actions](https://reactionview.dev/guides/state) |
| Actions | Herb | [Actions](/language/actions) | [State and Actions](https://reactionview.dev/guides/state#changing-state-with-actions) |
| Keys and collections | Herb | [Keys and collections](/language/keys) | [Collections and Forms](https://reactionview.dev/guides/collections) |
| Sharing a state with a partial | Herb | [Binding a partial's state](/language/state#binding-a-partial-s-state) | [Partials](https://reactionview.dev/guides/partials) |
| `<Fragment>`, `<Async>` and `<Lazy>` | Herb | [Components](/language/components) | [Deferred Content](https://reactionview.dev/guides/deferred) |
| Client runtime | Herb, shipped as `reactionview` | [Client Runtime](/projects/client) | [JavaScript Client](https://reactionview.dev/javascript) |
| Stimulus and Turbo | ReActionView | | [Stimulus and Turbo](https://reactionview.dev/guides/stimulus-and-turbo) |
| Scoped styles | Herb | [Scoped styles](/language/scoped-styles) | [Compile visitors](https://reactionview.dev/reference/configuration#compile-visitors) |
| Strict locals | Rails, checked by Herb | [Strict locals](/language/strict-locals) | [Partials](https://reactionview.dev/guides/partials) |
| Rails configuration | ReActionView | | [Configuration](https://reactionview.dev/reference/configuration) |

## Which site to start on

In a Rails app, start with the ReActionView [Quick Start](https://reactionview.dev/quick-start), and come back to a Language page here when you need the exact rules for a construct. For the linter, the formatter and your editor, start with [Installation](/installation) on this site, since those tools need neither Rails nor ReActionView.

Outside Rails, everything you need is on this site. `Herb::Engine` compiles templates in any Ruby app, and the [client runtime](/projects/client) accepts a transport of your own in place of the request ReActionView answers.

## Versions

The reactive features need Herb `^0.11.0` and, in a Rails app, ReActionView `^0.6.0`. Version badges on this site name Herb versions, and the badges on reactionview.dev name ReActionView versions.
