# Linter Rule: Disallow labels that replace the content of a heading

**Rule:** `a11y-no-heading-label-override`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable a11y-no-heading-label-override
```

```shell [herb]
bundle exec herb lint --enable a11y-no-heading-label-override
```
:::

## Description

Disallow `aria-label` and `aria-labelledby` on a heading that has accessible content of its own. A heading is an `<h1>` to `<h6>` element, or any element with `role="heading"`.

## Rationale

ARIA allows authors to name a heading, but the name replaces the content of the heading for assistive technologies. Screen reader users then hear, and navigate by, different text than the one shown on the page. The label is also easy to forget when the visible text changes. The ARIA Authoring Practices Guide recommends naming headings through their visible content.

A label is fine when the content of the heading is not enough to name it, for example when it only holds an icon, an image without an `alt` text, or text hidden with `aria-hidden="true"`. This rule does not report those headings, or headings inside hidden elements. ERB output counts as accessible content, because its value is only known when the template renders.

An `aria-labelledby` that includes the heading's own `id` keeps the content as part of the name, so it is allowed. The rule also skips an `aria-labelledby` when a dynamic value makes it impossible to tell whether the heading references itself.

A heading with another role, like `role="tab"`, is no longer a heading and is not checked. Neither is a heading with a dynamic `role`. Roles that cannot be named, like `role="none"`, are covered by [`a11y-no-aria-label-misuse`](./a11y-no-aria-label-misuse.md).

## Examples

### ✅ Good

```erb
<h1>Page title</h1>
```

```erb
<h1><%= @post.title %></h1>
```

```erb
<h1 aria-label="Welcome">
  <span aria-hidden="true">Wel</span><span aria-hidden="true">come</span>
</h1>
```

```erb
<h2 id="orders" aria-labelledby="orders orders-status">Orders</h2>
<span id="orders-status">3 open</span>
```

### 🚫 Bad

```erb
<h1 aria-label="This replaces the page title">Page title</h1>
```

```erb
<h1 aria-label="Blog post"><%= @post.title %></h1>
```

```erb
<h2 aria-labelledby="orders-status">Orders</h2>
<span id="orders-status">3 open</span>
```

```erb
<div role="heading" aria-level="2" aria-label="Other section">Section</div>
```

## References

- [ARIA Authoring Practices Guide: Providing Accessible Names and Descriptions](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/)
- [WAI-ARIA: `heading` role](https://w3c.github.io/aria/#heading)
- [Accessible Name and Description Computation](https://w3c.github.io/accname/)
