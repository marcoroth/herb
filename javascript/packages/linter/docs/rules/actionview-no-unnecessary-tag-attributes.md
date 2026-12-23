# Linter Rule: Disallow unnecessary `tag.attributes` usage

**Rule:** `actionview-no-unnecessary-tag-attributes`

## Description

Disallow using `tag.attributes` inside a plain HTML tag when the same result can be achieved with a tag helper like `tag.input`, `tag.div`, etc., or by adding the attributes directly to the HTML tag.

This also covers `tag.attributes` calls next to regular HTML attributes when all of their values are static and they render fewer than three attributes, since those can be written as plain HTML.

Multiple `tag.attributes` calls in the same tag are reported too, unless they are conditional, since they can be combined into a single call.

## Rationale

Rails provides tag helpers (`tag.input`, `tag.div`, `tag.span`, etc.) that generate complete HTML elements with properly escaped attributes. Using `tag.attributes` inside a manually written HTML tag to achieve the same result is redundant and harder to read.

The `tag.attributes` helper is useful when dynamic values are combined with other HTML attributes or in contexts where a full tag helper cannot be used, but wrapping all attributes of a plain HTML element in `tag.attributes` is unnecessary and less idiomatic.

When every value is a literal, a call with one or two attributes is longer than the HTML it renders, and it always renders the same attributes. Writing them as plain HTML removes the Ruby call and keeps the attributes visible to editors and other tools.

Using a tag helper or plain HTML attributes instead is:
- More concise and idiomatic Rails.
- Easier to read and maintain.
- Less error-prone since the helper handles escaping and self-closing behavior.

## Examples

### ✅ Good

```erb
<input type="text" aria-label="Search">
```

```erb
<%= tag.input type: :text, aria: { label: "Search" } %>
```

```erb
<div id="container" class="wrapper">
  Content
</div>
```

```erb
<%= tag.div id: "container", class: "wrapper" do %>
  Content
<% end %>
```

```erb
<img src="<%= image_path("logo.png") %>" alt="Logo">
```

```erb
<%= tag.img src: image_path("logo.png"), alt: "Logo" %>
```

```erb
<a href="/pricing" aria-label="Learn more about pricing">Learn more</a>
```

Using `tag.attributes` with dynamic values alongside regular HTML attributes is allowed:

```erb
<button class="primary" <%= tag.attributes(id: @call_to_action_id, aria: { expanded: @expanded }) %>>
  Get Started!
</button>
```

Using `tag.attributes` with static values is allowed when it renders three or more attributes, since the nested `data` and `aria` syntax avoids repeating the prefix:

```erb
<div class="menu" <%= tag.attributes(data: { controller: "menu", action: "click->menu#toggle", menu_open_value: false }) %>>
  Menu
</div>
```

Multiple `tag.attributes` calls are allowed when they are conditional:

```erb
<div class="menu" <%= tag.attributes(id: @menu_id) %> <% if @title %><%= tag.attributes(title: @title) %><% end %>>
  Menu
</div>
```

### 🚫 Bad

```erb
<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>
```

```erb
<div <%= tag.attributes(id: @container_id, class: @wrapper_class) %>>
  Content
</div>
```

```erb
<img <%= tag.attributes(src: image_path("logo.png"), alt: "Logo") %>>
```

```erb
<a href="/pricing" <%= tag.attributes "aria-label": "Learn more about pricing" %>>Learn more</a>
```

```erb
<button class="primary" <%= tag.attributes(id: "call-to-action", aria: { expanded: false }) %>>
  Get Started!
</button>
```

```erb
<div class="menu" <%= tag.attributes(id: @menu_id) %> <%= tag.attributes(title: @title) %>>
  Menu
</div>
```

## Configuration

This rule only applies to Action View projects, so it needs `framework` to be set:

```yaml
framework: actionview
```

## References

* [Rails `tag` API](https://api.rubyonrails.org/classes/ActionView/Helpers/TagHelper.html#method-i-tag)
* [Rails `tag.attributes` API](https://api.rubyonrails.org/classes/ActionView/Helpers/TagHelper.html#method-i-tag)
