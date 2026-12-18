# Linter Rule: Disallow `herb:debug` comments that have no effect

**Rule:** `herb-debug-valid-directive`

## Description

Flags `<%# herb:debug disable %>` comments in a position where they don't turn off any debug markup, and `herb:debug` comments with a missing or unknown argument.

## Rationale

In debug mode, Herb wraps output tags in a `<span>`. A `<%# herb:debug disable %>` comment turns that off, and its position decides what it applies to. Right after an output tag, on the same line, it applies to that tag. At the top of a `do` block it applies to the block, and at the top of a file to the whole file. Only whitespace and other ERB comments may come before it at the top of a block or file.

Anywhere else the comment is ignored without an error. The `<span>` stays in the page, where it can break a table row in a Turbo Stream or move a stylesheet out of the `<head>`, while the template looks like it is taken care of. The same happens with a typo in the argument, because `disable` is the only one that `herb:debug` supports.

The body of an `if`, `unless` or `case` is not a block, so a comment at the top of one of their branches has no effect either.

## Examples

### ✅ Good

```erb
<%= tag.td "Ada", id: "cell_1" %><%# herb:debug disable %>
```

```erb
<%= content_for :head do %>
  <%# herb:debug disable %>
  <%= stylesheet_link_tag "application" %>
<% end %>
```

```erb
<%# locals: (person:) %>
<%# herb:debug disable %>

<td><%= person.name %></td>
```

### 🚫 Bad

```erb
<div>
  <%= tag.td "Ada", id: "cell_1" %>
  <%# herb:debug disable %>
</div>
```

```erb
<p>People</p>

<% if @person %>
  <%# herb:debug disable %>
  <%= @person.name %>
<% end %>
```

```erb
<%= tag.td "Ada", id: "cell_1" %><%# herb:debug disabled %>
```

## References

- [Debug visitor: Opting out](https://herb-tools.dev/projects/engine/visitors/debug#opting-out)
