# Linter Rule: Only one `yield` per template

**Rule:** `actionview-no-duplicate-yield`

## Description

Disallow more than one bare `yield` in a template.

A bare `yield` is one without arguments, such as `<%= yield %>` or `<%= yield() %>`. Named yields like `<%= yield :sidebar %>` are not affected, and neither are yields that pass arguments to a block, such as `<%= yield item %>`.

Yields in mutually exclusive branches of the same conditional count as one, since only one of them can run.

A bare `yield` inside a loop is also reported, since it renders the same content on every iteration.

## Rationale

In a layout, a bare `yield` returns `content_for(:layout)`, which is the already rendered view. Calling it a second time outputs the whole view again. The page ends up with duplicated markup, duplicated `id` attributes and, for forms, duplicated inputs. Nothing raises an error, so this usually goes unnoticed until someone looks at the rendered page.

In a partial rendered with a block (`render layout: "card" do ... end`), a bare `yield` calls `capture` on the block. A second `yield` runs the block again. Any side effects in the block, such as queries or `content_for` calls, happen twice.

In both cases the template almost always meant to render the content once. When it really needs the same content in two places, assigning it to a local first makes that explicit.

## Examples

### ✅ Good

```erb
<html>
  <body>
    <%= yield %>
  </body>
</html>
```

```erb
<head>
  <%= yield :head %>
</head>
<body>
  <%= yield :sidebar %>
  <%= yield %>
</body>
```

```erb
<% if sidebar? %>
  <div class="with-sidebar"><%= yield %></div>
<% else %>
  <%= yield %>
<% end %>
```

```erb
<% content = yield %>
<div class="desktop"><%= content %></div>
<div class="mobile"><%= content %></div>
```

### 🚫 Bad

```erb
<html>
  <body>
    <div class="desktop"><%= yield %></div>
    <div class="mobile"><%= yield %></div>
  </body>
</html>
```

```erb
<% if sidebar? %>
  <aside><%= render "sidebar" %></aside>
<% end %>
<%= yield %>
<footer><%= yield %></footer>
```

```erb
<% if sidebar? %>
  <%= yield %>
<% end %>

<%= yield %>
```

```erb
<% items.each do |item| %>
  <%= yield %>
<% end %>
```

## Configuration

This rule only applies to Action View projects, so it needs `framework` to be set:

```yaml
framework: actionview
```

## References

- [`ActionView::Helpers::RenderingHelper#_layout_for`](https://github.com/rails/rails/blob/main/actionview/lib/action_view/helpers/rendering_helper.rb)
- [Rails Guides: Understanding `yield`](https://guides.rubyonrails.org/layouts_and_rendering.html#understanding-yield)
