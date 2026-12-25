# Linter Rule: Disallow reading `params` in partials

**Rule:** `actionview-no-params-in-partials`

## Description

Disallow reading `params` inside partials. A partial is any template whose filename begins with an underscore (e.g. `_search.html.erb`). Pass the values the partial needs in as locals instead.

## Rationale

A partial that reads `params[:query]` has an input that does not appear in its `render` call or in its strict locals declaration, so its dependency on the URL is hidden from everyone who renders it. Rendering the same partial from another page only works if that page happens to use the same parameter name.

The hidden input also breaks the partial outside of a request. A partial rendered from a background job or a Turbo Stream broadcast has no original request to read from, so `params[:query]` is `nil` and the partial renders the wrong content without raising an error. Fragment caching has a similar problem, because a `cache` block whose key does not include the parameter serves the first visitor's version to everyone.

The rule also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out. Templates that are not partials, including layouts and full views, are not checked.

Partials in Action Mailer view directories (`app/views/*_mailer/`) are excluded by default, since `params` in a mailer view refers to the arguments passed to `UserMailer.with(...)`.

### Locals named `params`

The rule treats `params` as the one from Rails unless the partial itself shows that it is something else. A strict local, a local variable, or a block argument named `params` is not flagged, and neither is the local that Rails sets for a partial named `_params.html.erb` that has no strict locals declaration.

A local that is only passed by the caller is flagged, because nothing in the partial tells it apart from the Rails `params`. Declare it as a strict local with `<%# locals: (params:) %>`.

## Examples

### ✅ Good

```erb [app/views/posts/index.html.erb]
<%= render "posts/search", query: params[:query] %>
```

```erb [app/views/posts/_search.html.erb]
<%# locals: (query:) %>

<%= search_field_tag :query, query %>
```

### 🚫 Bad

```erb [app/views/posts/_search.html.erb]
<%= search_field_tag :query, params[:query] %>
```

```erb [app/views/posts/_tabs.html.erb]
<% if params[:tab] == "drafts" %>
  <p>Drafts</p>
<% end %>
```

```erb [app/views/posts/_search.html.erb]
<%# locals: (query: params[:query]) %>

<%= search_field_tag :query, query %>
```

## References

- [Rails Guide: Parameters](https://guides.rubyonrails.org/action_controller_overview.html#parameters)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
