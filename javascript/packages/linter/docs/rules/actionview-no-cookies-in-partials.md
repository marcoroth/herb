# Linter Rule: Disallow `cookies` in partials

**Rule:** `actionview-no-cookies-in-partials`

## Description

Disallow reading or changing `cookies` inside partials. A partial is any template whose filename begins with an underscore (e.g. `_consent.html.erb`). Pass the values the partial needs in as locals instead.

## Rationale

A partial that reads `cookies[:time_zone]` has an input that does not appear in its `render` call or in its strict locals declaration, so its dependency on the visitor's browser is hidden from everyone who renders it.

The hidden input also breaks the partial outside of a request. When a partial is rendered from a background job or a Turbo Stream broadcast there are no cookies, so `cookies[:time_zone]` is `nil` and the partial renders the wrong content without raising an error. Signed and encrypted cookies raise an error instead, and in a mailer `cookies` is not defined at all. Passing the value as a local makes the partial work the same way wherever it is rendered.

Changing a cookie in a partial is worse, because rendering the partial then affects the requests that follow. That belongs in the controller.

The rule also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out. Templates that are not partials, including layouts and full views, are not checked.

### Locals named `cookies`

The rule treats `cookies` as the one from Rails unless the partial itself shows that it is something else. A strict local, a local variable, or a block argument named `cookies` is not flagged, and neither is the local that Rails sets for a partial named `_cookies.html.erb` that has no strict locals declaration.

A local that is only passed by the caller is flagged, because nothing in the partial tells it apart from the Rails `cookies`. Declare it as a strict local with `<%# locals: (cookies:) %>`.

## Examples

### ✅ Good

```erb [app/views/layouts/application.html.erb]
<%= render "shared/consent", accepted: cookies[:consent] == "accepted" %>
```

```erb [app/views/shared/_consent.html.erb]
<%# locals: (accepted:) %>

<% unless accepted %>
  <p>We use cookies.</p>
<% end %>
```

### 🚫 Bad

```erb [app/views/shared/_consent.html.erb]
<% unless cookies[:consent] == "accepted" %>
  <p>We use cookies.</p>
<% end %>
```

```erb [app/views/shared/_announcements.html.erb]
<% Announcement.visible(cookies.signed[:hidden_ids]).each do |announcement| %>
  <p><%= announcement.title %></p>
<% end %>
```

```erb [app/views/shared/_consent.html.erb]
<% cookies.permanent[:consent_shown] = true %>
```

## References

- [Rails Guide: Cookies](https://guides.rubyonrails.org/action_controller_overview.html#cookies)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
