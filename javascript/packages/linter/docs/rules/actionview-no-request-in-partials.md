# Linter Rule: Disallow reading `request` in partials

**Rule:** `actionview-no-request-in-partials`

## Description

Disallow reading `request` inside partials. A partial is any template whose filename begins with an underscore (e.g. `_navigation.html.erb`). Pass the values the partial needs in as locals instead.

## Rationale

A partial that reads `request.path` has an input that does not appear in its `render` call or in its strict locals declaration, so its dependency on the current request is hidden from everyone who renders it.

The hidden input also breaks the partial outside of a request. When a partial is rendered from a background job or a Turbo Stream broadcast, Rails builds a placeholder request, so `request.path` and `request.host` return values that have nothing to do with the page the partial ends up on. In a mailer, `request` is `nil`. Passing the value as a local makes the partial work the same way wherever it is rendered.

For the Content Security Policy nonce, use the `content_security_policy_nonce` helper that Rails provides.

The rule also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out. Templates that are not partials, including layouts and full views, are not checked.

### Locals named `request`

The rule treats `request` as the one from Rails unless the partial itself shows that it is something else. A strict local, a local variable, or a block argument named `request` is not flagged, and neither is the local that Rails sets for a partial named `_request.html.erb` that has no strict locals declaration.

A local that is only passed by the caller is flagged, because nothing in the partial tells it apart from the Rails `request`. Declare it as a strict local with `<%# locals: (request:) %>`.

## Examples

### ✅ Good

```erb [app/views/layouts/application.html.erb]
<%= render "shared/navigation", current_path: request.path %>
```

```erb [app/views/shared/_navigation.html.erb]
<%# locals: (current_path:) %>

<%= link_to "About", about_path, class: ("active" if current_path == about_path) %>
```

### 🚫 Bad

```erb [app/views/shared/_navigation.html.erb]
<%= link_to "About", about_path, class: ("active" if request.path == about_path) %>
```

```erb [app/views/shared/_share.html.erb]
<%= text_field_tag :url, request.original_url %>
```

```erb [app/views/shared/_navigation.html.erb]
<%# locals: (current_path: request.path) %>

<%= link_to "About", about_path, class: ("active" if current_path == about_path) %>
```

## References

- [Rails Guide: The `request` Object](https://guides.rubyonrails.org/action_controller_overview.html#the-request-object)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
