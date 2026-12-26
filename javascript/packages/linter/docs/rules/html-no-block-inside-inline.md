# Linter Rule: No block elements inside inline elements

**Rule:** `html-no-block-inside-inline`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable html-no-block-inside-inline
```

```shell [herb]
bundle exec herb lint --enable html-no-block-inside-inline
```
:::

## Description

Prevent block-level elements from being placed inside inline elements.

## Rationale

Placing block-level elements (like `<div>`, `<p>`, `<section>`) inside inline elements (like `<span>`, `<a>`, `<strong>`) violates HTML content model rules and may lead to unpredictable rendering behavior across browsers.

This practice can cause:
- Invalid HTML that fails validation
- Inconsistent rendering across different browsers
- Layout issues and unexpected visual results
- Accessibility problems with screen readers

## Examples


### ✅ Good

```erb
<span>
  Hello <strong>World</strong>
</span>

<div>
  <p>Paragraph inside div (valid)</p>
</div>

<a href="#">
  <img src="icon.png" alt="Icon">
  <span>Link text</span>
</a>

<button type="button">
  <svg aria-hidden="true" viewBox="0 0 16 16">
    <path d="M0 0h16v16H0z"></path>
  </svg>
</button>
```

### 🚫 Bad

```erb
<span>
  <div>Invalid block inside span</div>
</span>

<span>
  <p>Paragraph inside span (invalid)</p>
</span>

<a href="#">
  <div class="card">
    <h2>Card title</h2>
    <p>Card content</p>
  </div>
</a>

<strong>
  <section>Section inside strong</section>
</strong>
```

## References

* [HTML Living Standard - Content models](https://html.spec.whatwg.org/multipage/dom.html#content-models)
* [HTML Living Standard - The SVG element](https://html.spec.whatwg.org/multipage/embedded-content-other.html#the-svg-element)
* [MDN - Block-level elements](https://developer.mozilla.org/en-US/docs/Web/HTML/Block-level_elements)
* [MDN - Inline elements](https://developer.mozilla.org/en-US/docs/Web/HTML/Inline_elements)
