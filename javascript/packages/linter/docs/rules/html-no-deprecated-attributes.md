# Linter Rule: Disallow deprecated attributes

**Rule:** `html-no-deprecated-attributes`

## Description

Disallows attributes that are deprecated in HTML, SVG and MathML, and names the replacement where there is one.

An attribute can be deprecated on one element and valid on another. For example, `width` is deprecated on `<table>` but not on `<img>`. Attributes passed to Action View helpers like `link_to` are checked too.

When the value is static, the message suggests a replacement for that value if there is one, for example `vertical-align: top` for `valign="top"`. It also points out what the replacement leaves out, such as the margin that a table needs inside of `<div align="center">`.

## Rationale

Browsers still support many of these attributes, so a page that uses one keeps working and the problem goes unnoticed. Most of them describe presentation that belongs in CSS, like `bgcolor` and `cellpadding`. Others belong to features that browsers no longer support.

Attributes on an obsolete element aren't reported, because [`html-no-obsolete-tags`](./html-no-obsolete-tags.md), [`svg-no-deprecated-tags`](./svg-no-deprecated-tags.md) and [`mathml-no-deprecated-tags`](./mathml-no-deprecated-tags.md) already report the element itself. The `scoped` attribute on `<style>` is allowed, because Herb uses it for scoped styles.

## Autofix

The autofix covers the attributes that another attribute replaces exactly, and keeps the value:

- `xlink:href` becomes `href`.
- `mozallowfullscreen` and `webkitallowfullscreen` become `allowfullscreen`.
- `name` on `<a>` becomes `id`.

```diff
- <svg aria-hidden="true"><use xlink:href="#icon"></use></svg>
+ <svg aria-hidden="true"><use href="#icon"></use></svg>
```

If the element already has the replacement, the deprecated attribute is removed. This is **unsafe** if its value contains ERB, because the Ruby code in it no longer runs.

Replacing `name` is also **unsafe**, because CSS or JavaScript might select the link by its `name`, and the `id` might already be taken on the page. It's only applied with `--fix-unsafely`, and only if the value is static, has no whitespace and doesn't conflict with an existing `id`.

Options of Action View helpers are renamed too, for example `tag.use "xlink:href": "#icon"` becomes `tag.use href: "#icon"`. Options are never removed, so there is no fix if the helper call already sets the replacement. A prefixed fullscreen option is only renamed if its value is static and not `false`, because Action View treats `allowfullscreen` as a boolean attribute and leaves it out when the value is falsy.

There is also no fix if the element might get the replacement from somewhere else, such as `<%= attributes %>` in the tag, `**options` in a helper call or an attribute inside a condition. Attributes that are replaced with CSS have no fix either, because you decide where the styles go.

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
