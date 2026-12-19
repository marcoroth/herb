# Linter Rule: Disallow unsafe ERB output inside `<script>` tags

**Rule:** `erb-no-unsafe-script-interpolation`

## Description

ERB interpolation in `<script>` tags must serialize Ruby data with `.to_json` or `json_escape` before it reaches JavaScript. Without serialization, user-controlled values can break out of string literals and execute arbitrary JavaScript.

How the serialized value has to be output depends on how your templates escape output, so the rule follows the `framework` and `template_engine` options in `.herb.yml`. In Action View, the value must be output raw with `<%== value.to_json %>`, because `<%= ... %>` would HTML-escape the JSON.

This rule also detects usage of `j()` and `escape_javascript()` inside `<script>` tags and recommends serialized JSON instead, because `j()` is only safe when the output is placed inside quoted string literals, a subtle requirement that is easy to get wrong.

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
  var name = <%== user.name.to_json %>;
</script>
```

With the same malicious input `"; alert(1); "`, `.to_json` safely renders:

```html
<script>
  var name = "\"; alert(1); \"";
</script>
```

The value stays contained as a string, and no code is executed.

### Why the serialized value is output raw in Action View

Action View HTML-escapes every `<%= ... %>` output that is not marked `html_safe`, and `.to_json` returns a plain String. Inside a `<script>` tag that escaping turns the JSON quotes into entities, so `<%= :en.to_json %>` renders as `&quot;en&quot;` and the JavaScript breaks. Outputting it with `<%== ... %>`, `raw` or `.html_safe` keeps the JSON intact.

Raw output is safe here because ActiveSupport's `.to_json` escapes `<`, `>`, `&`, U+2028 and U+2029, so a value like `"</script><b>"` renders as `"</script><b>"` and cannot end the `<script>` tag. That escaping is controlled by `ActiveSupport::JSON::Encoding.escape_html_entities_in_json`, which Rails enables by default. If your application turns it off, use `<%== json_escape(value.to_json) %>`, which escapes the same characters on its own.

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

Serialized JSON is safe in any position because it always produces a valid, quoted JavaScript value.

### The serialized value has to be the output

The rule only accepts an output tag when the value it prints is the result of `.to_json` or `json_escape`. Wrapping that result in `raw`, `.html_safe` or parentheses keeps it serialized, and so does a ternary whose branches are both serialized. `json_escape` counts only when its argument is already serialized, as in `json_escape(value.to_json)`, because it escapes characters in a JSON string and does not serialize a value on its own. A `.to_json` call somewhere else in the expression does not protect the rest of it. In this example only `config` is serialized, while `user.name` is printed as is:

```erb
<script>
  init(<%= setup(user.name, config.to_json) %>);
</script>
```

The rule checks every output tag inside the `<script>` element, including tags nested in control flow such as `<% if %>`, `<% case %>` or `<% items.each do |item| %>`.

## Frameworks and template engines

The `framework` and `template_engine` options in `.herb.yml` decide which form the rule asks for. Each combination escapes output in its own way, and a form that is correct in one of them renders broken or unsafe JavaScript in another.

| `framework` | `template_engine` | Expected form |
|---|---|---|
| `actionview` | any | `<%== value.to_json %>` |
| `hanami` | any | `<%== value.to_json(script_safe: true) %>` |
| `ruby` or `sinatra` | `erubi` or `erb` | `<%= value.to_json(script_safe: true) %>` |
| `ruby` or `sinatra` | `herb` | not covered yet |
| not set | any | any serialized value |

In Hanami, Sinatra and plain Ruby, `.to_json` comes from the JSON gem, which does not escape `</script>`. Printed raw, a value containing `</script>` ends the `<script>` tag and lets the rest of the value run as HTML. The rule asks for `.to_json(script_safe: true)` there, which escapes the `</` in `</script>`, and it also accepts `json_escape` for applications that define it.

With Erubi and `framework: ruby` or `framework: sinatra`, `<%= ... %>` does not escape output and `<%== ... %>` does, so the rule reports `<%== ... %>` because it HTML-escapes the JSON. With `template_engine: erb`, `<%== ... %>` is not valid syntax. Sinatra applications that enable the `escape_html` setting escape `<%= ... %>` output instead. `.herb.yml` cannot express that setting, so those templates need `<%== value.to_json(script_safe: true) %>`, which this rule reports as an offense.

Standalone `Herb::Engine` escapes output inside `<script>` tags for JavaScript string literals on its own, which turns `.to_json` output into an escaped string such as `\x22en\x22`. The rule does not cover that yet. With `template_engine: herb` and `framework: ruby` or `framework: sinatra` it runs the same checks as when `framework` is not set.

When `framework` is not set, the rule cannot tell how your templates escape output. It then only checks that the value is serialized, and every offense message points out that `framework` is missing from `.herb.yml`.

## Autofix

When the value is serialized and only the output tag is wrong, the autofix switches between `<%= ... %>` and `<%== ... %>`. In Action View it turns `<%= value.to_json %>` into `<%== value.to_json %>`. In Hanami it does the same for `.to_json(script_safe: true)` and `json_escape`, and with Erubi or ERB it turns `<%== ... %>` into `<%= ... %>` for those values. Unserialized output and a missing `script_safe: true` need a manual fix.

The autofix also leaves a tag alone when it sits inside a JavaScript string literal or comment, such as `'<%= value.to_json %>'` or `/* <%= value.to_json %> */`. HTML escaping is what keeps a quote or `*/` in the value from ending that string or comment, so printing it raw would let the value run as code. Remove the surrounding quotes, since `.to_json` already adds them.

In Action View the autofix also skips `.to_json(escape: false)` and `.to_json(escape_html_entities: false)`, because both turn off the escaping that keeps `</script>` out of the value. Wrap the value in `json_escape` to output it raw.

## Examples

### ✅ Good

```erb
<script>
  var name = <%== user.name.to_json %>;
</script>
```

```erb
<script>
  var data = <%== json_escape(config.to_json) %>;
</script>
```

```erb
<script>
  <%= raw settings.to_json %>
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
  var name = <%= user.name.to_json %>;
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

### ⚠️ Prefer serialized JSON over `j()` / `escape_javascript()`

```diff
- const url = '<%= j @my_path %>';
+ const url = <%== @my_path.to_json %>;
```

```diff
- const name = '<%= escape_javascript(user.name) %>';
+ const name = <%== user.name.to_json %>;
```

## References

- [Shopify/better-html — ScriptInterpolation](https://github.com/Shopify/better-html/blob/main/lib/better_html/test_helper/safe_erb/script_interpolation.rb)
- [`escape_javascript` / `j`](https://api.rubyonrails.org/classes/ActionView/Helpers/JavaScriptHelper.html#method-i-escape_javascript)
- [`json_escape`](https://api.rubyonrails.org/classes/ERB/Util.html#method-c-json_escape)
- [`ActiveSupport::JSON::Encoding.escape_html_entities_in_json`](https://api.rubyonrails.org/classes/ActiveSupport/JSON/Encoding.html)
- [JSON `script_safe` option](https://ruby.github.io/json/JSON.html)
