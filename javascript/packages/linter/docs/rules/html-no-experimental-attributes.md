# Linter Rule: Disallow experimental attributes

**Rule:** `html-no-experimental-attributes`

**Default:** Disabled (opt-in)

Enable this rule in your [`.herb.yml`](https://herb-tools.dev/configuration) by running:

::: code-group
```shell [npx]
npx @herb-tools/linter --enable html-no-experimental-attributes
```

```shell [herb]
bundle exec herb lint --enable html-no-experimental-attributes
```
:::

## Description

Disallow attributes that MDN marks as experimental, like `interestfor` on `<button>` and `credentialless` on `<iframe>`.

An attribute can be experimental on one element and not on another. For example, `loading` is experimental on `<video>`, but not on `<img>`. The rule also checks the attributes of SVG and MathML elements. It doesn't check custom elements, because they can define attributes of their own with the same names.

## Rationale

Experimental attributes often work in only one browser engine, and can still change or be removed. Browsers ignore attributes they don't support, so a feature can be missing for some visitors without any error.

Some of these attributes are fine as progressive enhancement, like `loading` on `<video>`, where a browser without support loads the video right away. This is why the rule is disabled by default. To keep a single use of an attribute, add a `<%# herb:disable html-no-experimental-attributes %>` comment to its line.

::: tip The list changes over time
The list of experimental attributes is based on MDN's browser compatibility data. Updating Herb can add or remove offenses when an attribute changes its status.
:::

## Examples

### ✅ Good

```erb
<button popovertarget="menu">Menu</button>
<div id="menu" popover>Content</div>
```

```erb
<img src="/photo.jpg" alt="Photo" loading="lazy">
```

### 🚫 Bad

```erb
<button interestfor="hint">Save</button>
```

```erb
<video src="/video.mp4" loading="lazy"></video>
```

```erb
<iframe src="/embed" title="Embed" credentialless></iframe>
```

```erb
<%= tag.button "Save", interestfor: "hint" %>
```

```erb
<svg>
  <a href="/" ping="/ping"><text>Home</text></a>
</svg>
```

## References

- [MDN: Experimental, deprecated, and obsolete](https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Experimental_deprecated_obsolete)
- [MDN: `browser-compat-data`](https://github.com/mdn/browser-compat-data)
