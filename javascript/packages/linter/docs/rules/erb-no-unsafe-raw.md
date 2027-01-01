# Linter Rule: Disallow `raw()` and `.html_safe` in ERB output

**Rule:** `erb-no-unsafe-raw`

## Description

Disallow the use of `raw()` and `.html_safe` in ERB output tags. These methods bypass Rails' automatic HTML escaping, which is the primary defense against cross-site scripting (XSS) vulnerabilities.

## Rationale

Rails automatically escapes ERB output to prevent XSS. Using `raw()` or `.html_safe` disables this protection, allowing arbitrary HTML and JavaScript injection. Even when combined with other safe methods like `.to_json`, using `raw()` or `.html_safe` is still unsafe because the escaping bypass applies to the final output.

For example, `<%= raw unsafe.to_json %>` is flagged because `raw()` disables escaping on the entire expression, even though `.to_json` serializes the value safely. The `raw()` wrapper means any future changes to the expression could silently introduce a vulnerability.

Calling `.html_safe` directly on a String literal, like `<%= "<strong>Sale</strong>".html_safe %>`, is not flagged by this rule. The content is static, so there is no value that could ever carry injected input. Those cases are reported by [`actionview-no-unnecessary-html-safe`](./actionview-no-unnecessary-html-safe.md) instead, which points out that the content belongs in the template directly. Anything else, including an interpolated String like `<%= "<strong>#{name}</strong>".html_safe %>`, stays flagged here.

Output inside a `<script>` tag or a `javascript_tag` block is not checked by this rule, since HTML escaping doesn't make a value safe in JavaScript. [`erb-no-unsafe-script-interpolation`](./erb-no-unsafe-script-interpolation.md) checks the output there, so keep both rules enabled. A `javascript_tag` block with `type: "text/html"` contains HTML and is still checked here.

## Examples

### ✅ Good

```erb
<div class="<%= user_input %>"></div>
```

```erb
<p><%= user_input %></p>
```

### 🚫 Bad

```erb
<div class="<%= raw(user_input) %>"></div>
```

```erb
<div class="<%= user_input.html_safe %>"></div>
```

```erb
<p><%= raw(user_input) %></p>
```

```erb
<p><%= user_input.html_safe %></p>
```

## Across call sites

This rule also considers where a file is rendered. When the linter runs over a whole project it resolves the HTML ancestors that each call site places a file inside, following `render` calls and each template's conventional layout `yield`.

The rule already skips raw text elements such as `<script>` and `<title>`. That now extends across files, so a partial every call site renders inside a `<script>` is skipped too.

A `render` call with a dynamic partial name could render the same partial somewhere else. The partial is then still checked, unless that call is inside a `<script>` as well. Here, `partial_name` could be `"shared/data"`, so `shared/_data.html.erb` is not skipped:

```erb
<script><%= render "shared/data" %></script>
```

```erb
<div><%= render partial_name %></div>
```

The known part of a name is taken into account. `render "posts/#{type}"` can't render `shared/data`, so it doesn't change the result.

Action View helpers that render an element count as ancestors, so a `content_tag`, `tag.div` or `link_to` block nests what it wraps just like the equivalent HTML would.

A file is only skipped when every call site agrees. A file nothing renders, and a file that is also rendered outside of these elements, are both checked.

Layout resolution follows Rails' naming convention and cannot see a controller declaring `layout "..."` or `layout false`.

## References

- [Shopify/better-html — TagInterpolation](https://github.com/Shopify/better-html/blob/main/lib/better_html/test_helper/safe_erb/tag_interpolation.rb)
