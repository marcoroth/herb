# Linter Rule: Disallow splitting a `map` block over several ERB tags when its result is used

**Rule:** `erb-no-split-collection-value`

## Description

Disallow blocks of `map` and other methods that build a collection when they are spread over several ERB tags and their result is used. Write the block in a single ERB tag, or move it to a helper method.

The rule covers `map`, `collect`, `flat_map`, `collect_concat`, `filter_map`, `select`, `filter` and `reject`.

## Rationale

`map` collects the last expression of its block. In a template, everything between two ERB tags compiles to a write to the output, so text after that expression replaces the value that was meant to be collected.

Markup in the block isn't collected either. The names below are output where the block is written, and `names` only holds the line breaks after each output tag.

```erb
<% names = @users.map do |user| %>
  <%= user.name %>
<% end %>

<p><%= names.to_sentence %></p>
```

A block whose result is discarded is not reported. For all of these methods except `collect` and `collect_concat`, [`erb-prefer-each-over-map`](./erb-prefer-each-over-map.md) reports it instead.

When the block holds a single expression on one line, the message contains the whole call rewritten with braces in a single ERB tag.

## Examples

### ✅ Good

```erb
<% names = @users.map { |user| user.name } %>

<p><%= names.to_sentence %></p>
```

```erb
<%= safe_join(@records.map { |record| render ItemComponent.new(record) }) %>
```

```erb
<% @records.each do |record| %>
  <%= render ItemComponent.new(record) %>
<% end %>
```

### 🚫 Bad

```erb
<% items = @records.map do |record| %>
  <% render ItemComponent.new(record) %>
<% end %>

<%= safe_join(items) %>
```

```erb
<% admins = @users.select do |user| %>
  <% user.admin? %>
<% end %>

<p><%= admins.size %></p>
```

```erb
<% names = @users.map do |user| %>
  <li><%= user.name %></li>
<% end %>

<p><%= names.to_sentence %></p>
```

## References

- [Ruby Documentation: `Enumerable#map`](https://docs.ruby-lang.org/en/master/Enumerable.html#method-i-map)
