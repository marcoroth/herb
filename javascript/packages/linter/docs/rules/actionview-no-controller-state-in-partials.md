# Linter Rule: Disallow reading the current controller or action in partials

**Rule:** `actionview-no-controller-state-in-partials`

## Description

Disallow reading `action_name`, `controller_name`, `controller_path` and `controller` inside partials. A partial is any template whose filename begins with an underscore (e.g. `_form.html.erb`). Pass what the partial needs in as a local instead.

## Rationale

A partial that checks `action_name` has an input that does not appear in its `render` call or in its strict locals declaration. Rendering the same partial from another action or controller, or renaming either of them, changes the output without any change to the partial or its locals.

Forms are a common example. When saving fails, the `create` action usually renders the `new` template again, but `action_name` is `"create"` at that point. A form that checks for `"new"` then looks different after a validation error.

Fragment caching has the same problem. The cache key does not include the current action, so a cached partial can show the output of one page on another.

The template that renders the partial knows which page it belongs to, so it can make the decision and pass the result in. Templates that are not partials, including layouts and full views, are not checked. The rule also checks the defaults in a strict locals declaration, since Rails evaluates them whenever the caller leaves a local out.

### Locals with the same name

A strict local, a local variable, or a block argument named `controller` or `action_name` is not flagged. A local that is only passed by the caller is flagged, because nothing in the partial tells it apart from the Rails helper. Declare it as a strict local with `<%# locals: (action_name:) %>`.

## Examples

### ✅ Good

```erb [app/views/products/new.html.erb]
<%= render "form", product: @product, show_terms: true %>
```

```erb [app/views/products/_form.html.erb]
<%# locals: (product:, show_terms: false) %>

<% if show_terms %>
  <p>By adding a product you accept the terms.</p>
<% end %>
```

```erb [app/views/layouts/application.html.erb]
<%= render "shared/navigation", section: controller_name %>
```

### 🚫 Bad

```erb [app/views/products/_form.html.erb]
<% if action_name == "new" %>
  <p>By adding a product you accept the terms.</p>
<% end %>
```

```erb [app/views/shared/_navigation.html.erb]
<%= link_to "Products", products_path, class: ("active" if controller_name == "products") %>
```

```erb [app/views/shared/_toolbar.html.erb]
<% if controller.action_name == "edit" %>
  <button type="submit">Save</button>
<% end %>
```

## References

- [`AbstractController::Base#action_name`](https://api.rubyonrails.org/classes/AbstractController/Base.html)
- [`ActionController::Metal#controller_name`](https://api.rubyonrails.org/classes/ActionController/Metal.html)
- [Rails Guide: Using Partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
