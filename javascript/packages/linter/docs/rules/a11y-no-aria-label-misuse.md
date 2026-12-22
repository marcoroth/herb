# Linter Rule: No `aria-label` misuse

**Rule:** `a11y-no-aria-label-misuse`

## Description

Enforce that `aria-label` and `aria-labelledby` are only used on interactive elements or elements with a permitted ARIA role.

## Rationale

`aria-label` and `aria-labelledby` support is only guaranteed on interactive elements like `button` or `a`, or on static elements like `div` and `span` with a permitted `role`. Using these attributes on non-interactive elements without a role, or on elements like paragraphs, can lead to unexpected behavior with assistive technologies.

This rule will allow `aria-label` and `aria-labelledby` usage on `div` and `span` elements if set to a role other than the ones listed in [W3C: roles which cannot be named](https://w3c.github.io/aria/#namefromprohibited). This rule will never permit usage on `wbr`, which allows no `aria-*` attributes other than `aria-hidden`.

[ARIA in HTML](https://www.w3.org/TR/html-aria/#docconformance) marks `abbr`, `b`, `bdi`, `bdo`, `cite`, `code`, `del`, `em`, `i`, `ins`, `kbd`, `mark`, `p`, `pre`, `q`, `rp`, `rt`, `s`, `samp`, `small`, `strong`, `sub`, `sup`, `time`, `u`, and `var` as "Naming Prohibited" unless they have an explicit `role`. This rule treats them like `div` and `span`, so they need a `role` that can be named.

The `heading` role can be named, so `h1` to `h6` are only reported when an explicit `role` like `none` or `presentation` cannot be named. A label on a heading replaces its content for assistive technologies, so the [ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/) recommends naming headings through their visible content.

When the `role` attribute lists several roles, the rule uses the first one that is a recognized ARIA role, matched without regard to case, the same way browsers pick the role. A `role` that holds no recognized role counts as missing. The `doc-pageheader` and `doc-pagefooter` roles from [Digital Publishing ARIA](https://w3c.github.io/dpub-aria/) cannot be named either.

Elements whose role can be named, like `li`, `blockquote`, `address`, `dt`, `dd`, `dfn`, and `ruby`, are not restricted by this rule.

## Examples

### ✅ Good

```erb
<button aria-label="Close">
  <svg src="closeIcon"></svg>
</button>
```

```erb
<span>Hello</span>
```

```erb
<div role="dialog" aria-labelledby="dialogHeading">
  <h1 id="dialogHeading">Heading</h1>
</div>
```

```erb
<a href="/about" aria-label="About us">About</a>
```

```erb
<pre role="img" aria-label="ASCII art of a fish">ASCII art</pre>
```

```erb
<p role="note" aria-label="Shipping note">Orders ship within two days.</p>
```

### 🚫 Bad

```erb
<span aria-label="This is a tooltip">I am some text.</span>
```

```erb
<div aria-labelledby="heading1">Goodbye</div>
```

```erb
<p aria-label="This is not reliably announced">Orders ship within two days.</p>
```

```erb
<div role="none" aria-label="Hidden">Content</div>
```

```erb
<h2 role="presentation" aria-label="Section">Content</h2>
```

```erb
<time datetime="2026-12-20" aria-label="Today">December 20</time>
```

## References

- [erblint-github: NoAriaLabelMisuse](https://github.com/github/erblint-github/blob/main/lib/erblint-github/linters/github/accessibility/no_aria_label_misuse.rb)
- [erblint-github docs](https://github.com/github/erblint-github/blob/main/docs/rules/accessibility/no-aria-label-misuse.md)
- [W3C: roles which cannot be named](https://w3c.github.io/aria/#namefromprohibited)
- [ARIA in HTML: document conformance requirements](https://www.w3.org/TR/html-aria/#docconformance)
- [ARIA Authoring Practices Guide: providing accessible names and descriptions](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/)
- [Not so short note on aria-label usage](https://html5accessibility.com/stuff/2020/11/07/not-so-short-note-on-aria-label-usage-big-table-edition/)
