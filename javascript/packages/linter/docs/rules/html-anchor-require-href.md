# Linter Rule: Require `href` attribute on `<a>` tags

**Rule:** `html-anchor-require-href`

## Description

An `<a>` element that has an `href` attribute represents a hyperlink (a hypertext anchor) labeled by its contents. Links should go somewhere. If you want to perform an action without navigating the user to a new URL, use a `<button>` instead.

## Rationale

Anchor tags without an `href` attribute are not focusable via keyboard navigation and are not visible to screen readers. This makes them inaccessible to users who rely on assistive technologies.

Adding `tabindex="0"` to an `<a>` without an `href` does not fix this, and the rule still reports it. The attribute makes the element focusable, but assistive technologies still don't expose it as a link or any other interactive control, so `<a tabindex="0">` behaves the same as `<span tabindex="0">`. Adding `role="button"` as well makes assistive technologies announce it as a button, but you then have to handle <kbd>Space</kbd> and the rest of a button's keyboard behavior yourself, which a `<button>` already does. If the element performs an action and doesn't navigate anywhere, use a `<button type="button">` and style it like a link if that is the look you want. A `<button>` is focusable, is announced as a button, and responds to both <kbd>Enter</kbd> and <kbd>Space</kbd> without extra JavaScript.

## Examples

### ✅ Good

```erb
<a href="https://alink.com">I'm a real link</a>
```

```erb
<button type="button" data-action="click->example#doSomething">I perform an action</button>
```

### 🚫 Bad

```erb
<a>Go to Page</a>
```

```erb
<a href="#">Go to Page</a>
```

```erb
<a data-action="click->example#doSomething">I'm a fake link</a>
```

```erb
<a tabindex="0" data-action="click->example#doSomething">I'm a focusable fake link</a>
```

```erb
<a tabindex="0" role="button" data-action="click->example#doSomething">I'm a focusable fake button</a>
```

## References

* [MDN: The Anchor element](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/a)
* [HTML Spec: The `a` element](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-a-element)
* [WAI-ARIA 1.2: `link` role](https://www.w3.org/TR/wai-aria-1.2/#link)
* [Primer: Links](https://primer.style/design/accessibility/links)
* [Links vs. Buttons in Modern Web Applications](https://marcysutton.com/links-vs-buttons-in-modern-web-applications)
* [Button vs. Link](https://a11y-101.com/design/button-vs-link)
* [MDN: ARIA button role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/button_role)
* [Disabled Links](https://www.scottohara.me/blog/2021/05/28/disabled-links.html)
* [`erblint-github`: `LinkHasHref`](https://github.com/github/erblint-github/blob/main/docs/rules/accessibility/link-has-href.md)
