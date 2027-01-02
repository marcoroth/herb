---
outline: deep
---

# Parser Options

Every Herb parse is driven by a set of parser options. They control how much work the parser does, which diagnostics it reports, and how much detail ends up in the resulting syntax tree.

The options are defined once in the C library (`parser_options_T`) and surfaced through every binding, so the same option names and defaults apply whether you are calling Herb from Ruby, JavaScript, or the CLI.

## Passing Options

Options are passed alongside the source when you parse:

:::code-group
```ruby [Ruby]
Herb.parse("<div>Hello</div>", strict: false, track_whitespace: true)
```

```js [JavaScript]
Herb.parse("<div>Hello</div>", { strict: false, track_whitespace: true })
```

```bash [CLI]
herb parse index.html.erb --no-strict --track-whitespace
```
:::

Any option you leave out falls back to its default. `Herb.parse_file`/`Herb.parseFile` accept the same options.

## Available Options

| Option                                        | Type      | Default                                   | Description                                                                                            |
|-----------------------------------------------|-----------|-------------------------------------------|--------------------------------------------------------------------------------------------------------|
| [`strict`](#strict)                           | `Boolean` | `true`                                    | Report diagnostics for patterns that are valid HTML+ERB but ambiguous for tooling                      |
| [`analyze`](#analyze)                         | `Boolean` | `true`                                    | Run the post-parse analysis passes (ERB control-flow structure, HTML tag matching, Ruby syntax errors) |
| [`track_whitespace`](#track-whitespace)       | `Boolean` | `false`                                   | Keep insignificant whitespace in the syntax tree as `WhitespaceNode`s                                  |
| [`track_locations`](#track-locations)         | `Boolean` | `true`                                    | Attach source locations and ranges to every node and token                                             |
| `html`                                        | `Boolean` | `true`                                    | Parse HTML tags. When `false`, HTML-like content is treated as literal text                            |
| `action_view_helpers`                         | `Boolean` | `false`                                   | Detect Action View tag helpers (`tag`, `content_tag`, `link_to`, …) and parse their block bodies       |
| `transform_conditionals`                      | `Boolean` | `false`                                   | Transform postfix conditionals and ternaries in ERB content                                            |
| `render_nodes`                                | `Boolean` | `false`                                   | Detect Action View `render` calls and represent them as dedicated nodes                                |
| `strict_locals`                               | `Boolean` | `false`                                   | Analyze `<%# locals: (…) %>` strict locals magic comments                                              |
| `iteration_nodes`                             | `Boolean` | `false`                                   | Represent iteration blocks (`each`, `map`, …) as dedicated nodes                                       |
| `dot_notation_tags`                           | `Boolean` | `false`                                   | Parse dot-notation component tags (like `<Dialog.Button>`) as HTML elements                            |
| [`erb_openers`](#erb-openers)                 | `Array`   | `[]`                                      | Extra ERB tag openers to recognize, written without the leading `<%`                                   |
| [`ruby_version`](#ruby-version)               | `String`  | `"4.0"`                                   | Ruby syntax to parse ERB content with. Defaults to the latest released Ruby                            |
| [`prism_nodes`](#prism-nodes)                 | `Boolean` | `false`                                   | Attach the Prism node for each ERB tag's Ruby code                                                     |
| [`prism_nodes_deep`](#prism-nodes)            | `Boolean` | `false`                                   | Attach Prism nodes including their full subtrees                                                       |
| [`prism_program`](#prism-nodes)               | `Boolean` | `false`                                   | Attach the full Prism `ProgramNode` to the `DocumentNode`                                              |
| [`validate_attributes`](#validate-attributes) | `Boolean` | `false`                                   | Check the names and values of HTML attributes and report problems as warnings                          |
| `timeout`                                     | `Number`  | `1` second (Ruby), `1000` ms (JavaScript) | Abort the parse after this duration. `0` disables the timeout                                          |
| `max_errors`                                  | `Integer` | `25`                                      | Stop collecting errors after this many. `nil`/`null` means unlimited                                   |


> [!NOTE]
> `timeout` is expressed in **seconds** in the Ruby bindings and in **milliseconds** in the JavaScript bindings. Both map onto the same underlying `timeout_ms` field.

The rest of this page covers `strict`, `analyze`, and `track_whitespace` in detail, since those three have the largest effect on what you get back from a parse.

## `strict` <Badge type="tip" text="^0.9.0" />

**Type:** `Boolean` **Default:** `true`

Strict mode is purely diagnostic. It never changes the shape of the syntax tree, it only decides whether Herb reports a handful of additional errors for constructs that are technically allowed but ambiguous for tooling.

With `strict: true`, the parser additionally reports:

- **`OmittedClosingTagError`** for elements whose closing tag was omitted (`<li>`, `<p>`, `<td>`, and friends). The element is still built with an `HTMLOmittedCloseTagNode` either way, strict mode just adds the diagnostic.
- **`MissingRequiredClosingTagError`** for elements that end without a closing tag where HTML requires one, such as a `<dt>` at the end of a `<dl>`. Without strict mode, this is reported as a [warning](#required-closing-tags) instead.
- **`StrayERBClosingTagError`** for a `%>` that is not part of an ERB tag and will therefore be rendered as plain text.
- **`ERBCaseWithConditionsError`** for a `case` statement that carries its first `when`/`in` condition inside a single ERB tag. The parser splits such a tag either way, so the template still compiles without strict mode. Strict mode adds the diagnostic because the first branch reads differently from every later one, and `herb format` rewrites the tag into two.

```erb
<ul>
  <li>Item 1
  <li>Item 2
</ul>
```

With the default `strict: true`, this reports two `OmittedClosingTagError`s:

```
Element `<li>` at (2:2) has its closing tag omitted. While valid HTML, consider
adding an explicit `</li>` closing tag at (3:2) for clarity, or set `strict: false`
to allow this.
```

With `strict: false` the same template parses to the exact same AST, without the errors.

:::code-group
```ruby [Ruby]
Herb.parse(source, strict: false).errors
# => []
```

```js [JavaScript]
Herb.parse(source, { strict: false }).errors
// => []
```

```bash [CLI]
herb parse index.html.erb --no-strict
```
:::

### Required closing tags

HTML only allows leaving out a closing tag in certain places. Browsers also end some elements where the closing tag is required:

```erb
<dl>
  <dt>Term
</dl>
```

With `strict: true`, this reports a `MissingRequiredClosingTagError`. With `strict: false`, the template parses without errors, and `warnings` on the parse result has a `MissingRequiredClosingTagWarning` with the same message:

:::code-group
```ruby [Ruby]
Herb.parse(source, strict: false).warnings.first.message
# => "Opening tag `<dt>` at (2:3) doesn't have a matching closing tag `</dt>`, which HTML requires here. Add it at (3:0)."
```

```js [JavaScript]
Herb.parse(source, { strict: false }).warnings[0].message
// => "Opening tag `<dt>` at (2:3) doesn't have a matching closing tag `</dt>`, which HTML requires here. Add it at (3:0)."
```
:::

> [!TIP]
> Keep `strict: true` for linting, formatting, and CI. Reach for `strict: false` when you are parsing templates you do not control and only care about the tree, not the diagnostics.

## `analyze`

**Type:** `Boolean` **Default:** `true`

Analysis is the post-parse pipeline that turns the parser's flat output into the structured tree most consumers expect. It is responsible for:

- Running Prism over each ERB tag's Ruby code, populating `parsed`, `valid`, and `analyzed_ruby`
- Transforming flat `ERBContentNode`s into structured control-flow nodes (`ERBIfNode`, `ERBBlockNode`, `ERBCaseNode`, `ERBEndNode`, …)
- Matching HTML open and close tags into `HTMLElementNode`s
- Reporting Ruby syntax errors found in ERB tags
- Running the optional transforms enabled by `render_nodes`, `iteration_nodes`, `strict_locals`, `action_view_helpers`, and `transform_conditionals`

With the default `analyze: true`, ERB control flow is structured:

```erb
<% if true %>
<% end %>
```

```
@ DocumentNode (location: (1:0)-(3:0))
└── children: (2 items)
    ├── @ ERBIfNode (location: (1:0)-(2:9))
    │   ├── tag_opening: "<%" (location: (1:0)-(1:2))
    │   ├── content: " if true " (location: (1:2)-(1:11))
    │   ├── tag_closing: "%>" (location: (1:11)-(1:13))
    │   ├── then_keyword: ∅
    │   ├── statements: (1 item)
    │   │   └── @ HTMLTextNode (location: (1:13)-(2:0))
    │   │       └── content: "\n"
    │   │
    │   ├── subsequent: ∅
    │   └── end_node:
    │       └── @ ERBEndNode (location: (2:0)-(2:9))
    │           ├── tag_opening: "<%" (location: (2:0)-(2:2))
    │           ├── content: " end " (location: (2:2)-(2:7))
    │           └── tag_closing: "%>" (location: (2:7)-(2:9))
    │
    │
    └── @ HTMLTextNode (location: (2:9)-(3:0))
        └── content: "\n"
```

With `analyze: false`, the same source yields a flat tree of `ERBContentNode`s with no relationship between the `if` and its `end`:

```
@ DocumentNode (location: (1:0)-(3:0))
└── children: (4 items)
    ├── @ ERBContentNode (location: (1:0)-(1:13))
    │   ├── tag_opening: "<%" (location: (1:0)-(1:2))
    │   ├── content: " if true " (location: (1:2)-(1:11))
    │   ├── tag_closing: "%>" (location: (1:11)-(1:13))
    │   ├── parsed: false
    │   └── valid: false
    │
    ├── @ HTMLTextNode (location: (1:13)-(2:0))
    │   └── content: "\n"
    │
    ├── @ ERBContentNode (location: (2:0)-(2:9))
    │   ├── tag_opening: "<%" (location: (2:0)-(2:2))
    │   ├── content: " end " (location: (2:2)-(2:7))
    │   ├── tag_closing: "%>" (location: (2:7)-(2:9))
    │   ├── parsed: false
    │   └── valid: false
    │
    └── @ HTMLTextNode (location: (2:9)-(3:0))
        └── content: "\n"
```

> [!WARNING]
> HTML open/close tag matching also happens during analysis. With `analyze: false` you get `HTMLOpenTagNode` and `HTMLCloseTagNode` as siblings instead of nested `HTMLElementNode`s, and no Ruby syntax errors are reported. Most tooling built on Herb (the linter, formatter, and language server) requires `analyze: true`.

:::code-group
```ruby [Ruby]
Herb.parse(source, analyze: false)
```

```js [JavaScript]
Herb.parse(source, { analyze: false })
```

```bash [CLI]
herb parse index.html.erb --no-analyze
```
:::

> [!TIP]
> Use `analyze: false` when you only need raw token-shaped structure and want to skip the cost of the analysis passes, for example when scanning a large number of files for something purely lexical.

## `track_whitespace`

**Type:** `Boolean` **Default:** `false`

By default the parser discards insignificant whitespace: the run of spaces between a tag name and its attributes, between two attributes, or around the `=` in an attribute. That whitespace does not affect rendering, so it is dropped to keep the tree small.

With `track_whitespace: true`, that whitespace is preserved instead:

- Each run of whitespace or newlines becomes a `WhitespaceNode` in the surrounding `children` collection
- Whitespace surrounding an attribute's `=` is folded into the `equals` token, so the token's value and location span the whitespace as well

This makes the tree **lossless**, which is what you need to reproduce the original source byte-for-byte.

Given this source:

```html
<div     class="hello">content</div>
```

The default parse collapses the run of spaces, and the open tag has a single child:

```
├── @ HTMLOpenTagNode (location: (1:0)-(1:23))
│   ├── tag_opening: "<" (location: (1:0)-(1:1))
│   ├── tag_name: "div" (location: (1:1)-(1:4))
│   ├── tag_closing: ">" (location: (1:22)-(1:23))
│   ├── children: (1 item)
│   │   └── @ HTMLAttributeNode (location: (1:9)-(1:22))
│   │       └── [...]
│   └── is_void: false
```

With `track_whitespace: true`, the whitespace shows up as its own node:

```
├── @ HTMLOpenTagNode (location: (1:0)-(1:23))
│   ├── tag_opening: "<" (location: (1:0)-(1:1))
│   ├── tag_name: "div" (location: (1:1)-(1:4))
│   ├── tag_closing: ">" (location: (1:22)-(1:23))
│   ├── children: (2 items)
│   │   ├── @ WhitespaceNode (location: (1:4)-(1:9))
│   │   │   └── value: "     " (location: (1:4)-(1:9))
│   │   │
│   │   └── @ HTMLAttributeNode (location: (1:9)-(1:22))
│   │       └── [...]
│   └── is_void: false
```

:::code-group
```ruby [Ruby]
Herb.parse(source, track_whitespace: true)
```

```js [JavaScript]
Herb.parse(source, { track_whitespace: true })
```

```bash [CLI]
herb parse index.html.erb --track-whitespace
```
:::

> [!TIP]
> Enable `track_whitespace` whenever you intend to print, rewrite, or format a template and need the output to match the input exactly. Herb's own printer, formatter, rewriter, and linter all opt into it. Leave it off when you are only inspecting or analyzing the tree, since the extra nodes are noise you would have to skip over.

## `track_locations` <Badge type="tip" text="^0.11.0" />

**Type:** `Boolean` **Default:** `true`

Every node and token normally carries a `location` (a start and end `Position`) and, for tokens, a `range` of byte offsets. Building those objects is a meaningful share of the work a parse does, and callers that never read them pay for objects they immediately discard.

With `track_locations: false`, the parser skips materializing them. `location` and `range` come back empty on every node and token:

:::code-group
```ruby [Ruby]
result = Herb.parse("<div>Hello</div>", track_locations: false)

result.value.location # => nil
```

```js [JavaScript]
const result = Herb.parse("<div>Hello</div>", { track_locations: false })

result.value.location // => null
```

```rust [Rust]
let options = ParserOptions { track_locations: false, ..ParserOptions::default() };
let result = herb::parse_with_options("<div>Hello</div>", &options)?;

result.value.location // => None
```
:::

Everything else about the tree is unchanged. The same nodes are built in the same order, and errors keep their locations so diagnostics stay usable.

> [!WARNING]
> Most tooling built on Herb reads locations, so disabling them is only safe for a pipeline you control end to end. The linter, formatter, printer, rewriter, and language server all require locations. Rust models them as `Option<Location>`, but the type definitions in the other bindings still declare `location` as present. Use this when you parse purely to compile or inspect content, such as rendering a template with validation disabled.

## `erb_openers` <Badge type="tip" text="^0.11.0" />

**Type:** `Array` **Default:** `[]`

Some ERB dialects carry tags whose body is not Ruby. The `graphql-client` gem writes queries as `<%graphql … %>`, for example. Herb has no such tag built in, so by default `<%graphql` lexes as a plain `<%` and the query body is treated as Ruby, which reports it as a pile of syntax errors.

`erb_openers` names the extra openers to recognize. Write each one without the leading `<%`:

:::code-group
```ruby [Ruby]
source = <<~ERB
  <%graphql
    query Products($first: Int!) {
      products(first: $first) { id }
    }
  %>
ERB

Herb.parse(source).errors.size
# => 7

Herb.parse(source, erb_openers: ["graphql"]).errors.size
# => 0
```

```js [JavaScript]
Herb.parse(source).errors.length
// => 7

Herb.parse(source, { erb_openers: ["graphql"] }).errors.length
// => 0
```

```java [Java]
String source = """
  <%graphql
    query Products($first: Int!) {
      products(first: $first) { id }
    }
  %>
  """;

Herb.parse(source).getErrorCount(); // => 7

Herb.parse(source, ParserOptions.create().erbOpeners("graphql")).getErrorCount(); // => 0
```
:::

A configured tag's body is never parsed as Ruby, so it is left out of the compiled template and is never reported as a Ruby error.

An opener that ends in a letter, digit, or underscore only matches on a word boundary. With `erb_openers: ["graphql"]`, the tag `<%graphql query %>` is a GraphQL tag, while `<%graphql_helper %>` and `<%graphqlish %>` stay ordinary Ruby. Openers that end in punctuation carry no such requirement, so `"?"` makes `<%?maybe %>` a tag.

Configured openers never shadow the openings Herb already knows. The longest match wins, and a built-in opening wins a tie, so `erb_openers: ["="]` leaves `<%==` alone. `Herb.default_erb_openings` returns the openings that are always recognized.

Every Herb tool reads this from the `parser` section of your [configuration file](/configuration#parser-configuration), so a project using such tags does not have to pass the option by hand.

## `ruby_version` <Badge type="tip" text="^0.11.2" />

**Type:** `String` **Default:** `"4.0"`

Herb parses the Ruby inside ERB tags with Prism, and by default it applies the syntax of the latest released Ruby. Newer Ruby versions accept code that older ones reject. Ruby 4.1 allows a trailing comma in a parameter list, for example, so a strict locals comment written as `<%# locals: (user:,) %>` is valid for Ruby 4.1 and a syntax error for every earlier version.

`ruby_version` names the version whose syntax applies. The accepted values are `"3.3"`, `"3.4"`, `"4.0"` and `"4.1"`, and a full version such as `"3.4.2"` selects the same syntax as its minor version:

:::code-group
```ruby [Ruby]
source = "<%# locals: (user:,) %>"

Herb.parse(source, strict_locals: true).errors.size
# => 1

Herb.parse(source, strict_locals: true, ruby_version: "4.1").errors.size
# => 0
```

```js [JavaScript]
Herb.parse(source, { strict_locals: true }).errors.length
// => 1

Herb.parse(source, { strict_locals: true, ruby_version: "4.1" }).errors.length
// => 0
```
:::

`ruby_version` only changes which parse errors Herb reports. The [`erb-strict-locals-comment-syntax`](/linter/rules/erb-strict-locals-comment-syntax) linter rule flags the trailing comma above for every Ruby version, so a partial keeps working on a Ruby older than the one the project is configured for.

A version Prism does not support raises an `ArgumentError` in Ruby and throws an `Error` in JavaScript, instead of falling back to the latest syntax.

Every Herb tool reads this from the `parser` section of your [configuration file](/configuration#ruby-version), so a project can match the Ruby version it runs on without passing the option by hand.

## `validate_attributes` <Badge type="tip" text="^0.12.1" />

**Type:** `Boolean` **Default:** `false`

With `validate_attributes: true`, Herb checks the attributes of every HTML element against the HTML standard. It reports names that do not exist, attributes that have no effect on their element, and values that are not allowed.

Problems are returned as `warnings` on the parse result. They are not part of `errors`, so a template with warnings still counts as parsed successfully:

:::code-group
```ruby [Ruby]
result = Herb.parse(%(<button type="sumbit">Save</button>), validate_attributes: true)
warning = result.warnings.first

warning.class      # => Herb::Warnings::InvalidAttributeValueWarning
warning.message    # => "`sumbit` isn't a valid value for `type` on `<button>`. Did you mean `submit`?"
warning.suggestion # => "submit"
```

```js [JavaScript]
const result = Herb.parse('<button type="sumbit">Save</button>', { validate_attributes: true })
const warning = result.warnings[0]

warning.type       // => "INVALID_ATTRIBUTE_VALUE_WARNING"
warning.message    // => "`sumbit` isn't a valid value for `type` on `<button>`. Did you mean `submit`?"
warning.suggestion // => "submit"
```

```java [Java]
ParseResult result = Herb.parse("<button type=\"sumbit\">Save</button>", ParserOptions.create().validateAttributes(true));
Warnings.Warning warning = result.warnings.get(0);

warning.type    // => "INVALID_ATTRIBUTE_VALUE_WARNING"
warning.message // => "`sumbit` isn't a valid value for `type` on `<button>`. Did you mean `submit`?"
```

```rust [Rust]
use herb::{parse_with_options, ParserOptions};

let options = ParserOptions { validate_attributes: true, ..Default::default() };
let result = parse_with_options(r#"<button type="sumbit">Save</button>"#, &options).unwrap();
let warning = &result.warnings()[0];

warning.warning_type() // => "INVALID_ATTRIBUTE_VALUE_WARNING"
warning.message()      // => "`sumbit` isn't a valid value for `type` on `<button>`. Did you mean `submit`?"
```
:::

| Warning                        | Example                     | Fields                                                        |
|--------------------------------|-----------------------------|---------------------------------------------------------------|
| `UnknownAttributeWarning`      | `<input plceholder="Name">` | `tag_name`, `attribute_name`, `suggestion`                    |
| `MisplacedAttributeWarning`    | `<button href="/users">`    | `tag_name`, `attribute_name`                                  |
| `InvalidAttributeValueWarning` | `<button type="sumbit">`    | `tag_name`, `attribute_name`, `attribute_value`, `suggestion` |

In Ruby, `Herb::Diagnostic.from_warnings(result.warnings, template: "index.html.erb")` turns the warnings into diagnostics, the same way `from_errors` does for errors.

Herb only reports what it can tell from the template. It skips names and values with ERB in them, `data-*` attributes, event handlers, custom elements, and everything inside of `<svg>` and `<math>`. Templates with parse errors are not checked at all.

Set `action_view_helpers: true` as well to check the attributes of the `tag` and `content_tag` helpers.

### Checking a single attribute

In Ruby, `check_attribute` checks one attribute without parsing a template. Pass the element name, the attribute name, and the value:

```ruby
require "herb/html/attributes"

warning = Herb::HTML::Attributes.check_attribute("button", "type", "sumbit")

warning.message # => "`sumbit` isn't a valid value for `type` on `<button>`. Did you mean `submit`?"
```

The result is `nil` when there is nothing to report. The warning has no location, since there is no template. Without a value, only the name is checked. An attribute written without a value, like `<button type>`, has an empty string as its value.

## Prism Nodes <Badge type="tip" text="^0.9.0" />

**Type:** `Boolean` **Default:** `false`

Herb parses the Ruby inside ERB tags with [Prism](https://github.com/ruby/prism). Three options attach that Ruby syntax tree to the Herb tree. `prism_nodes` puts the Prism node for each ERB tag on the tag's node, and `prism_program` puts the `ProgramNode` for all the Ruby in the template on the `DocumentNode`. A block tag like `<% @posts.each do |post| %>` only carries the call and an empty block by default, and `prism_nodes_deep` adds the code from the tags inside the block.

The node stores the Prism node in its serialized form. `deserialized_prism_node` in Ruby and `prismNode` in JavaScript turn it into a Prism node:

:::code-group
```ruby [Ruby]
require "prism"

result = Herb.parse("<h1><%= @post.title %></h1>", prism_nodes: true)
erb = result.value.children.first.body.first

erb.deserialized_prism_node.class
# => Prism::CallNode

erb.deserialized_prism_node.slice
# => "@post.title"
```

```js [JavaScript]
const result = Herb.parse("<h1><%= @post.title %></h1>", { prism_nodes: true })
const erb = result.value.children[0].body[0]

erb.prismNode.constructor.name
// => "CallNode"
```
:::

The JavaScript packages bundle their own Prism deserializer. In Ruby, reading the nodes needs the `prism` gem, which ships with Ruby 3.3 and later. Without it, `deserialized_prism_node` prints a warning and returns `nil`.

### Using a different `prism` gem <Badge type="tip" text="^0.12.0" />

Herb serializes Prism nodes with the Prism it was built with, which `Herb.prism_version` reports. `Prism.load` only reads a serialization written by that exact release, so a bundle with another `prism` version cannot load the nodes directly. In that case `deserialized_prism_node` parses the same Ruby again with the loaded gem and returns the matching node from that parse. The result is the same node, with locations and slices in the template, at the cost of one extra parse per template.

The `prism` gem that ships with Ruby 3.4 and later works this way. Ruby 3.3 ships `prism` 0.19.0, which is too old to repeat the parse, so loading a node raises `Herb::PrismNodes::VersionMismatchError` with both versions in its message. Adding a newer `prism` to the bundle fixes it.

The program on the `DocumentNode` has a second use. Ruby comments in ERB tags are not part of the program node. Prism keeps them on the `ParseResult`, together with the Ruby syntax errors, and `deserialized_prism_result` returns that result for any `prism` version:

```ruby
document = Herb.parse("<% total = 0 # running sum %><%= total %>", prism_program: true).value

result = document.deserialized_prism_result

result.comments.map(&:slice)
# => ["# running sum "]

result.value.statements.body.map(&:slice)
# => ["total = 0", "total"]
```

Only the `DocumentNode` has `deserialized_prism_result`, because a `ParseResult` describes all the Ruby in the template. It returns `nil` when the template was parsed without `prism_program`. The ERB nodes only have `deserialized_prism_node`. Herb 0.12.0 does not have this method yet, and `Herb::PrismNodes.load_result(document.source, document.prism_node)` returns the same result there for templates that are not empty.

## Inspecting the Options Used for a Parse

Every parse result carries back the options that produced it, which is useful when the options came from a config file or a tool you do not control:

:::code-group
```ruby [Ruby]
result = Herb.parse("<div>Hello</div>")

result.options.strict            # => true
result.options.track_whitespace  # => false
result.options.analyze           # => true

result.options.to_h
# => { strict: true, track_whitespace: false, analyze: true, ... }
```

```js [JavaScript]
const result = Herb.parse("<div>Hello</div>")

result.options.strict            // => true
result.options.track_whitespace  // => false
result.options.analyze           // => true
```
:::

## Trying Options Out

The [Herb Playground](/playground/) exposes `strict`, `analyze`, and `track_whitespace` as checkboxes and `erb_openers` as a text field, so you can see how each one changes the syntax tree for a given template without writing any code.
