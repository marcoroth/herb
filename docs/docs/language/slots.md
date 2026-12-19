# Slots <Badge type="tip" text="^0.11.0" /> <Badge type="warning" text="experimental" />

A slot is a place in the rendered page that holds something dynamic, such as an expression, a conditional, a collection or an attribute. A template compiled with slots marks each one in its output, so the browser can find it again and update only that part.

[State](/language/state), [actions](/language/actions), [keyed collections](/language/keys) and [components](/language/components) all need slots.

## `herb:slots`

Compiles the template with slots, and says who renders a branch that did not render on the first request.

```erb notwoslash
<%# herb:slots %>
<%# herb:slots server %>
<%# herb:slots client %>
```

| Mode            | A branch that did not render                                   |
|-----------------|----------------------------------------------------------------|
| `server`        | The client asks the server for its markup when it is needed    |
| `client`        | Is sent with the page and built by the client, with no request |

`<%# herb:slots %>` with no mode is `server`.

Write one directive per template, since the engine reads only the first one. The mode is spelled `server` or `client`, and a misspelled mode compiles as `server`, which the linter reports. The directive applies to the template it is in, and a partial rendered from it declares its own.

In a Rails app, ReActionView's `config.slots` sets the mode for templates without a directive. A directive always wins over the setting.

## Output

::: code-group
```erb [app/views/users/_greeting.html.erb]
<%# herb:slots client %>
<%# herb:state (open: false) %>
<p>Hello <%= name %></p>
<% if open %>
  <p>Welcome back!</p>
<% end %>
```
:::

With `name` set to `"Marco"`, this renders:

```html
<!--herb-region:app/views/users/_greeting.html.erb:8065b81f:0-->
<p>Hello <!--herb-slot:0-->Marco<!--/herb-slot:0--></p>
<!--herb-slot:1:conditional--><!--/herb-slot:1-->
<!--/herb-region:app/views/users/_greeting.html.erb--><template data-herb-region="app/views/users/_greeting.html.erb:8065b81f"><!--herb-branch:1:0-->
  <p>Welcome back!</p>
</template>
```

The region comments mark where one rendering of the template starts and ends. Each slot is a pair of comments, or a `data-herb-slot` attribute when the slot is the whole content of an element or an attribute value. The conditional that did not render leaves an empty pair, so its place stays addressable.

In `client` mode, the branch that did not render is parked in a `<template>`, and the client removes it from the document once it has read it.

In `server` mode the output is the same without the `<template>`.

The markers are comments and `data-` attributes, so the page renders the same with or without the [client runtime](/projects/client). The marker format may change between releases.

## What `client` mode sends

A `client` mode template sends every branch of every conditional with the page, to every visitor, whatever the server rendered. The rule holds for any condition, whether it reads a [state](/language/state), a local or the current user, so the directive alone says what a page carries.

A parked branch is part of the page, so anyone who loads it can read the branch's markup. With `admin` false, the link below still reaches the page in the `<template>`:

```erb
<%# herb:slots client %>
<% if admin %>
  <a href="/admin">Admin</a>
  <%= render "admin/tools" %>
<% end %>
```

```html
<!--herb-region:app/views/users/_greeting.html.erb:61da871b:0-->
<!--herb-slot:0:conditional--><!--/herb-slot:0-->
<!--/herb-region:app/views/users/_greeting.html.erb--><template data-herb-region="app/views/users/_greeting.html.erb:61da871b"><!--herb-branch:0:0-->
  <a href="/admin">Admin</a>
  <!--herb-slot:1--><!--/herb-slot:1-->
</template>
```

Only the static markup of a branch is parked. The server does not run the Ruby in a branch that did not render, so the output of `<%= render "admin/tools" %>` stays an empty slot until the server renders that branch.

::: warning
Never write markup that only some users may see into a `client` mode template. Put it in a partial and render the partial from the branch, or declare the template `<%# herb:slots server %>`, which parks no branch.
:::

### Listing what a template sends

`herb slots` compiles a template the way the engine does and prints the markup it parks. Pass it a file or a directory. A directory is scanned with the include and exclude patterns from `.herb.yml`, and every template it finds that declares `client` mode is listed.

Take the greeting from above with a state added:

```erb
<%# herb:slots client %>
<%# herb:state (expanded: false) %>
<% if admin %>
  <a href="/admin">Admin</a>
  <%= render "admin/tools" %>
<% end %>
<% if expanded %>
  <p><%= user.bio %></p>
<% else %>
  <button>Show bio</button>
<% end %>
```

```bash
bundle exec herb slots app/views/users/_greeting.html.erb
```

```
app/views/users/_greeting.html.erb

  Line 3  picked on the server, every visitor receives every branch

    <% if admin %>
      <a href="/admin">Admin</a>
      …

  Line 7  picked by `herb:state` on the client

    <% if expanded %>
      <p></p>
    <% else %>
      <button>Show bio</button>

  1 conditional picked on the server, 1 picked by `herb:state`.
```

Every branch listed here reaches every visitor, so review all of them. A conditional picked on the server is the easiest one to miss, because the server renders only one branch and the template reads as if the others stay behind. A conditional that reads a state is switched in the browser, so its branches are parked on purpose, but a state seeded from a server value such as `current_user.admin?` sends the admin branch to everyone just the same. Each branch shows only its static markup, and `…` marks a place where the server renders something dynamic. The item markup of a collection is listed too, because it is sent even when the collection renders no items. So are the content and `<Fallback>` of a `<Fragment>` and the `<Fallback>` of an `<Async>` or `<Lazy>` block. They are sent even when the conditional around them does not render, so a fallback inside an admin-only branch reaches every visitor.

`--slots client` previews a template that has no directive or declares `server`. With a directory, it lists every template the scan finds. `--json` prints the parked markup of each branch with the empty slots and slot attributes left in, before the engine adds the branch marker and the `<svg>` or `<math>` wrapper for foreign content.

## Compile errors

| Cause                                                         | Message begins                                        |
|---------------------------------------------------------------|-------------------------------------------------------|
| A computed or empty `data-herb-name`                          | ``` `data-herb-name` on `<p>` is computed or empty.``` |
| Two slots in the same scope with one name                     | ``Two slots in the same scope are both named `body`.`` |
| A `data-herb-name` on an element with nothing dynamic         | ``` `data-herb-name="body"` on `<p>` names no slot``` |

## Related rules

- [`herb-slots-single-directive`](/linter/rules/herb-slots-single-directive)
- [`herb-slots-valid-mode`](/linter/rules/herb-slots-valid-mode)
- [`herb-valid-slot-names`](/linter/rules/herb-valid-slot-names)
- [`herb-state-requires-slots`](/linter/rules/herb-state-requires-slots)
- [`herb-component-requires-slots`](/linter/rules/herb-component-requires-slots)
