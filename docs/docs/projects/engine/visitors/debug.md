---
outline: deep
---

# `DebugVisitor`

Annotates the rendered output with where it came from, so a rendered element can be traced back to the tag that produced it.

```ruby
require "herb/engine/visitors/debug_visitor"

Herb::Engine.new(source, visitors: [Herb::Engine::DebugVisitor.new])
```

The first top-level element of a template carries which template it is, and each ERB output tag is wrapped in a `<span style="display: contents">` carrying where in that template it was written:

| Attribute                            | On      | Says                                              |
|--------------------------------------|---------|---------------------------------------------------|
| `data-herb-debug-file-relative-path` | element | which template this is                            |
| `data-herb-debug-file-name`          | element | its basename                                      |
| `data-herb-debug-file-full-path`     | element | its full path                                     |
| `data-herb-debug-outline-type`       | both    | whether it is a view, a partial, or an ERB output |
| `data-herb-debug-attach-to-parent`   | element | that the template has more than one root          |
| `data-herb-debug-inserted`           | span    | that this span is Herb's and not the author's     |
| `data-herb-debug-erb`                | span    | the tag as it was written                         |
| `data-herb-debug-line`, `-column`    | span    | where that tag is                                 |
| `data-herb-debug-node`               | both    | which render this was, with `node: true`          |

## Tracing rendered output back to a tag

`<%= link_to "Abc", "" %>` produces an `<a>` that says nothing about where it came from. Wrapping it says so:

```html
<span
  data-herb-debug-inserted="true"
  data-herb-debug-line="2"
  data-herb-debug-column="7"
  data-herb-debug-erb="&lt;%= link_to &quot;Abc&quot;, &quot;&quot; %&gt;"
  style="display: contents;"
>
  <a href="">Abc</a>
</span>
```

Anything looking at the rendered page, such as a linter running over the response, walks up from the element it has a finding about and takes the first marker it meets:

| Nearest marker                         | What it can say                  |
|----------------------------------------|----------------------------------|
| `[data-herb-debug-inserted]`           | the tag, and its line and column |
| `[data-herb-debug-file-relative-path]` | only the template                |
| neither                                | nothing                          |

Not every element ends up under a marker. An element written as plain HTML has no tag to name, an ERB tag inside an attribute value cannot be wrapped in a span, a template with more than one root only marks the first, and helpers that take a block are skipped. Treat a missing marker as unattributed rather than assuming coverage.

`node: true` adds the render as well, which needs `InstrumentationVisitor` in the same stack to have anything to report:

```ruby
Herb::Engine.new(source, visitors: [
  Herb::Engine::DebugVisitor.new(node: true),
  Herb::Engine::InstrumentationVisitor.new
])
```

Without it the markers say only where in a file something was written, so a partial rendered three times puts three identical ones in the page. With it each carries the render it belongs to, which is what tells them apart.

The wrapper is a real cost. A `<span>` is not valid everywhere an ERB tag can appear, `<ul>` being the obvious case, so a strict linter reading the rendered page will have findings about Herb's own instrumentation.

Inside a `<table>`, the parser moves a `<span>` out of the table when it sits directly in `table`, `thead`, `tbody`, `tfoot`, `tr` or `colgroup`. Output tags directly inside those elements are not wrapped. Output tags inside a cell are.

An output tag that is a single call to a helper writing an element that belongs in `<head>`, such as `csrf_meta_tags`, `stylesheet_link_tag`, `javascript_importmap_tags` or `tag.meta`, is not wrapped either, wherever it appears. Herb's Action View helper registry says which element each helper writes. The call has to be the whole tag. `<%= @page.csrf_meta_tags %>` or a helper combined with other code, as in `<%= javascript_include_tag "application" if signed_in? %>`, keeps its span, so in a partial rendered into `<head>` those tags need the opt-out comment described below. Helpers that write nothing, like `turbo_refreshes_with`, are not wrapped for the same reason. `content_for` without a block is not wrapped either, like `yield`, since the visitor cannot know what the captured content is.

## Opting out

The visitor cannot see where a partial ends up. A partial sent in a Turbo Stream lands in a `<template>`, where a `<span>` around a `<td>` makes the parser drop the `<td>`. A partial rendered into `<head>` keeps the head helpers above unwrapped, but any other output tag in it closes the `<head>` at its `<span>`.

A `<%# herb:debug disable %>` comment right after an output tag leaves that tag unwrapped. It has to be on the same line as the end of the tag, with nothing but spaces in between. The other output tags in the template keep their spans.

```erb
<%= tag.td "Ada", id: "cell_1" %><%# herb:debug disable %>
```

As the first thing inside a `do` block, the comment leaves everything inside that block unwrapped. It does not work this way inside `if`, `unless` or `case`, where it only applies to an output tag right before it.

```erb
<%= content_for :head do %>
  <%# herb:debug disable %>
  <%= structured_data_tag(@product) %>
<% end %>
```

At the top of a file, the comment turns the visitor off for that whole file, so neither the spans nor the attributes on the root element are written. A partial it renders keeps its markers, unless `InlineRender::Visitor` copies it into the file. A comment at the top of an inlined partial only covers that partial.

```erb
<%# locals: (person:) %>
<%# herb:debug disable %>

<td><%= person.name %></td>
```

Other ERB comments may come before it, in a file as well as in a block. After any other content, it only applies to the output tag right before it.

In any other position the comment does nothing. The linter rule [`herb-debug-valid-directive`](/linter/rules/herb-debug-valid-directive.md) reports those.

### Deprecated form

A block still accepts a Ruby comment at the end of its opening tag, as in `<%= content_for :head do # herb:debug disable %>`. This form is deprecated and will stop working in a future version. The visitor reports a warning for it, and the autofix of [`erb-no-trailing-comment`](/linter/rules/erb-no-trailing-comment.md) moves the comment into its own tag.
