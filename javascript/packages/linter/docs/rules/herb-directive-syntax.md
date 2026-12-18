# Linter Rule: Spell Herb directives in their canonical form

**Rule:** `herb-directive-syntax`

## Description

Require `herb:` directives to be written as `<%# herb:name arguments %>` on one line, with exactly one space after `<%#`, between the name and its arguments, and before `%>`. Trim markers are not allowed on either delimiter.

## Rationale

A directive is an ERB comment that Herb gives a meaning to, such as `herb:disable`, `herb:formatter`, `herb:slots` or `herb:key`. When a tool does not recognize the spelling, it treats the directive as a plain comment and ignores it without an error. The template then looks like the directive applies, while it does nothing.

With a single spelling, every tool reads a directive the same way, and a search for it finds every use.

Inside the arguments, only line breaks are reported, and the autofix joins the lines with a single space. Other spacing inside the arguments belongs to the directive, like the Ruby expression of a `herb:key`, and a line break inside a quoted string is kept.

## Examples

### ✅ Good

```erb
<%# herb:slots client %>
```

```erb
<%= tag.td "Ada" %><%# herb:debug disable %>
```

```erb
<% @items.each do |item| %>
  <%# herb:key item.id %>
  <li><%= item.name %></li>
<% end %>
```

### 🚫 Bad

```erb
<%#herb:slots client %>
```

```erb
<%#- herb:slots client %>
```

```erb
<%= tag.td "Ada" %><%# herb:debug   disable %>
```

```erb
<%# herb:disable html-tag-name-lowercase,
  html-no-self-closing %>
```

## Autofix

The autofix rewrites the directive into its canonical spelling. A closing `-%>` also removes the newline after the comment, so replacing it can change the whitespace of the page. Those directives are only fixed with `--fix-unsafely`. The same goes for `herb:linter ignore`, because the corrected directive turns off linting for the whole file.

## References

- [`herb-state-directive-syntax`](./herb-state-directive-syntax.md) validates the spelling of the `herb:state` directive.
- [`herb-disable-comment-malformed`](./herb-disable-comment-malformed.md)
