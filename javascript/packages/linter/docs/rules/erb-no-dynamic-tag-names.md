# Linter Rule: Disallow dynamic tag names

**Rule:** `erb-no-dynamic-tag-names`

## Description

Disallow constructing HTML tag names with ERB. Tag names should be static and fully known at parse time.

## Rationale

A tag name built with ERB (`<<%= tag_name %>>`, `<h<%= level %>>`) can't be resolved when the template is parsed. The parser can't match the open tag with its close tag, so linters, formatters, and other static analysis tools can't understand the structure of the document. This easily leads to broken nesting, unbalanced tags, and invalid HTML output.

When the tag name has to be dynamic, use the `content_tag` or `tag` helpers, or branch between static elements.

## Examples

### ✅ Good

```erb
<%= content_tag dynamic_tag_name do %>
  Content here
<% end %>
```

```erb
<%= content_tag(admin? ? :section : :div, class: "wrapper") do %>
  Content here
<% end %>
```

```erb
<% if admin? %>
  <section class="wrapper">Content here</section>
<% else %>
  <div class="wrapper">Content here</div>
<% end %>
```

### 🚫 Bad

```erb
<<%= dynamic_tag_name %> class="wrapper">
  Content
</<%= dynamic_tag_name %>>
```

```erb
<h<%= level %> class="title">Title</h<%= level %>>
```

```erb
<<% if admin? %>section<% else %>div<% end %> class="wrapper">
  Content
</<% if admin? %>section<% else %>div<% end %>>
```

## References

- [Action View `content_tag`](https://api.rubyonrails.org/classes/ActionView/Helpers/TagHelper.html#method-i-content_tag)
- [Inspiration: Issue #155](https://github.com/marcoroth/herb/issues/155)
