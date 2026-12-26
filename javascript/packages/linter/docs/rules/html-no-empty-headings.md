# Linter Rule: Disallow empty headings

**Rule:** `html-no-empty-headings`

## Description

Disallow headings (`h1`, `h2`, etc.) with no accessible content.

Text, ERB output, images with `alt` text and elements with a non-blank `aria-label` or `aria-labelledby` count as accessible content. A heading that has a non-blank `aria-label` or `aria-labelledby` itself is not empty either. An `aria-labelledby` that only refers to its own element adds nothing, so it doesn't count. Content inside elements that are hidden with `hidden` or `aria-hidden="true"` doesn't count, and neither do images with `role="presentation"` or `role="none"`.

## Rationale

Headings relay the structure of a webpage and provide a meaningful, hierarchical order of its content. If headings are empty or its text contents are inaccessible, this could confuse users or prevent them accessing sections of interest.

## Examples

### ✅ Good

```erb
<h1>Heading Content</h1>

<h1><span>Text</span></h1>

<h1><img src="logo.svg" alt="Acme"></h1>

<h1 aria-label="Acme"><svg></svg></h1>

<div role="heading" aria-level="1">Heading Content</div>

<h1 aria-hidden="true">Heading Content</h1>

<h1 hidden>Heading Content</h1>
```

### 🚫 Bad

```erb
<h1></h1>

<h2></h2>

<h3></h3>

<h4></h4>

<h5></h5>

<h6></h6>

<div role="heading" aria-level="1"></div>

<h1><span aria-hidden="true">Inaccessible text</span></h1>

<h1><img src="logo.svg" alt=""></h1>
```

## References

- [`<h1>`–`<h6>`: The HTML Section Heading elements](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/Heading_Elements)
- [ARIA: `heading` role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/heading_role)
- [ARIA: `aria-hidden` attribute](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-hidden)
- [ARIA: `aria-level` attribute](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-level)

Inspired by [ember-template-lint](https://github.com/ember-template-lint/ember-template-lint/blob/master/docs/rule/no-empty-headings.md)
