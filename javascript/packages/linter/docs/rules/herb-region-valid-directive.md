# Linter Rule: Validate the `herb:region` directive

**Rule:** `herb-region-valid-directive`

## Description

Flags a `herb:region` directive that has no key, that sits inside an element or a block, or that repeats an earlier one.

## Rationale

`herb:region` gives the regions of a partial an identity derived from its key, so a partial that a Turbo Stream or a Turbo Frame renders on its own keeps the same regions it has on the page. The engine reads only the first keyed directive at the top level of a template. Every other spelling compiles to nothing, silently, and the partial falls back to render-order numbers that collide with the regions already on the page.

The directive needs a template compiled with slots, in either mode. A project can turn slots on for every template, for example with `config.slots` in ReActionView, so the rule does not require `herb:slots` in the same file.

## Examples

### ✅ Good

```erb
<%# herb:slots client %>
<%# herb:region post %>

<div><%= post.title %></div>
```

```erb
<%# herb:slots %>
<%# herb:region [post, :reactions] %>

<div><%= post.title %></div>
```

```erb
<%# herb:region post %>

<div><%= post.title %></div>
```

### 🚫 Bad

```erb
<%# herb:slots %>
<%# herb:region %>

<div><%= post.title %></div>
```

```erb
<%# herb:slots %>

<div>
  <%# herb:region post %>
  <%= post.title %>
</div>
```

```erb
<%# herb:slots %>
<%# herb:region post %>
<%# herb:region comment %>

<div><%= post.title %></div>
```

## References

- [Language reference: Keys, `herb:region`](https://herb-tools.dev/language/keys#herb-region)
- [`herb-slots-single-directive`](./herb-slots-single-directive.md)
