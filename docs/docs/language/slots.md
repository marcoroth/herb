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

| Mode            | A branch that did not render                                                                          |
|-----------------|-------------------------------------------------------------------------------------------------------|
| `server`        | The client asks the server for its markup when it is needed                                           |
| `client`        | Is sent with the page and built by the client, with no request, when its condition reads a state     |

In `client` mode, a branch behaves as in `server` mode when its condition reads no [state](/language/state). See [What `client` mode sends](#what-client-mode-sends).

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

In `client` mode, the branch that did not render is parked in a `<template>`, since its condition reads the state `open` and the client can show it on its own. The client removes the `<template>` from the document once it has read it.

In `server` mode the output is the same without the `<template>`.

The markers are comments and `data-` attributes, so the page renders the same with or without the [client runtime](/projects/client). The marker format may change between releases.

## What `client` mode sends

A parked branch is part of the page, so anyone who loads the page can read its markup, whatever the state says. Only a branch with a condition that reads a [state](/language/state) is parked, since the client needs the server to choose any other branch.

A branch with a condition that reads no state stays with the server. With `admin` false, this sends no trace of the link:

```erb
<%# herb:slots client %>
<% if admin %>
  <a href="/admin">Admin</a>
<% end %>
```

The same holds for everything inside such a branch. A state's branch nested in it is parked only on a page where the server rendered the outer branch, so in the example below only the comment's author receives the edit form.

```erb
<%# herb:slots client %>
<%# herb:state (editing: false) %>
<% if comment.user == current_user %>
  <% if editing %>
    <form action="/comments/1" method="post"><textarea name="body"></textarea></form>
  <% else %>
    <button>Edit</button>
  <% end %>
<% end %>
```

To let the client show a branch the server would otherwise decide, seed a state from the server's value. The state starts out as `unread`, the client can change it later, and its branch is parked like the branch of any other state, so every page that renders this template carries the list.

```erb
<%# herb:slots client %>
<%# locals: (unread:) %>
<%# herb:state (expanded: unread) %>
<% if expanded %>
  <ul class="notifications">...</ul>
<% end %>
```

With `unread` false, the list still reaches the page in the `<template>`:

```html
<!--herb-region:app/views/users/_notifications.html.erb:810f6d2d:0-->
<!--herb-seeds:{"expanded":false}--><!--herb-slot:0:conditional--><!--/herb-slot:0-->
<!--/herb-region:app/views/users/_notifications.html.erb--><template data-herb-region="app/views/users/_notifications.html.erb:810f6d2d"><!--herb-branch:0:0-->
  <ul class="notifications">...</ul>
</template>
```

::: warning
A state is a value the client can change, so never use one to decide who may see markup. Keep that check in a condition the server decides, like `comment.user == current_user`, and use a state only for what a user may toggle once they can see it.
:::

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
