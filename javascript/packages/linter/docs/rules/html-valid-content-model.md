# Linter Rule: Disallow elements that their parent or ancestor can't contain

**Rule:** `html-valid-content-model`

## Description

Report elements that are placed where the HTML specification doesn't allow them. The specification gives every element a content model, which describes what the element may contain.

The rule checks two things:

- Each element has to be allowed as a child of its parent. A `<span>` only allows phrasing content like text, `<strong>` or `<img>`, and a `<ul>` only allows `<li>`, `<script>` and `<template>`.
- Some elements also forbid content at any depth. A `<button>` or an `<a>` can't contain other interactive content, like a `<select>`, no matter how many elements are in between.

Elements like `<a>`, `<ins>` and `<del>` have no content model of their own. They allow what their parent allows, so `<a><div></div></a>` is valid inside a `<div>`, but not inside a `<span>`.

The second check also works across files. When a partial with a `<button>` is rendered inside an `<a>` in another template, the rule reports the `<button>` and shows the call site.

## Rationale

Browsers don't report invalid nesting. Some of it they repair while they parse the page, which means that the DOM doesn't match the template anymore. A `<div>` inside a `<p>` closes the paragraph early, and a `<div>` directly inside a `<table>` is moved in front of the table. This breaks CSS selectors, and JavaScript that expects the structure of the template.

Other mistakes stay in the DOM, but affect people who use assistive technologies. Screen readers ignore the semantics of a heading inside a `<button>`, and a `<ul>` with children other than `<li>` may not be announced as a list with the right number of items.

## How to fix it

For common mistakes, the offense also says how to fix them. The rule only suggests a change when it leads to fewer offenses, so the same mistake can have a different suggestion in another place.

**A `<div>` inside a `<span>`, `<button>`, `<label>` or heading.** These elements only allow phrasing content, which is text and the elements that can be part of a line of text, like `<span>`, `<strong>` and `<img>`. Use a `<span>` instead of the `<div>`, as long as everything inside of it is phrasing content too. A `<div>` that contains a list can't become a `<span>`. Neither of them has a meaning of its own, so the only difference is that a `<span>` is displayed inline. Add `display: block` if it should look like the `<div>` did, unless it already has another `display` value like `flex`. When the outer element is a `<span>`, it can also become a `<div>`, but only where the element around it allows a `<div>`. Inside a `<button>`, the `<span>` has to stay.

**A `<div>` or a list inside a `<p>`.** Browsers close the paragraph as soon as the inner element starts, so the rest of the content ends up outside of the `<p>`. Use a `<div>` instead of the `<p>` when it is only a wrapper. When it is a real paragraph, move the inner element out of it.

**A heading inside a `<button>`.** Screen readers don't announce it as a heading. Put the `<button>` inside the heading when the element around the `<button>` allows a heading, like a `<div>` does. Otherwise, use a `<span>` instead of the heading.

**A `<button>` inside an `<a>`.** Use only the `<a>` for navigation and style it like a button, or move the `<button>` next to the link when it does something else.

**Something other than a `<li>` inside a `<ul>` or `<ol>`.** Put it inside an `<li>`. When it is a wrapper around the `<li>` elements, like a `<div>`, remove the wrapper instead, so that each `<li>` is directly inside the list. A nested list belongs in the `<li>` that it expands on.

**Cells directly inside a `<thead>` or `<tbody>`.** Add a `<tr>` around them.

## Examples

### ✅ Good

```erb
<button type="button">
  <span>Search</span>
  <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"></path></svg>
</button>
```

```erb
<h2>
  <button type="button">Shipping</button>
</h2>
```

```erb
<div>
  <a href="/articles/1">
    <h3>Title</h3>
    <p>Summary</p>
  </a>
</div>
```

```erb
<ul>
  <% @items.each do |item| %>
    <li><%= item.name %></li>
  <% end %>
</ul>
```

```erb
<dl>
  <div>
    <dt>Name</dt>
    <dd><%= @user.name %></dd>
  </div>
</dl>
```

### 🚫 Bad

```erb
<span>
  <div>Content</div>
</span>
```

```erb
<button type="button">
  <h2>Shipping</h2>
</button>
```

```erb
<span>
  <a href="/articles/1">
    <p>Summary</p>
  </a>
</span>
```

```erb
<ul>
  <% @items.each do |item| %>
    <%= link_to item.name, item %>
  <% end %>
</ul>
```

```erb
<table>
  <thead>
    <th>Name</th>
  </thead>
</table>
```

```erb
<a href="/cart">
  <span>
    <button type="button">Checkout</button>
  </span>
</a>
```

```erb
<button type="button">
  <a href="/cart">Cart</a>
</button>
```

```erb
<a href="/cart">
  <span tabindex="0">Cart</span>
</a>
```

## What the rule doesn't report

The rule stays silent when it can't know if an element is misplaced:

- The parent of an element at the top level of a file, because that parent is in another file. This is common in partials, where a `<li>` or a `<tr>` is often the outermost element.
- An element directly inside a block like `<%= render CardComponent.new do %>` or `<% cache @post do %>`, because the block could render a wrapper around it. Loops like `<% @items.each do |item| %>` are checked.
- The element from a helper that Herb doesn't resolve yet, like `form_with`, `button_tag` or `label_tag`, or from a helper call inside the arguments of another helper. `tag`, `content_tag`, `link_to` and `image_tag` are checked.
- An element inside a custom element, an unknown element, an obsolete element, a `<template>`, or an SVG or MathML element. HTML inside a `<foreignObject>` is checked again.
- An element inside a condition like `<% if focusable %>`, when only some call sites of the file forbid it. The condition may exist for exactly those call sites.
- An element that is only forbidden because of an attribute, when the template doesn't always set that attribute. An `<a>` is only interactive with an `href`, and an `<input>` isn't interactive when its `type` is `hidden`. With `<a <% if url %>href="<%= url %>"<% end %>>` or `tag.span tabindex: index`, the attribute could be missing.

XML templates (`.xml` and `.xml.erb`) are skipped by default.

The order and the number of children aren't checked either, and neither is text that isn't allowed, like text directly inside a `<ul>`.

## Related rules

These rules cover cases that this rule leaves to them:

- [`html-no-nested-links`](./html-no-nested-links.md) reports an `<a>` inside another `<a>`.
- [`html-no-nested-forms`](./html-no-nested-forms.md) reports a `<form>` inside another `<form>`.
- [`html-head-only-elements`](./html-head-only-elements.md) and [`html-body-only-elements`](./html-body-only-elements.md) report elements that belong in the `<head>` or the `<body>`.

The opt-in rule [`a11y-nested-interactive-elements`](./a11y-nested-interactive-elements.md) covers every combination of nested controls, regardless of their attributes. With both rules enabled, a `<button>` inside an `<a>` or a link inside a `<button>` is reported by both.

The opt-in rule [`html-no-block-inside-inline`](./html-no-block-inside-inline.md) checks for a similar mistake with a fixed list of block and inline elements. It also reports valid HTML, like a `<div>` inside an `<a>`, so there is no need to enable it together with this rule.

## References

- [HTML Living Standard: Content models](https://html.spec.whatwg.org/multipage/dom.html#content-models)
- [HTML Living Standard: Transparent content models](https://html.spec.whatwg.org/multipage/dom.html#transparent-content-models)
- [HTML Living Standard: Phrasing content](https://html.spec.whatwg.org/multipage/dom.html#phrasing-content)
- [HTML Living Standard: Interactive content](https://html.spec.whatwg.org/multipage/dom.html#interactive-content)
- [MDN: Content categories](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Content_categories)
