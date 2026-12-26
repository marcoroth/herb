# Linter Rule: Avoid generic link text

**Rule:** `a11y-avoid-generic-link-text`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable a11y-avoid-generic-link-text
```

```shell [herb]
bundle exec herb lint --enable a11y-avoid-generic-link-text
```
:::

## Description

Avoid setting generic link text like "Click here", "Read more", and "Learn more" which do not make sense when read out of context.

## Rationale

Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context. Links should clearly describe their destination.

A static `aria-label` only exempts a link when it contains the visible text as whole words, ignoring case, punctuation, and extra whitespace, and when the label is not generic itself. This preserves the visible label in the accessible name, as required by WCAG 2.5.3 (Label in Name). Text inside nested elements counts as visible text, except in `<script>`, `<style>`, and `<template>` elements and in elements with `hidden` or `aria-hidden="true"`. An empty `aria-label` or `aria-labelledby` counts as missing. Character references such as `&nbsp;` are decoded before comparing when they appear in HTML, but text from a Ruby string argument is compared as written because Rails escapes it. Links with a non-empty `aria-labelledby`, a dynamic `aria-label`, or ERB output or control flow in their text are skipped because their accessible names cannot be checked statically. These checks also apply to Action View `link_to` helpers.

## Banned generic text

- `Read more`
- `Learn more`
- `Click here`
- `More`
- `Link`
- `Here`

## Examples

### ✅ Good

```erb
<a href="github.com/about">Learn more about GitHub</a>
```

```erb
<a href="github.com/new">Create a new repository</a>
```

```erb
<a aria-label="Learn more about GitHub" href="github.com/about">Learn more</a>
```

```erb
<a aria-labelledby="desc" href="github.com/about">Learn more</a>
```

```erb
<a href="/pricing">Read more<span class="sr-only"> about pricing</span></a>
```

### 🚫 Bad

```erb
<a href="/guide" aria-label="Documentation">Learn more</a>
```

```erb
<a href="/contact" aria-label="Where to find us">Here</a>
```

```erb
<a href="/guide" aria-label="Learn more">Learn more</a>
```

```erb
<a href="/guide"><span>Learn more</span></a>
```

```erb
<a href="github.com/about">Learn more</a>
```

```erb
<a href="github.com/about">Read more</a>
```

```erb
<a href="github.com/new">Click here</a>
```

```erb
<a href="github.com">More</a>
```

```erb
<a href="github.com">Link</a>
```

```erb
<a href="github.com">Here</a>
```

## References

- [WCAG 2.5.3: Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html)
- [erblint-github: AvoidGenericLinkText](https://github.com/github/erblint-github/blob/main/lib/erblint-github/linters/github/accessibility/avoid_generic_link_text.rb)
- [erblint-github docs](https://github.com/github/erblint-github/blob/main/docs/rules/accessibility/avoid-generic-link-text.md)
