# Linter Rule: Validate rule names in `herb:disable` comments

**Rule:** `herb-disable-comment-valid-rule-name`

## Description

Ensures that all rule names specified in `<%# herb:disable ... %>` comments are valid and exist in the linter. This catches typos, references to non-existent rules and missing comma between rule names.

## Rationale

Using invalid or misspelled rule names in `<%# herb:disable ... %>` comments can lead to confusion and unexpected behavior. The comment won't disable anything if the rule name doesn't exist, leaving developers wondering why linter warnings persist.

By validating rule names, this rule helps catch typos early, identify removed or renamed rules and provide helpful suggestions for similar rule names using fuzzy matching. A former name of a renamed rule still disables the rule, and the autofix replaces it with the current name. When a file has more than one count for the same rule, the autofix is unsafe if the new name would change which count is used. When a rule was retired in favor of another one, the offense names the rule that replaces it.

## Examples

### ✅ Good

```erb
<DIV>test</DIV> <%# herb:disable html-tag-name-lowercase %>

<DIV class='value'>test</DIV> <%# herb:disable html-tag-name-lowercase, html-attribute-double-quotes %>

<DIV>test</DIV> <%# herb:disable all %>
```

### 🚫 Bad

```erb
<div>test</div> <%# herb:disable this-rule-doesnt-exist %>

<div>test</div> <%# herb:disable html-tag-lowercase %>

<DIV>test</DIV> <%# herb:disable html-tag-name-lowercase, invalid-rule-name %>

<div>test</div> <%# herb:disable html-tag-name-lowercase html-attribute-double-quotes %>
```

## References

\-
