---
outline: deep
---

# How the Parser Works

This page describes how `libherb` turns an HTML+ERB template into a syntax tree, and how that design compares to [Prism](https://github.com/ruby/prism), the Ruby parser Herb uses for the Ruby code inside ERB tags. It is written for contributors to the parser and for anyone building tooling on top of the tree who wants to know why the tree looks the way it does.

## At a Glance

The Herb parser is a hand-written recursive descent parser. There is no grammar file, parser generator, or parse table. Each construct in the template has its own C function in `src/parser.c`, such as `parser_parse_html_open_tag`, `parser_parse_html_attribute`, `parser_parse_erb_tag`, and `parser_parse_html_comment`, and parsing starts at `parser_parse_document`.

The parser never stops at the first error. Every template produces a complete tree, and problems such as a missing closing tag or an unclosed attribute quote are attached to the nodes where they happen. Nodes keep their tokens and source locations, and with `track_whitespace` enabled they keep insignificant whitespace too, which lets formatters and editors reproduce the original source.

The most distinctive part of the design is that the nesting of HTML elements is not decided while parsing. The first pass produces open and close tags as siblings, a second pass groups ERB control flow, and a third pass matches HTML tags into elements. The rest of this page explains each of these choices.

## The Lexer

The lexer in `src/lexer.c` is also written by hand. It does not produce a token stream up front. The parser asks for the next token with `lexer_next_token` whenever it needs one, so tokens are created on demand.

The lexer is mostly context-free. It recognizes small tokens such as `<`, `</`, `=`, quotes, identifiers, whitespace, and ERB delimiters (`<%`, `<%=`, `%>`, and any [custom ERB openers](/parser-options)), and it leaves the meaning of those tokens to the parser. Context that changes how the source should be read lives in the parser. For example, the contents of raw text elements such as `<script>`, `<style>`, and `<iframe>`, and of RCDATA elements such as `<textarea>` and `<title>`, are read in a separate mode until the matching end tag, following the states of the [WHATWG HTML tokenizer](https://html.spec.whatwg.org/multipage/parsing.html#tokenization).

## Lookahead

Most decisions in the parser look only at the current token. When a construct needs more context, the parser copies the lexer and scans ahead on the copy. The copy is thrown away afterwards, so nothing the parser has already built is ever undone.

Two examples of this are deciding whether an ERB tag inside an open tag is an attribute (`parser_lookahead_erb_is_attribute`), and deciding whether an ERB tag is control flow (`parser_lookahead_erb_is_control_flow`). In parsing theory terms this is LL parsing with syntactic predicates, sometimes written as LL(\*). It is not strictly LL(1), but it does not backtrack either.

## Three Passes

A single parse runs in three passes when the [`analyze`](/parser-options#analyze) option is enabled, which is the default.

| Pass          | Entry point                                  | What it produces                                                                                                   |
|---------------|----------------------------------------------|--------------------------------------------------------------------------------------------------------------------|
| Parse         | `herb_parser_parse`                          | A mostly flat list of nodes. HTML open tags, close tags, text, and ERB tags appear as siblings.                    |
| Analyze       | `herb_analyze_parse_tree`                    | ERB control flow grouped into nodes such as `ERBIfNode` and `ERBBlockNode`, using Prism to read each tag's Ruby.   |
| Tag matching  | `herb_parser_match_html_tags_post_analyze`   | HTML open and close tags paired into `HTMLElementNode`s inside each control flow branch.                           |

You can see the result of the first pass on its own by parsing with `analyze: false`. For `<div><p>x</p></div>` it returns five siblings under the document, two `HTMLOpenTagNode`s, an `HTMLTextNode`, and two `HTMLCloseTagNode`s, where a default parse returns a `div` element containing a `p` element.

### Why Tag Matching Happens Last

ERB can split HTML structure across control flow. In this template the `div` opens in one of two branches and closes after the `end`:

```erb
<% if featured? %>
  <div class="card featured">
<% else %>
  <div class="card">
<% end %>
  <%= content %>
</div>
```

If the parser nested elements as it went, it would have to decide what the `<div>` contains before it knew where the `if` ends. Herb avoids that decision by leaving the tags flat during the first pass. The analyze pass then works out which ERB tags open, continue, and close each control flow construct, and only after that does the tag matching pass pair tags inside each branch.

Tag matching keeps a stack of open tags, similar to the stack of open elements in [HTML tree construction](https://html.spec.whatwg.org/multipage/parsing.html#the-stack-of-open-elements). A close tag that matches the top of the stack closes it. A close tag that matches an element further down closes every element above it and reports each one as missing its closing tag. A tag that cannot be paired in its scope stays in the tree on its own with a `MissingClosingTagError` or `MissingOpeningTagError` attached.

## Ruby Inside ERB

Herb does not parse Ruby itself. When the analyze pass needs to know what an ERB tag means, it passes the tag's Ruby code to Prism and reads the result. This is how Herb knows that `<% if featured? %>` starts a conditional and `<% items.each do |item| %>` opens a block. Prism is also used to report Ruby syntax errors, and with the `prism_nodes` and `prism_program` options its tree is attached to the Herb tree.

In parsing terms this makes the template an island grammar. HTML is the host language that Herb parses, and the Ruby in each ERB tag is an island that is handed to another parser.

## Comparison with Prism

Prism is also a hand-written recursive descent parser in C that recovers from errors, and like Herb it generates its node definitions for every language binding from a `config.yml` file through templates. Beyond that, the two parsers are organized differently because Ruby and HTML+ERB pose different problems.

|                    | Prism                                                                                | Herb                                                                                       |
|--------------------|--------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| Core algorithm     | Recursive descent for statements, with a Pratt parser for expressions                | Recursive descent, with no operator precedence to handle                                   |
| Lookahead          | One token, with lexer state resolving ambiguity                                      | One token, with speculative scanning on a copied lexer in a few places                     |
| Lexer              | The parser sets lexer state and pushes lexer modes                                   | Mostly context-free, with HTML modes tracked by the parser                                 |
| Passes             | One pass produces the final nested tree                                              | Three passes, with element nesting decided last                                            |
| Error recovery     | A stack of parsing contexts with terminator tokens, and `MissingNode` placeholders   | Errors attached to nodes, and a stack of open tags during tag matching                     |
| Semantic work      | Local variable scopes are tracked during the parse                                   | None during the parse. Ruby meaning comes from Prism in the analyze pass                   |
| Languages          | Ruby                                                                                 | HTML and ERB, with Ruby handed to Prism                                                    |

### Expressions and Precedence

Ruby has many levels of operator precedence. Prism handles them with a Pratt parser, which its source describes in the comment above its precedence table. `parse_expression` parses a prefix with `parse_expression_prefix`, then keeps calling `parse_expression_infix` as long as the next token binds more tightly than the current minimum, using the binding powers in `pm_binding_powers`.

HTML+ERB has no infix operators. The grammar Herb parses is made of tags, attributes, text, and ERB tags nested inside each other, so plain recursive descent covers it.

### Who Owns the Lexer State

How Ruby source should be tokenized depends on what came before it. `foo /x/` can be a method call with a regular expression or a division, `{` can open a block or a hash, and `?a` can be a character literal or part of a ternary. Prism resolves these by having the parser set state bits on the lexer (`lex_state`, with values such as `PM_LEX_STATE_BEG` and `PM_LEX_STATE_ARG`), which the lexer reads to decide what each character means. Prism also keeps a stack of lexer modes such as `PM_LEX_EMBEXPR`, `PM_LEX_HEREDOC`, and `PM_LEX_REGEXP` for string interpolation, heredocs, and regular expressions.

Prism's parser only holds the previous and the current token and never rewinds. Its lexer peeks ahead at individual characters, for example inside number literals, but the parser itself does not scan ahead over tokens.

Herb's ambiguities are of a different kind. Whether an ERB tag is an attribute depends on what comes after it, not before, so Herb scans ahead over tokens on a copied lexer in the few places where that matters.

### One Pass and Several

Ruby's structure follows its syntax. An `if` is always closed by an `end` in the same token stream, so Prism can build its final nested tree in a single pass. In ERB templates, HTML structure and Ruby control flow can interleave as shown [above](#why-tag-matching-happens-last), so Herb has to delay the decision about element nesting until control flow is known.

### Error Recovery

Prism pushes a context for each construct it is inside, such as an `if` or a method definition. Each context has a set of tokens that can terminate it. When Prism meets an unexpected token, `context_recoverable` walks up the stack of contexts to find which enclosing construct that token closes, and parsing continues from there. Slots that were never filled get a `MissingNode`.

Herb's recovery is closer to HTML tree construction. During the first pass, problems are recorded on the node they belong to and parsing continues. During tag matching, the stack of open tags decides whether a close tag closes an ancestor and which elements are left without a closing tag. Because nesting is decided after parsing, Herb can recover from structural problems that a single pass parser would have to commit to early.

### Semantics During the Parse

Prism tracks scopes and local variables while it parses, because Ruby needs that information to parse correctly. `foo -1` means something different when `foo` is a local variable than when it is a method. Herb's first pass does no semantic work. Everything that depends on meaning, including control flow structure, Ruby syntax errors, Action View helpers, and strict locals, happens in later passes over the tree.

## Related

- [Parser Options](/parser-options) for the options that control each pass
- [Working with the Tree](/bindings/tree) for walking the resulting syntax tree from a binding
- [AST Nodes](/c-reference/nodes) for the node structs in the C library
- [Prism](https://github.com/ruby/prism) for the Ruby parser Herb uses for ERB content
