# Keys and collections <Badge type="tip" text="^0.11.0" /> <Badge type="warning" text="experimental" />

A collection is a loop in a template that compiles with [slots](/language/slots). A key tells the client which row is which, so it can add, remove and reorder rows without touching the others.

::: code-group
```erb [app/views/messages/index.html.erb]
<%# herb:slots client %>
<ul>
  <% @messages.each do |message| %>
    <%# herb:key message.id %>
    <li><%= message.body %></li>
  <% end %>
</ul>
```
:::

A row without a key still renders and still follows the server, matched by its position in the loop. The engine warns, and inserting or reordering a row re-renders every row after it, which loses focus, scroll position and anything typed into those rows.

## `herb:key`

Names the key for the rows of the loop it sits in.

```erb notwoslash
<%# herb:key expression %>
```

Place it inside the loop body. The expression is Ruby, evaluated once per row, and it should be unique and stable across renders, such as a record id. A keyed row may declare its own [state](/language/state#scope).

## Other ways to key a row

A dynamic `herb-key` or `id` attribute on the row's element keys it too.

::: code-group
```erb [app/views/messages/index.html.erb]
<%# herb:slots client %>
<ul>
  <% @messages.each do |message| %>
    <li herb-key="<%= message.id %>"><%= message.body %></li>
  <% end %>
</ul>
```
:::

::: code-group
```erb [app/views/messages/index.html.erb]
<%# herb:slots client %>
<ul>
  <% @messages.each do |message| %>
    <li id="<%= dom_id(message) %>"><%= message.body %></li>
  <% end %>
</ul>
```
:::

`herb-key` stays in the rendered HTML.

## `herb:region`

Names the regions of a partial after a key, so the partial keeps the same regions wherever it renders.

```erb notwoslash
<%# herb:region expression %>
```

Herb numbers the regions of a template in the order the page renders them. A Turbo Stream or a Turbo Frame renders a partial on its own, so the partial starts counting from the beginning and takes the numbers of regions already on the page. The client then treats the new markup as one of those regions, and a state change or a server refresh reaches the wrong copy.

With `herb:region`, the partial and every partial it renders number their regions under the key. The partial gets the same regions on the page, in a stream, in a frame, and in a values response.

::: code-group
```erb [app/views/posts/_post.html.erb]
<%# herb:slots client %>
<%# herb:region post %>
<%# herb:state (open: false) %>
<article id="<%= dom_id(post) %>">
  <h2><%= post.title %></h2>
  <%= render "posts/reactions", post: post %>
</article>
```
:::

```ruby
turbo_stream.append "posts", partial: "posts/post", locals: { post: @post }
```

Place it at the top level of the template, next to `herb:slots`. The expression is Ruby, evaluated once per render. A record gives its `dom_id`, an array joins the keys of its parts, and anything else is converted with `to_s`. The key should be unique for the partial on the page. Two renders of the same partial with the same key share their regions, and so their state. Two different partials can use the same key, for example a card and a sidebar that both use `post`, and they keep separate regions, including for a partial they both render.

A partial without its own `herb:region` takes its place from the partial that renders it. When a stream or an action response also renders that inner partial on its own, give it its own `herb:region`, so both renders produce the same region.

A template that renders its regions only once per page, such as a page template or a layout, does not need the directive.

## `data-herb-name`

Names a slot so client code and forms can address it. On the element around a loop, it names the collection.

```html notwoslash
<ul data-herb-name="messages">
```

The name is static text, so `data-herb-name="<%= field %>"` is a compile error. It is unique among the named slots in its scope, though the same name may repeat at a different level, such as a `body` inside each row and a `body` outside the loop. The element has to hold something dynamic, and a name on static markup is a compile error as well.

## `data-herb-into`

Adds a row to a named collection the moment a form is submitted, before the server answers.

::: code-group
```erb [app/views/messages/index.html.erb]
<%# herb:slots client %>
<ul data-herb-name="messages">
  <% @messages.each do |message| %>
    <%# herb:key message.id %>
    <li><p data-herb-name="body"><%= message.body %></p></li>
  <% end %>
</ul>

<form action="/messages" method="post" data-herb-into="messages">
  <input name="message[body]" autocomplete="off">
  <button>Send</button>
</form>
```
:::

The value names a keyed collection in the same template. The new row is built from the row markup the template already rendered, and each form field fills the row slot with the same name. A Rails field name is read by its last bracketed part, so `message[body]` fills `body`.

The row carries a temporary key until the server answers, and the answer gives it its real key in place, so the element on screen stays the same. A failed request marks the row as failed and keeps it on the page.

## Rules

A deferred component, `<Async>` or `<Lazy>`, cannot sit inside a collection. A `data-herb-into` that names something other than a keyed collection sends nothing, and both the linter and the client in debug mode report it.

## Related rules

- [`herb-into-requires-collection`](/linter/rules/herb-into-requires-collection)
- [`herb-region-valid-directive`](/linter/rules/herb-region-valid-directive)
- [`herb-valid-slot-names`](/linter/rules/herb-valid-slot-names)
