# Linter Rule: Disallow `session` in partials

**Rule:** `actionview-no-session-in-partials`

## Description

Disallow reading or changing `session` inside partials. A partial is any template whose filename begins with an underscore (e.g. `_banner.html.erb`). Pass the values the partial needs in as locals instead.

## Rationale

A partial that reads `session[:theme]` has an input that does not appear in its `render` call or in its strict locals declaration, so its dependency on the visitor's session is hidden from everyone who renders it.

The hidden input also breaks the partial outside of a request. When a partial is rendered from a background job or a Turbo Stream broadcast there is no session, so `session[:theme]` is `nil` and the partial renders the wrong content without raising an error. In a mailer, `session` is not defined at all. Passing the value as a local makes the partial work the same way wherever it is rendered.

Changing the session in a partial is worse, because rendering the partial then affects the requests that follow, and Rails raises an error when it happens outside of a request. That belongs in the controller.

The rule also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out. Templates that are not partials, including layouts and full views, are not checked.

### Locals named `session`

The rule treats `session` as the one from Rails unless the partial itself shows that it is something else. A strict local, a local variable, or a block argument named `session` is not flagged, and neither is the local that Rails sets for a partial named `_session.html.erb` that has no strict locals declaration.

A local that is only passed by the caller is flagged, because nothing in the partial tells it apart from the Rails `session`. Declare it as a strict local with `<%# locals: (session:) %>`.

## Examples

### ✅ Good

```erb [app/views/layouts/application.html.erb]
<%= render "shared/banner", dismissed: session[:banner_dismissed] %>
```

```erb [app/views/shared/_banner.html.erb]
<%# locals: (dismissed:) %>

<% unless dismissed %>
  <p>Welcome!</p>
<% end %>
```

### 🚫 Bad

```erb [app/views/shared/_banner.html.erb]
<% unless session[:banner_dismissed] %>
  <p>Welcome!</p>
<% end %>
```

```erb [app/views/shared/_banner.html.erb]
<% session[:banner_seen] = true %>
```

```erb [app/views/shared/_banner.html.erb]
<%# locals: (dismissed: session[:banner_dismissed]) %>

<% unless dismissed %>
  <p>Welcome!</p>
<% end %>
```

## References

- [Rails Guide: Sessions](https://guides.rubyonrails.org/action_controller_overview.html#session)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
