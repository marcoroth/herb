# Linter Rule: Disallow locals that shadow a `render` option name

**Rule:** `actionview-no-render-option-shadowing`

## Description

Detects locals passed to the shorthand `render "partial", ...` form that share a name with a `render` option, such as `collection:`, `layout:` or `body:`. Every option the `render` view helper accepts is checked, taken from Herb's Action View helper registry.

## Rationale

`render` accepts a partial two ways, and the same keyword means different things in each. In the shorthand form the first argument names the partial and everything after it becomes the locals hash:

```ruby
render "products/card", collection: @products
# => render_partial(partial: "products/card", locals: { collection: @products })
```

In the keyword form it is a render option, and the partial is rendered once per item:

```ruby
render partial: "products/card", collection: @products
```

Both are valid and neither raises. A reader cannot tell from the call alone which was meant, and switching a call between the two forms during a refactor silently changes what it does.

Passing the value inside an explicit `locals:` hash removes the ambiguity. It produces exactly the same locals as the shorthand form, so the change is safe to make mechanically:

```ruby
render partial: "products/card", locals: { collection: @products }
```

This is a naming collision, not a mistake. A partial is free to take a local called `object` or `collection`, and plenty do, which is why the rule reports at `info` and points at the explicit form instead of asking you to rename anything.

Locals already written inside a `locals:` hash are never reported.

### Every option is reported

The options that pick what to render instead of a partial, such as `template:`, `body:` or `html:`, are reported as well. Next to `partial:` they never take effect, because Action View checks for `partial:` first, so `render partial: "products/card", body: "Hello"` renders the partial and drops `body`. They are still `render` options, and a local with the same name reads as one. Writing the local inside `locals:` makes the call mean the same thing whichever form it is written in.

`status:`, `location:` and `content_type:` are not reported. They are controller options, and the `render` view helper does not accept them, so in a view there is no option for a local of that name to be read as.

`partial:` and `locals:` are not reported by this rule. Herb's parser already reports both when they are passed to the shorthand form.

## Autofix

This rule is autocorrectable. The fix rewrites the call to the keyword form and moves every keyword into `locals:`, the ordinary ones included, so the partial receives exactly the same locals as before.

```erb
<%= render partial: "products/card", locals: { title: "Featured", body: "Hello" } %>
```

A call is reported without a fix when the keyword form would render something different, or when the call cannot be rewritten as a whole. That is the case for a `render` with a block, because the keyword form renders the `layout:` around the block in place of the partial, and for a partial name that is not a string literal.

## Examples

### ✅ Good

```erb
<%= render partial: "products/card", locals: { collection: @products } %>
```

```erb
<%= render partial: "products/card", collection: @products, as: :item %>
```

```erb
<%= render "products/card", title: "Featured", product: @product %>
```

### 🚫 Bad

```erb
<%= render "products/card", collection: @products %>
```

```erb
<%= render "shared/error_messages", object: @user %>
```

```erb
<%= render "products/card", layout: "wide" %>
```

```erb
<%= render "products/card", title: "Featured", body: "Hello" %>
```

## Configuration

This rule only applies to Action View projects, so it needs `framework` to be set:

```yaml
framework: actionview
```

## References

- [Action View - Rendering partials](https://guides.rubyonrails.org/layouts_and_rendering.html#using-partials)
- [Rails API - `ActionView::Helpers::RenderingHelper#render`](https://api.rubyonrails.org/classes/ActionView/Helpers/RenderingHelper.html#method-i-render)
