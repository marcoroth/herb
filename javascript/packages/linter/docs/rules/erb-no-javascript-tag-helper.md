# Linter Rule: Disallow `javascript_tag` helper

**Rule:** `erb-no-javascript-tag-helper`

## Description

Disallow the `javascript_tag` helper and use inline `<script>` tags instead. The helper is not deprecated in Rails. This rule is about keeping JavaScript where the parser can recognize it.

## Rationale

The content of a `<script>` tag is always treated as JavaScript. The body of a `javascript_tag` block sits outside any `<script>` tag in the template, so JavaScript like `if (1<a || b>1)` can be mistaken for a malformed HTML tag. An inline `<script>` tag avoids that.

[`erb-no-unsafe-script-interpolation`](./erb-no-unsafe-script-interpolation.md) and [`erb-no-statement-in-script`](./erb-no-statement-in-script.md) check the body of a `javascript_tag` block the same way they check a `<script>` tag, so both rules keep working if you disable this one.

## Examples

### ✅ Good

```erb
<script>
  if (a < 1) { alert("hello") }
</script>
```

### 🚫 Bad

```erb
<%= javascript_tag do %>
  if (a < 1) { <%= unsafe %> }
<% end %>
```

## Configuration

`javascript_tag` is an Action View helper, so this rule only applies to Action View projects and needs `framework` to be set:

```yaml
framework: actionview
```

## References

- [Shopify/better-html — `NoJavascriptTagHelper`](https://github.com/Shopify/better-html/blob/main/lib/better_html/test_helper/safe_erb/no_javascript_tag_helper.rb)
- [Shopify/erb_lint - `NoJavascriptTagHelper`](https://github.com/Shopify/erb_lint#nojavascripttaghelper)
- [`javascript_tag`](https://api.rubyonrails.org/classes/ActionView/Helpers/JavaScriptHelper.html#method-i-javascript_tag)
