# Linter Rule: Disallow an anonymous `**` in strict locals declarations

**Rule:** `actionview-no-wildcard-strict-locals`

## Description

Detects a strict locals declaration containing an anonymous keyword rest (`**`), whether it is the only parameter or sits alongside named locals.

A named rest such as `<%# locals: (**options) %>` is not reported, and neither is a partial that reads `local_assigns` as a whole, such as `<%= render "row", **local_assigns %>`. Reading a single local from it, like `local_assigns[:title]`, `local_assigns.fetch(:title, nil)` or `local_assigns.dig(:settings, :theme)`, does not count, since that local can be declared by name instead.

## Rationale

A strict locals declaration binds only the locals it names. An anonymous `**` accepts any other local without binding it to a name, so the partial can only reach those values through `local_assigns`. Callers can keep passing values that are silently thrown away, and the declaration no longer tells readers what the partial actually needs.

A named rest is a different matter. `(**options)` binds the extra locals as a hash, so a partial that deliberately forwards arbitrary options has a real handle on them. The same goes for a partial that passes `local_assigns` on as a whole, where accepting unnamed locals is the design.

A partial that only reads single locals out of `local_assigns` is still reported. `<%# locals: (**) %>` with `local_assigns[:title]` in the body is better written as `<%# locals: (title: nil) %>` with `title` in the body, which names the local and lets Rails reject anything else. This is the same distinction [`actionview-no-unused-strict-locals`](./actionview-no-unused-strict-locals.md) makes.

An anonymous rest does satisfy [`erb-strict-locals-required`](./erb-strict-locals-required.md), which makes `<%# locals: (**) %>` a tempting shortcut. That shortcut gives up the main benefit of strict locals. A caller passing an unexpected local is no longer rejected, and a local the body reads by name but the declaration forgot only fails later with a `NameError`. Name the locals the partial needs and drop the `**`.

## Examples

### ✅ Good

```erb
<%# locals: (title:, footer: nil) %>

<h1><%= title %></h1>
```

```erb
<%# locals: (**options) %>

<%= tag.div(**options) %>
```

```erb
<%# locals: (title: nil, **) %>

<h1><%= title %></h1>
<%= render "shared/meta", **local_assigns.except(:title) %>
```

```erb
<%# locals: () %>

<footer>Static content</footer>
```

### 🚫 Bad

```erb
<%# locals: (**) %>

<h1><%= title %></h1>
```

```erb
<%# locals: (title: nil, **) %>

<h1><%= title %></h1>
```

```erb
<%# locals: (**) %>

<h1><%= local_assigns[:title] %></h1>
```

## References

- [Action View - Strict locals](https://guides.rubyonrails.org/action_view_overview.html#strict-locals)
- [`erb-strict-locals-required`](./erb-strict-locals-required.md), which any keyword rest satisfies
- [`actionview-no-strict-locals-error`](./actionview-no-strict-locals-error.md), which stops checking undeclared locals once a declaration has a keyword rest
- [#2104](https://github.com/marcoroth/herb/issues/2104)
