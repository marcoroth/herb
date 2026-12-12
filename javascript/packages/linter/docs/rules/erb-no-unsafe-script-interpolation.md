# Linter Rule: Disallow unsafe ERB output inside `<script>` tags

**Rule:** `erb-no-unsafe-script-interpolation`

## Description

ERB interpolation in `<script>` tags must use `.to_json` to safely serialize Ruby data into JavaScript. Without `.to_json`, user-controlled values can break out of string literals and execute arbitrary JavaScript.

This rule also detects usage of `j()` and `escape_javascript()` inside `<script>` tags and recommends `.to_json` instead, because `j()` is only safe when the output is placed inside quoted string literals, a subtle requirement that is easy to get wrong.

## Rationale

The main goal of this rule is to assert that Ruby data translates into JavaScript data, but never becomes JavaScript code. ERB output inside `<script>` tags is interpolated directly into the JavaScript context. Without proper serialization, an attacker can inject arbitrary JavaScript by manipulating the interpolated value.

For example, consider:

```erb
<script>
  var name = "<%= user.name %>";
</script>
```

If `user.name` contains `"; alert(1); "`, it renders as:

```html
<script>
  var name = ""; alert(1); "";
</script>
```

This is a Cross-Site Scripting (XSS) vulnerability, as the attacker breaks out of the string literal and executes arbitrary JavaScript.

Using `.to_json` properly escapes the value and wraps it in quotes:

```erb
<script>
  var name = <%= user.name.to_json %>;
</script>
```

With the same malicious input `"; alert(1); "`, `.to_json` safely renders:

```html
<script>
  var name = "\"; alert(1); \"";
</script>
```

The value stays contained as a string, and no code is executed.

### Why not `j()` or `escape_javascript()`?

`j()` escapes characters special inside JavaScript string literals (quotes, newlines, etc.), but it does **not** produce a quoted value. This means it's only safe when wrapped in quotes.

This works, but is fragile. In this example safety depends on the surrounding quotes:
```erb
<script>
  var name = '<%= j user.name %>';
</script>
```

Without quotes, `j()` provides no protection and is **UNSAFE**, so code can still be injected:

```erb
<script>
  var name = <%= j user.name %>;
</script>
```

If `user.name` is `alert(1)`, `j()` passes it through unchanged (no special characters to escape), rendering:

```html
<script>
  var name = alert(1);
</script>
```

This results in a Cross-Site Scripting (XSS) vulnerability, as the attacker-controlled value is interpreted as JavaScript code rather than a string/data.

`.to_json` is safe in any position because it always produces a valid, quoted JavaScript value.

### The serialized value has to be the output

The rule only accepts an output tag when the value it prints is the result of `.to_json` or `json_escape`. Wrapping that result in `raw`, `.html_safe` or parentheses keeps it safe, and so does a ternary whose branches are both serialized. A `.to_json` call somewhere else in the expression does not protect the rest of it. In this example only `config` is serialized, while `user.name` is printed as is:

```erb
<script>
  init(<%= setup(user.name, config.to_json) %>);
</script>
```

The rule checks every output tag inside the `<script>` element, including tags nested in control flow such as `<% if %>`, `<% case %>` or `<% items.each do |item| %>`.

A `<script>` element built with `tag.script`, `content_tag :script` or `javascript_tag` is checked the same way. Output tags inside the helper's block have to be serialized, and so does a content argument such as `tag.script(user.name)`. A plain string literal passed to `javascript_tag` is allowed, and an interpolated one is allowed when every interpolated value is serialized.

## Examples

### ✅ Good

```erb
<script>
  var name = <%= user.name.to_json %>;
</script>
```

```erb
<script>
  var data = <%== config.to_json %>;
</script>
```

```erb
<script>
  <%= raw unsafe.to_json %>
</script>
```

### 🚫 Bad

```erb
<script>
  var name = "<%= user.name %>";
</script>
```

```erb
<script>
  if (a < 1) { <%= unsafe %> }
</script>
```

```erb
<script>
  <%= @feature.html_safe %>
</script>
```

```erb
<script>
  var message = `<%= user.name %>`;
</script>
```

```erb
<script>
  <% items.each do |item| %>
    register("<%= item.name %>");
  <% end %>
</script>
```

```erb
<script>
  init(<%= setup(user.name, config.to_json) %>);
</script>
```

```erb
<%= tag.script do %>
  var name = "<%= user.name %>";
<% end %>
```

### ⚠️ Prefer `.to_json` over `j()` / `escape_javascript()`

```diff
- const url = '<%= j @my_path %>';
+ const url = <%= @my_path.to_json %>;
```

```diff
- const name = '<%= escape_javascript(user.name) %>';
+ const name = <%= user.name.to_json %>;
```

## References

- [Shopify/better-html — ScriptInterpolation](https://github.com/Shopify/better-html/blob/main/lib/better_html/test_helper/safe_erb/script_interpolation.rb)
- [`escape_javascript` / `j`](https://api.rubyonrails.org/classes/ActionView/Helpers/JavaScriptHelper.html#method-i-escape_javascript)
- [`json_escape`](https://api.rubyonrails.org/classes/ERB/Util.html#method-c-json_escape)
