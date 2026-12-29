# Linter Rule: Disallow `eval` in ERB templates

**Rule:** `erb-no-eval`

## Description

Disallow running a string as Ruby code with `eval`, `instance_eval`, `class_eval`, or `module_eval` in ERB templates.

## Rationale

A string passed to `eval` runs with the same access as the rest of the application. If any part of the string comes from user input, such as a parameter or a value stored in the database, whoever controls that value can run code on the server.

It is also hard to work with when the string is safe. Editors, linters, and searches do not see the code inside of the string, so renaming a method or a route helper breaks the template without a warning.

Most uses have a direct replacement. Call the method by name, let Rails build the URL with `url_for`, or move the decision into a helper that lists the possible cases.

Calls to `instance_eval`, `class_eval` and `module_eval` that take a block, such as `builder.instance_eval { title "Products" }`, are not flagged, because the block is regular Ruby code. `eval` is only flagged when it is called without a receiver or on `self`, `Kernel`, `TOPLEVEL_BINDING` or a `binding`. On any other object, such as `redis.eval(script)`, the rule cannot tell whether it runs Ruby code.

## Examples

### ✅ Good

```erb
<%= link_to "Back", url_for(action: :index) %>
```

```erb
<%= render "products/list", products: @products %>
```

### 🚫 Bad

```erb
<%= link_to "Back", eval("#{controller_name}_path") %>
```

```erb
<%= eval(@widget.code) %>
```

```erb
<%= @product.instance_eval("price * quantity") %>
```

## References

- [`Kernel#eval`](https://docs.ruby-lang.org/en/master/Kernel.html#method-i-eval)
- [`BasicObject#instance_eval`](https://docs.ruby-lang.org/en/master/BasicObject.html#method-i-instance_eval)
