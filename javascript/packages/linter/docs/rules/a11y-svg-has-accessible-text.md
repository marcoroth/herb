# Linter Rule: SVG must have accessible text

**Rule:** `a11y-svg-has-accessible-text`

## Description

Enforce that `<svg>` elements have accessible text via `aria-label`, `aria-labelledby`, or a nested `<title>` element. Decorative SVGs should be hidden with `aria-hidden="true"` or marked with `role="presentation"` or `role="none"`.

## Rationale

SVG images without accessible text are invisible to screen readers and other assistive technologies. Every meaningful SVG should have a text alternative so that non-sighted users understand its purpose. Decorative SVGs that convey no meaning should be explicitly hidden with `aria-hidden="true"`, or given a presentational role, to avoid confusing assistive technology users. A presentational role is only honored when the `<svg>` is not focusable and has no ARIA attributes, so an `<svg>` with a `tabindex` or an attribute like `aria-describedby` still needs accessible text.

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

## References

- [WAI: SVG Accessibility](https://www.w3.org/wiki/SVG_Accessibility)
- [WAI-ARIA: presentation role](https://www.w3.org/TR/wai-aria-1.2/#presentation)
- [Deque: svg-img-alt](https://dequeuniversity.com/rules/axe/4.10/svg-img-alt)
