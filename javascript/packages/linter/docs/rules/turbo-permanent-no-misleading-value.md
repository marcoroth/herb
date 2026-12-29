# Linter Rule: Disallow misleading values on `data-turbo-permanent`

**Rule:** `turbo-permanent-no-misleading-value`

## Description

Ensure that `data-turbo-permanent` is used correctly on HTML elements. The `data-turbo-permanent` attribute marks elements that should persist across page navigations in Turbo Drive.

## Rationale

`data-turbo-permanent` is active whenever the attribute is present, so `data-turbo-permanent="false"` behaves the same as `data-turbo-permanent` or `data-turbo-permanent="true"`. On plain HTML elements, allowing values is misleading and should be disallowed to avoid confusion. Action View tag helpers can't render the bare attribute, so they follow the narrower check described below.

## Examples

### ✅ Good

```html
<div id="cart-counter" data-turbo-permanent>1 item</div>
```

### 🚫 Bad

```html
<div id="cart-counter" data-turbo-permanent="true">1 item</div>
<div id="cart-counter" data-turbo-permanent="false">1 item</div>
<div id="cart-counter" data-turbo-permanent="foo">1 item</div>
```

## Action View tag helpers

Tag helpers such as `tag.div` and `content_tag` always render a value for `data-*` keys. `data: { turbo_permanent: true }` renders `data-turbo-permanent="true"`, and no helper option renders the bare attribute. On tag helpers the rule therefore only reports values that read as off, such as `false`, `"false"`, `0`, `"no"` and `"off"`, because they still make the element permanent.

### ✅ Good

```erb
<%= tag.div id: "cart-counter", data: { turbo_permanent: true } do %>1 item<% end %>
<%= tag.div id: "flash-messages", data: { turbo_permanent: nil } do %>Saved<% end %>
```

### 🚫 Bad

```erb
<%= tag.div id: "cart-counter", data: { turbo_permanent: false } do %>1 item<% end %>
<%= tag.div id: "flash-messages", data: { turbo_permanent: "false" } do %>Saved<% end %>
```

## References

- [Turbo: `data-turbo-permanent` attribute](https://turbo.hotwired.dev/handbook/drive#permanent-elements)
- [HTML: Boolean Attributes](https://developer.mozilla.org/en-US/docs/Glossary/Boolean/HTML)
