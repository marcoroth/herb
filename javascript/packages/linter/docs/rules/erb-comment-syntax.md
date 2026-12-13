# Linter Rule: Disallow Ruby comments immediately after ERB tags

**Rule:** `erb-comment-syntax`

## Description

Disallow ERB tags that start with `<% #` (with a space before the `#`). Use the ERB comment syntax `<%#` instead.

## Rationale

Ruby comments starting immediately after an ERB tag opening (e.g., `<% # comment %>`) can cause parsing issues in some contexts. The proper ERB comment syntax `<%# comment %>` is more reliable and explicitly designed for comments in templates.

For multi-line comments or actual Ruby code with comments, ensure the content starts on a new line after the opening tag.

The autofix only rewrites tags where nothing but whitespace follows the comment. When code follows the comment on later lines, rewriting the tag to `<%#` would turn that code into a comment, so the offense is reported without a fix and the comment has to be moved onto its own line by hand.

## Examples

### ✅ Good

```erb
<%# This is a proper ERB comment %>

<%
  # This is a proper ERB comment
%>

<%
  # Multi-line Ruby comment
  # spanning multiple lines
%>

<%
  # Set up the name
  name = user.name
%>
```

### 🚫 Bad

```erb
<% # This should be an ERB comment %>

<%= # This should also be an ERB comment %>

<%== # This should also be an ERB comment %>

<% # Set up the name
  name = user.name %>
```

## References

- [Inspiration: ERB Lint `CommentSyntax` rule](https://github.com/shopify/erb_lint?tab=readme-ov-file#commentsyntax)
