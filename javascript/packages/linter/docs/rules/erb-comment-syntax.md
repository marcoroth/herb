# Linter Rule: Disallow Ruby comments immediately after ERB tags

**Rule:** `erb-comment-syntax`

## Description

Disallow ERB tags that start with `<% #` (with a space before the `#`). Use the ERB comment syntax `<%#` instead.

## Rationale

Ruby comments starting immediately after an ERB tag opening (e.g., `<% # comment %>`) can cause parsing issues in some contexts. The proper ERB comment syntax `<%# comment %>` is more reliable and explicitly designed for comments in templates.

For multi-line comments or actual Ruby code with comments, ensure the content starts on a new line after the opening tag.

## Autofix

When the tag only contains comments, the autofix rewrites it to `<%#`. When Ruby code follows the comment on later lines, turning the whole tag into an ERB comment would also comment out that code. In that case the autofix splits the tag in two, keeping the comment in a `<%#` tag and moving the code into a tag of the original kind on the next line, indented to the same column:

```erb
<% # Set up the name
  name = user.name %>
```

becomes

```erb
<%# Set up the name %>
<% name = user.name %>
```

Plain `--fix` keeps the rendered output of a working template the same. Rewriting a comment-only tag to `<%#` is **unsafe** when it can change that output, so those tags are only fixed with `--fix-unsafely`. This is the case when the comment runs up to the closing tag and other content follows on the same line, as in `<% # comment %><%= name %>`. The Ruby comment also comments out the compiled code for that content, so the fix can make hidden text show up or start running code that was skipped before. It can also change whitespace, when only trailing spaces follow the comment at the end of the file, or when a `<%=` or `<%==` tag has its closing tag on a separate line and a newline after it.

The split only happens when the tag is alone on its line and has no trim markers (`<%-`, `-%>` or `=%>`), since splitting a tag that shares its line with other content would add a newline to the rendered output. Those tags, tags that mix further comment lines into the code, tags where the code starts with a `=begin` block comment or `__END__`, and `herb:disable` directives followed by code are still reported but have to be fixed by hand. Moving a `herb:disable` directive onto its own line would stop it from covering the code that follows it.

The split assumes the template is compiled with trimming turned on, which is the default in Rails, Erubi and `Herb::Engine`. With trimming turned off, the newline between the two tags is rendered as part of the output.

Ruby's standard ERB doesn't trim these lines by default, and it puts the code for the next line of the template on the same line of the generated Ruby, so a comment can hide that line too. When `template_engine` is set to `erb` in `.herb.yml`, the split and the rewrite of `<% %>` and `<%- %>` tags are therefore always **unsafe**.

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
