# Linter Rule: Disallow `Current` attributes in partials

**Rule:** `actionview-no-current-attributes-in-partials`

## Description

Disallow reading or assigning `Current` attributes inside partials. A partial is any template whose filename begins with an underscore (e.g. `_card.html.erb`). Pass the values the partial needs in as locals instead.

## Rationale

`Current` is a subclass of `ActiveSupport::CurrentAttributes`, which holds request-wide state such as the signed-in user or account. A partial that reads `Current.user` has an input that does not appear in its `render` call or in its strict locals declaration, so its dependencies are hidden from everyone who renders it.

The hidden input also breaks the partial outside of a request. Rails resets `Current` before and after every request and job, so a partial rendered from a background job, a mailer, or a Turbo Stream broadcast sees `nil` where the controller would have set a value. Passing the value as a local makes the partial work the same way wherever it is rendered.

Assigning a `Current` attribute in a partial is worse, because it changes request-wide state for every template rendered after it. That belongs in the controller.

The rule flags attribute reads and writes on `Current`, and on a `Current` class inside a namespace such as an engine's `Alchemy::Current`. It also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out. Constants defined inside `Current`, such as `Current::DEFAULT_LOCALE`, are not flagged. Templates that are not partials, including layouts and full views, are not checked.

## Examples

### ✅ Good

```erb [app/views/posts/show.html.erb]
<%= render "posts/header", user: Current.user %>
```

```erb [app/views/posts/_header.html.erb]
<%# locals: (user:) %>

<p>Signed in as <%= user.name %></p>
```

### 🚫 Bad

```erb [app/views/posts/_header.html.erb]
<p>Signed in as <%= Current.user.name %></p>
```

```erb [app/views/posts/_header.html.erb]
<% if Current.account.admin? %>
  <%= link_to "Settings", account_settings_path %>
<% end %>
```

```erb [app/views/posts/_header.html.erb]
<% Current.user = user %>
```

```erb [app/views/posts/_header.html.erb]
<%# locals: (user: Current.user) %>

<p>Signed in as <%= user.name %></p>
```

## References

- [`ActiveSupport::CurrentAttributes`](https://api.rubyonrails.org/classes/ActiveSupport/CurrentAttributes.html)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
