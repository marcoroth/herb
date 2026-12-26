# Linter Rule: Disallow silent ERB statements

**Rule:** `erb-no-silent-statement`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable erb-no-silent-statement
```

```shell [herb]
bundle exec herb lint --enable erb-no-silent-statement
```
:::

## Description

Disallow silent ERB tags (`<% %>`) that execute statements whose return value is discarded. Logic like method calls should live in controllers, helpers, or presenters, not in views. Assignments are allowed since they are pragmatic for DRYing up templates.

Control-flow keywords (`next`, `break`, `redo`, `return`, `raise`, and their `if`/`unless` modifier forms) are allowed since they have no return value to discard and cannot be moved out of the template. View-to-layout helpers (`content_for`, `provide`, and other designated side-effect helpers) are also allowed, matching [`erb-no-unused-expressions`](./erb-no-unused-expressions.md).

ViewComponent slot setters (`with_*`) called directly on a `render` block argument are allowed because they register content without outputting their return value. This covers `render`, `helpers.render` and `view_context.render`, as well as the block argument of a slot setter itself (`card.with_header do |header|`). Reassigning the block argument, or shadowing it with an inner block or `for` loop, ends the exemption.

## Rationale

Silent ERB tags that aren't control flow or assignments are a code smell. They execute Ruby code whose return value is silently discarded, which usually means the logic belongs in a controller, helper, or presenter rather than the view.

## Examples

### ✅ Good

```erb
<%= title %>
<%= render "partial" %>
```

```erb
<% x = 1 %>
<% @title = "Hello" %>
<% x ||= default_value %>
<% x += 1 %>
```

```erb
<% if user.admin? %>
  Admin tools
<% end %>
```

```erb
<% users.each do |user| %>
  <p><%= user.name %></p>
<% end %>
```

```erb
<% users.each do |user| %>
  <% next if user.hidden? %>
  <% break if reached_limit? %>
  <p><%= user.name %></p>
<% end %>
```

```erb
<% content_for(:title, "Dashboard") %>
<% provide(:sidebar, render("sidebar")) %>
```

```erb
<%= render CardComponent.new do |card| %>
  <% card.with_header { "Header" } %>
  <% card.with_body do |body| %>
    <% body.with_section { "Section" } %>
  <% end %>
<% end %>
```

### 🚫 Bad

```erb
<% some_method %>
```

```erb
<% helper_call(arg) %>
```

## References

\-
