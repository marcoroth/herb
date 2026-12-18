# Linter Rule: Show which branches `herb:slots client` sends to every visitor

**Rule:** `herb-slots-client-exposed-branches`

## Description

Reports each conditional in a `<%# herb:slots client %>` template whose condition reads no `herb:state` and whose branches hold static markup. That markup reaches every visitor, whatever the condition decides on the server.

## Rationale

A `client` mode template parks the static markup of every branch of every conditional in a `<template data-herb-region>` element, so the client can switch branches without a request. A branch that reads a state needs this. A branch that depends on who is signed in does not, and its markup is still part of the page. An owner-only edit link written into `<% if current_user.owner?(@post) %>` can be read in the page source by every visitor.

The server never runs the Ruby in a branch it did not render, so `<%= ... %>` output and rendered partials stay empty slots. Only the markup written into the branch itself is exposed, which is what this rule reports. Each nested conditional parks its own branches, so the rule reports it on its own.

Read the offenses as a list of what the template exposes. When a branch is safe for everyone, such as an empty state message, leave it and silence the offense with `<%# herb:disable herb-slots-client-exposed-branches %>`. When it is not, render the markup from a partial in the branch, or declare the template `<%# herb:slots server %>`, which parks no branch.

## Examples

### ✅ Good

```erb
<%# herb:slots client %>
<%# herb:state (open: false) %>

<% if open %>
  <p>Details</p>
<% end %>
```

```erb
<%# herb:slots client %>

<% if current_user.owner?(@post) %>
  <%= render "posts/owner_tools", post: @post %>
<% end %>
```

```erb
<%# herb:slots server %>

<% if current_user.owner?(@post) %>
  <a href="/posts/1/edit">Edit</a>
<% end %>
```

### 🚫 Bad

```erb
<%# herb:slots client %>

<% if current_user.owner?(@post) %>
  <a href="/posts/1/edit">Edit</a>
<% end %>
```

```erb
<%# herb:slots client %>

<% case @role %>
<% when :admin %>
  <a href="/admin">Admin</a>
<% else %>
  <p>Welcome</p>
<% end %>
```

## References

- [Language reference: Slots, What `client` mode sends](https://herb-tools.dev/language/slots#what-client-mode-sends)
