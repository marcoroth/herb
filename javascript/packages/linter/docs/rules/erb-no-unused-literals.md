# Linter Rule: Disallow Ruby literals in ERB without output

**Rule:** `erb-no-unused-literals`

## Description

Disallow Ruby literal values inside ERB tags that do not produce output or side effects. Writing literals like `<% "string" %>` or `<% 123 %>` has no effect. The value is evaluated and discarded, making the line functionally useless.

This rule detects and warns about ERB tags containing:

- Literal strings
- Numeric values (integers, floats, rationals, imaginary)
- `true` and `false`
- `nil`
- Symbols
- Arrays, hashes, and ranges
- Regular expressions

## Rationale

These expressions are evaluated but unused, they don't produce output (not `<%= ... %>`), and they don't perform side effects (no assignments, method calls, or control flow). They're likely accidental leftovers, debugging artifacts, or misunderstandings of ERB syntax.

The last expression of a block is its return value, so a literal there isn't reported when the method can use that value. The same goes for the last expression in each branch of an `if`, `unless`, `case` or `begin` with a result that is used, for example by assigning it. This only applies when nothing is rendered between the literal and the end of the block or branch, because Ruby then returns the output buffer instead. Blocks of methods that ignore the return value, such as `each` or `times`, are still checked.

## Examples

### ✅ Good

```erb
<% if logged_in? %>
  <p>Welcome!</p>
<% end %>
```

```erb
<%= "Hello, #{user.name}" %>
```

```erb
<% data = Rails.cache.fetch("stats") do %>
  <% count = User.count %>
  <% { count: count } %>
<% end %>

<%= data[:count] %>
```

```erb
<% title = if admin? %>
  <% "Admin" %>
<% else %>
  <% "Home" %>
<% end %>

<%= title %>
```

### 🚫 Bad

```erb
<% "Logged in" %>
```

```erb
<% 42 %>
```

```erb
<% true %>
```

```erb
<% false %>
```

```erb
<% nil %>
```

```erb
<% [:foo, :bar] %>
```

```erb
<% /pattern/ %>
```

```erb
<% { key: "value" } %>
```

```erb
<% :symbol %>
```

```erb
<% @users.each do |user| %>
  <% { name: user.name } %>
<% end %>
```

## References

\-
