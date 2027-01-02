# Linter Rule: Disallow unused expressions in silent ERB tags

**Rule:** `erb-no-unused-expressions`

## Description

Disallow expressions inside silent ERB tags (`<% %>`) whose return values are discarded. Writing expressions like `<% @user.name %>` or `<% helper_method(arg) %>` evaluates the expression but discards the result, making the line functionally useless.

This rule detects and warns about silent ERB tags containing:

- Method calls without blocks
- Instance variable reads (`@user`)
- Class variable reads (`@@count`)
- Global variable reads (`$global`)
- Constant reads (`CONSTANT`, `Foo::Bar`)

## Rationale

These expressions are evaluated but unused, they don't produce output (not `<%= ... %>`), and they don't perform meaningful side effects (no assignments, no blocks, no control flow). They're likely a mistake where the developer meant to use an output tag (`<%= ... %>`) instead, or they're leftover from refactoring.

## Examples

### ✅ Good

```erb
<%= @user.name %>
```

```erb
<%= helper_method(arg) %>
```

```erb
<% @name = @user.name %>
```

```erb
<% if logged_in? %>
  <p>Welcome!</p>
<% end %>
```

```erb
<% @users.each do |user| %>
  <%= user.name %>
<% end %>
```

ViewComponent slot setters are intentional side effects and are not flagged, including on builder objects yielded by nested slots:

```erb
<%= render ListComponent.new do |list| %>
  <% list.with_item do |item| %>
    <% item.with_icon("home") %>
  <% end %>
<% end %>
```

A `with_*` call on an object yielded by any ERB block is treated the same way, so component libraries that wrap `render` in a helper are not flagged:

```erb
<%= card_component do |card| %>
  <% card.with_title("Title") %>
<% end %>
```

The last expression of a block is its return value. It isn't flagged when the result of the block call is used, for example by assigning it, and nothing is rendered after the expression:

```erb
<% data = Rails.cache.fetch("stats") do %>
  <% count = User.count %>
  <% build_stats(count) %>
<% end %>

<%= data[:count] %>
```

The same goes for the last expression in each branch of an `if`, `unless`, `case` or `begin` with a result that is used:

```erb
<% title = if admin? %>
  <% t(".admin") %>
<% else %>
  <% t(".home") %>
<% end %>

<%= title %>
```

### 🚫 Bad

```erb
<% @user.name %>
```

```erb
<% helper_method(arg) %>
```

```erb
<% foo.bar.baz %>
```

```erb
<% @user %>
```

```erb
<% CONSTANT %>
```

```erb
<% User.count %>
```

```erb
<% @users.each do |user| %>
  <% user.name %>
<% end %>
```
