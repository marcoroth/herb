# Linter Rule: Disallow invalid values for the `role` attribute

**Rule:** `html-aria-role-must-be-valid`

## Description

Disallow invalid or unknown values for the `role` attribute. The `role` attribute must match one of the recognized ARIA role values as defined by the [WAI-ARIA specification](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles).

## Rationale

ARIA `role` attributes are used to define the purpose of an element to assistive technologies. Using invalid, misspelled, or non-standard roles results in:

* Screen readers ignoring the role
* Broken accessibility semantics
* False sense of correctness

Validating against the official list of ARIA roles prevents silent accessibility failures.

The rule accepts the roles from WAI-ARIA 1.2, the WAI-ARIA 1.3 draft, the Graphics ARIA module, and the Digital Publishing ARIA module (the `doc-*` roles). The `role` attribute can list several space-separated roles as fallbacks, and the rule reports every role in that list that is not recognized. Roles are matched without regard to case, and only ASCII whitespace separates them.

## Examples

### ✅ Good

```html
<div role="button">Click me</div>
<nav role="navigation">...</nav>
<section role="region">...</section>
<span role="doc-pagebreak" aria-label="Page 7"></span>
<div role="generic img">...</div>
```

### 🚫 Bad

```html
<!-- typo -->
<div role="buton">Click me</div>

<!-- not a valid role -->
<nav role="nav">...</nav>

<!-- not in the ARIA spec -->
<section role="header">...</section>

<!-- the fallback role is valid, but `nav` is not -->
<nav role="nav navigation">...</nav>
```

## References

* [ARIA 1.2 Specification - Roles](https://www.w3.org/TR/wai-aria/#roles)
* [ARIA 1.3 Editor's Draft - Roles](https://w3c.github.io/aria/#roles)
* [Digital Publishing WAI-ARIA Module 1.1](https://www.w3.org/TR/dpub-aria-1.1/)
* [MDN: ARIA roles](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles)
