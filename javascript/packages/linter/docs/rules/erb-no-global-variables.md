# Linter Rule: Disallow global variables in templates

**Rule:** `erb-no-global-variables`

## Description

Disallow reading or assigning Ruby global variables, such as `$rollout`, in templates. The rule checks every template, including partials, layouts and full views.

## Rationale

A global variable can be set from anywhere in the application, so a template that reads one has an input that cannot be traced from the code that renders it. Every request and thread in the process shares the same variable, so a value assigned while rendering one page can show up in a page rendered for someone else.

Passing the value into the template, or reading it through a helper, gives the dependency a name and one place to look for it. For a value that is only needed inside the template, a local variable is enough.

The rule also checks the defaults in a strict locals declaration. Ruby's special variables that are written with punctuation or digits, such as `$!`, `$$` and `$1`, are not flagged, since Ruby sets those itself.

## Examples

### ✅ Good

```erb
<% if feature_enabled?(:new_navigation) %>
  <nav>New navigation</nav>
<% end %>
```

```erb
<% total = items.sum(&:price) %>
<p><%= total %></p>
```

### 🚫 Bad

```erb
<% if $rollout.active?(:new_navigation, @user) %>
  <nav>New navigation</nav>
<% end %>
```

```erb
<% $total = items.sum(&:price) %>
```

## References

- [Ruby Docs: Global Variables](https://docs.ruby-lang.org/en/master/syntax/assignment_rdoc.html#label-Global+Variables)
