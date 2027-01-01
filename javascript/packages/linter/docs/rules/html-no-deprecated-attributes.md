# Linter Rule: Disallow deprecated attributes

**Rule:** `html-no-deprecated-attributes`

## Description

Disallows attributes that are deprecated in HTML, SVG and MathML, and names the replacement where there is one.

An attribute can be deprecated on one element and valid on another. For example, `width` is deprecated on `<table>` but not on `<img>`. Attributes passed to Action View helpers like `link_to` are checked too.

When the value is static, the message suggests a replacement for that value if there is one, for example `vertical-align: top` for `valign="top"`. It also points out what the replacement leaves out, such as the margin that a table needs inside of `<div align="center">`.

## Rationale

Browsers still support many of these attributes, so a page that uses one keeps working and the problem goes unnoticed. Most of them describe presentation that belongs in CSS, like `bgcolor` and `cellpadding`. Others belong to features that browsers no longer support.

Attributes on an obsolete element aren't reported, because [`html-no-obsolete-tags`](./html-no-obsolete-tags.md), [`svg-no-deprecated-tags`](./svg-no-deprecated-tags.md) and [`mathml-no-deprecated-tags`](./mathml-no-deprecated-tags.md) already report the element itself. The `scoped` attribute on `<style>` is allowed, because Herb uses it for scoped styles.

## Examples

### ✅ Good

```erb
<table class="products">
  <tr>
    <td class="price"><%= product.price %></td>
  </tr>
</table>
```

```erb
<img src="/logo.png" alt="Logo" width="100">
```

```erb
<svg aria-hidden="true"><use href="#icon"></use></svg>
```

### 🚫 Bad

```erb
<table cellpadding="4" bgcolor="#eee">
  <tr>
    <td valign="top"><%= product.price %></td>
  </tr>
</table>
```

```erb
<%= link_to "Home", root_path, name: "home" %>
```

```erb
<svg aria-hidden="true"><use xlink:href="#icon"></use></svg>
```

## Configuration

Many email clients need attributes like `cellpadding` and `bgcolor`, so the rule skips mailer views and mail layouts by default. It excludes `**/*mailer*/**/*` and `**/layouts/*mail*`. If your email templates live somewhere else, set `exclude` in your `.herb.yml`:

```yaml
linter:
  rules:
    html-no-deprecated-attributes:
      exclude:
        - "**/*mailer*/**/*"
        - "**/layouts/*mail*"
        - "app/views/newsletters/**/*"
```

## References

- [WHATWG: Non-conforming features](https://html.spec.whatwg.org/multipage/obsolete.html#non-conforming-features)
- [MDN: SVG attribute reference](https://developer.mozilla.org/docs/Web/SVG/Reference/Attribute)
- [MDN: MathML attribute reference](https://developer.mozilla.org/docs/Web/MathML/Reference/Attribute)
