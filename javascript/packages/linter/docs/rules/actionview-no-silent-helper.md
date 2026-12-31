# Linter Rule: Disallow silent ERB tags for Action View helpers

**Rule:** `actionview-no-silent-helper`

## Description

Action View helpers like `link_to`, `form_with`, and `content_tag` must use output ERB tags (`<%= %>`) so their rendered HTML is included in the page. Using silent ERB tags (`<% %>`) discards the helper's output entirely.

## Rationale

Action View helpers generate HTML that needs to be rendered into the template. When a helper is called with a silent ERB tag (`<% %>`), the return value is evaluated but silently discarded, meaning the generated HTML never appears in the output. This is almost always a mistake and can lead to confusing bugs where elements are missing from the page with no obvious cause. Using `<%= %>` ensures the helper's output is properly rendered.

## Examples

### ✅ Good

```erb
<%= link_to "Home", root_path %>
```

```erb
<%= form_with model: @user do |f| %>
  <%= f.text_field :name %>
<% end %>
```

```erb
<%= button_to "Delete", user_path(@user), method: :delete %>
```

```erb
<%= content_tag :div, "Hello", class: "greeting" %>
```

A silent tag is fine when the helper's return value is used instead of being discarded, for example by an assignment, a `capture`, or another method call:

```erb
<% link = link_to "Home", root_path %>

<%= link %>
```

```erb
<% actions = capture { render "profiles/actions", user: user } %>

<% if actions.strip.present? %>
  <%= actions %>
<% end %>
```

A helper that is the return value of a block is consumed by whatever method takes the block, so a silent tag is fine there too. ViewComponent slot setters are the common case:

```erb
<%= render CardComponent.new do |card| %>
  <% card.with_header { tag.h3("Title") } %>
<% end %>
```

The same goes for a helper that is the last expression of a block or branch with a result that is used, when nothing is rendered after it:

```erb
<% links = @pages.map do |page| %>
  <% link_to page.title, page_path(page) %>
<% end %>

<%= safe_join(links) %>
```

### 🚫 Bad

```erb
<% link_to "Home", root_path %>
```

```erb
<% form_with model: @user do |f| %>
  <%= f.text_field :name %>
<% end %>
```

```erb
<% button_to "Delete", user_path(@user), method: :delete %>
```

```erb
<% content_tag :div, "Hello", class: "greeting" %>
```

## Configuration

This rule only applies to Action View projects, so it needs `framework` to be set:

```yaml
framework: actionview
```

## References

* [Rails Action View Helpers documentation](https://api.rubyonrails.org/classes/ActionView/Helpers.html)
