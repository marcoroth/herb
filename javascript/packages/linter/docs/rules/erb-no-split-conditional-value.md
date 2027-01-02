# Linter Rule: Disallow splitting the value of a conditional over several ERB tags

**Rule:** `erb-no-split-conditional-value`

## Description

Disallow `if`, `unless`, `case` and `begin` expressions that are spread over several ERB tags when their value is used, for example by assigning it to a variable. Use a ternary, write the expression in a single ERB tag, or move it to a helper method.

## Rationale

ERB tags are meant to alternate between Ruby and markup. When a conditional only computes a value, the tags around its branches add noise and make the template look like it renders something.

It is also fragile. Everything between two tags compiles to a write to the output, and the last expression of a branch is its value. The conditional below works when every tag is on its own line, but `title` becomes a single space when the same tags are on one line.

```erb
<p><% title = if admin? %> <% "Admin" %> <% else %> <% "Home" %> <% end %><%= title %></p>
```

Markup in a branch has a similar problem. It is output where the conditional is written, and not where the variable is used.

Assigning the variable inside every branch is not reported, because the value doesn't depend on the text between the tags.

For an `if` or `unless` with at most one `else` and a single expression on one line in each branch, the message contains the whole expression rewritten as a ternary.

## Examples

### ✅ Good

```erb
<% title = admin? ? t(".admin") : t(".home") %>

<h1><%= title %></h1>
```

```erb
<% attributes = button_attributes(kind) %>

<%= tag.button "Save", data: attributes %>
```

```erb
<% if admin? %>
  <% title = t(".admin") %>
<% else %>
  <% title = t(".home") %>
<% end %>

<h1><%= title %></h1>
```

```erb
<% title = capture do %>
  <% if admin? %>
    <b>Admin</b>
  <% else %>
    Home
  <% end %>
<% end %>

<h1><%= title %></h1>
```

### 🚫 Bad

```erb
<% title = if admin? %>
  <% t(".admin") %>
<% else %>
  <% t(".home") %>
<% end %>

<h1><%= title %></h1>
```

```erb
<% attributes = case kind %>
<% when "primary" %>
  <% { action: "click->button#primary" } %>
<% when "secondary" %>
  <% { action: "click->button#secondary" } %>
<% end %>

<%= tag.button "Save", data: attributes %>
```

```erb
<% title = if admin? %>
  <b>Admin</b>
<% else %>
  Home
<% end %>

<h1><%= title %></h1>
```

## References

- [Ruby Documentation: Control Expressions](https://docs.ruby-lang.org/en/master/syntax/control_expressions_rdoc.html)
