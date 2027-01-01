# Linter Rule: Disallow deprecated MathML tags

**Rule:** `mathml-no-deprecated-tags`

## Description

Disallows deprecated elements inside `<math>`, and names the replacement for each one.

The rule covers `maction`, `malignmark`, `mfenced`, `mglyph`, `mlabeledtr`, and `none`.

## Rationale

Except for `<maction>`, these elements aren't part of MathML Core, the subset of MathML meant for browsers. A browser that doesn't support an element still renders its content, but without what the element adds. For `<mfenced>` that means the parentheses and separators are missing, which can change the meaning of a formula.

`<maction>` is still part of MathML Core, but the specification doesn't define any behavior for its actions, and only the first child is rendered by default. Interactive formulas should use JavaScript instead.

## Examples

### ✅ Good

```erb
<math>
  <mrow>
    <mo>(</mo>
    <mi>x</mi>
    <mo>,</mo>
    <mi>y</mi>
    <mo>)</mo>
  </mrow>
</math>
```

```erb
<math>
  <mmultiscripts>
    <mi>X</mi>
    <mi>a</mi>
    <mrow></mrow>
  </mmultiscripts>
</math>
```

### 🚫 Bad

```erb
<math>
  <mfenced>
    <mi>x</mi>
    <mi>y</mi>
  </mfenced>
</math>
```

```erb
<math>
  <mmultiscripts>
    <mi>X</mi>
    <mi>a</mi>
    <none></none>
  </mmultiscripts>
</math>
```

```erb
<math>
  <maction actiontype="toggle">
    <mi>x</mi>
    <mi>y</mi>
  </maction>
</math>
```

## References

* [MathML Core](https://w3c.github.io/mathml-core/)
* [MDN: MathML element reference](https://developer.mozilla.org/en-US/docs/Web/MathML/Reference/Element)
* [MDN: `<mfenced>`](https://developer.mozilla.org/en-US/docs/Web/MathML/Reference/Element/mfenced)
* [MDN: `<maction>`](https://developer.mozilla.org/en-US/docs/Web/MathML/Reference/Element/maction)
