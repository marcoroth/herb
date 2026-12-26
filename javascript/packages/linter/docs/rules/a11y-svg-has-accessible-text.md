# Linter Rule: SVG must have accessible text

**Rule:** `a11y-svg-has-accessible-text`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable a11y-svg-has-accessible-text
```

```shell [herb]
bundle exec herb lint --enable a11y-svg-has-accessible-text
```
:::

## Description

Enforce that `<svg>` elements have accessible text via `aria-label`, `aria-labelledby`, or a nested `<title>` element. Decorative SVGs should be hidden with `aria-hidden="true"` or marked with `role="presentation"` or `role="none"`.

## Rationale

SVG images without accessible text are invisible to screen readers and other assistive technologies. Every meaningful SVG should have a text alternative so that non-sighted users understand its purpose. Decorative SVGs that convey no meaning should be explicitly hidden with `aria-hidden="true"`, or given a presentational role, to avoid confusing assistive technology users. Browsers ignore a presentational role when the element is focusable or carries a global ARIA attribute such as `aria-describedby`, so such an `<svg>` still needs accessible text. This rule is stricter than WAI-ARIA here. It ignores the presentational role when the `<svg>` has a `tabindex`, `focusable="true"`, or any `aria-*` attribute, including non-global ones like `aria-expanded`, since a decorative `<svg>` has no reason to carry ARIA state. It also ignores the role when ERB in the open tag, such as `<% if interactive %>tabindex="0"<% end %>`, could add one of those attributes.

## Examples

### ✅ Good

```erb
<svg aria-label="Company logo">
  <path d="..." />
</svg>
```

```erb
<svg aria-labelledby="chart-title">
  <title id="chart-title">Monthly sales chart</title>
  <path d="..." />
</svg>
```

```erb
<svg>
  <title>Search icon</title>
  <path d="..." />
</svg>
```

```erb
<svg aria-hidden="true">
  <path d="..." />
</svg>
```

```erb
<svg focusable="false" role="presentation">
  <path d="..." />
</svg>
```

### 🚫 Bad

```erb
<svg>
  <path d="..." />
</svg>
```

```erb
<svg class="icon">
  <use href="#icon-search" />
</svg>
```

```erb
<svg role="presentation" tabindex="0">
  <path d="..." />
</svg>
```

```erb
<svg role="presentation" focusable="true">
  <path d="..." />
</svg>
```

## References

- [WAI: SVG Accessibility](https://www.w3.org/wiki/SVG_Accessibility)
- [WAI-ARIA: presentation role](https://www.w3.org/TR/wai-aria-1.2/#presentation)
- [Deque: svg-img-alt](https://dequeuniversity.com/rules/axe/4.10/svg-img-alt)
