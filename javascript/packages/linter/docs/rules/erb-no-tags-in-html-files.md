# Linter Rule: Disallow ERB tags in plain `.html` files

**Rule:** `erb-no-tags-in-html-files`

## Description

Warns when a plain `.html` file contains ERB tags. Reports once per file, at the first ERB tag in the source.

## Rationale

A plain `.html` file is usually served as a static file, without an ERB engine. Its tags are not evaluated then and reach the browser as they are written. Often the file was meant to be a template and has the wrong name or place: move it to an `.html.erb` file that the application renders, or remove the tags.

Escaped literal tags that start with `<%%` are ignored. ERB comments count as well, `herb:disable` comments included, because they also reach the browser.

## Examples

### ✅ Good

```html [public/index.html]
<h1>Welcome</h1>
```

```erb [app/views/pages/home.html.erb]
<h1><%= @title %></h1>
```

```erb [app/views/pages/home.herb]
<h1><%= @title %></h1>
```

```html [public/example.html]
<pre><%%= title %></pre>
```

### 🚫 Bad

```html [public/index.html]
<h1><%= @title %></h1>
```

```html [app/views/pages/home.html]
<% if @user %>
  <p>Hello, <%= @user.name %></p>
<% end %>
```

```html [public/404.html]
<%# TODO: add illustration %>
<h1>Page not found</h1>
```

### Notes

::: tip One offense per file
The rule reports a file once, at its first ERB tag, because the problem is the file and not the single tag. To leave out files or folders, use `exclude` under the rule in `.herb.yml`:

```yaml
linter:
  rules:
    erb-no-tags-in-html-files:
      exclude:
        - "app/javascript/templates/**/*"
```
:::

::: tip Other template languages
Projects whose `.html` files hold another template language with `<% %>` tags (such as Underscore or EJS) can exclude those files in `.herb.yml` or turn this rule off.
:::

## References

- [Action View - Templates](https://guides.rubyonrails.org/action_view_overview.html#templates)
- [`erb-require-template-format`](./erb-require-template-format.md)
