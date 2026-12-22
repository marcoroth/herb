use crate::location::RequiredLocation;
use crate::rules::prism_rule_utils::{call_arguments, is_static_partial_path, render_partial_expression};
use herb::nodes::{AnyNode, ERBIterationBlockNode, ERBRenderNode, RubyRenderKeywordsNode};
use herb::prism::PrismNode;
use herb::Visitor;

rule_visitor!(PreferCollectionRenderVisitor);
define_parser_rule!(
  ActionViewPreferCollectionRenderRule,
  "actionview-prefer-collection-render",
  Error,
  PreferCollectionRenderVisitor,
  parser_options: { iteration_nodes: true, render_nodes: true, prism_nodes: true },
  introduced_in: "0.11.0",
  frameworks: [ActionView]
);

fn single_block_argument_name(node: &ERBIterationBlockNode) -> Option<&str> {
  if node.block_arguments.len() != 1 {
    return None;
  }

  match &node.block_arguments[0] {
    AnyNode::RubyParameterNode(parameter) if parameter.kind == "positional" => parameter.name.as_ref().map(|token| token.value.as_str()),
    _ => None,
  }
}

fn single_render_node_in_body(node: &ERBIterationBlockNode) -> Option<&ERBRenderNode> {
  let mut body = node
    .body
    .iter()
    .filter(|child| !is_whitespace_only_text(child) && !matches!(child, AnyNode::ERBCommentNode(_)));

  let child = body.next()?;

  if body.next().is_some() {
    return None;
  }

  match child {
    AnyNode::ERBRenderNode(render) if is_erb_output_render(render) => Some(render),
    _ => None,
  }
}

fn is_whitespace_only_text(node: &AnyNode) -> bool {
  match node {
    AnyNode::HTMLTextNode(text) => text.content.trim().is_empty(),
    _ => false,
  }
}

fn is_erb_output_render(node: &ERBRenderNode) -> bool {
  node
    .tag_opening
    .as_ref()
    .map(|token| token.value == "<%=" || token.value == "<%==")
    .unwrap_or(false)
}

fn collection_local_name_for(partial: &str) -> &str {
  let name = partial.rsplit('/').next().unwrap_or(partial);

  name.strip_prefix('_').unwrap_or(name)
}

/// Escapes a backslash, a double quote, and a `#` that opens an interpolation,
/// so the suggested double-quoted partial path reads back as written.
fn quote_partial(partial: &str) -> String {
  let mut quoted = String::with_capacity(partial.len());
  let mut characters = partial.chars().peekable();

  while let Some(character) = characters.next() {
    match character {
      '\\' | '"' => {
        quoted.push('\\');
        quoted.push(character);
      }

      '#' if matches!(characters.peek(), Some('{') | Some('@') | Some('$')) => {
        quoted.push('\\');
        quoted.push('#');
      }

      _ => quoted.push(character),
    }
  }

  quoted
}

/// A `**options` splat can carry any render option, so the rewrite cannot know
/// what the call passes.
fn has_keyword_splat(call: &PrismNode) -> bool {
  if !call.is("CallNode") {
    return false;
  }

  call_arguments(call)
    .iter()
    .filter(|argument| argument.is("KeywordHashNode"))
    .any(|argument| argument.field("elements").iter().any(|element| element.is("AssocSplatNode")))
}

/// `as:` only names the local when it is written as a literal symbol or string,
/// so anything computed leaves the local name unknown.
fn literal_as_name<'name>(call: Option<&PrismNode>, name: &'name str) -> Option<&'name str> {
  let mut characters = name.chars();

  match characters.next() {
    Some(first) if first.is_ascii_lowercase() || first == '_' => {}
    _ => return None,
  }

  if !characters.all(|character| character.is_ascii_alphanumeric() || character == '_') {
    return None;
  }

  let call = call?;

  if !call.is("CallNode") {
    return None;
  }

  for argument in call_arguments(call) {
    if !argument.is("KeywordHashNode") {
      continue;
    }

    for element in argument.field("elements") {
      if !element.is("AssocNode") {
        continue;
      }

      match element.field_one("key") {
        Some(key) if key.is("SymbolNode") && key.unescaped.as_deref() == Some("as") => {}
        _ => continue,
      }

      let value = element.field_one("value")?;

      if !value.is("SymbolNode") && !value.is("StringNode") {
        return None;
      }

      return if value.unescaped.as_deref() == Some(name) { Some(name) } else { None };
    }
  }

  None
}

fn block_argument_local_name<'render>(
  render: &'render ERBRenderNode,
  keywords: &'render RubyRenderKeywordsNode,
  partial: &'render str,
  block_argument: &str,
) -> Option<&'render str> {
  if keywords.object.as_ref().map(|token| token.value.as_str()) == Some(block_argument) {
    if !keywords.locals.is_empty() {
      return None;
    }

    let as_name = match keywords.as_name.as_ref() {
      Some(as_name) => as_name,
      None => return Some(collection_local_name_for(partial)),
    };

    return literal_as_name(render.prism(), as_name.value.as_str());
  }

  if keywords.locals.len() != 1 {
    return None;
  }

  let local = match &keywords.locals[0] {
    AnyNode::RubyRenderLocalNode(local) => local,
    _ => return None,
  };

  if local.value.as_ref().map(|value| value.content.as_str()) != Some(block_argument) {
    return None;
  }

  local.name.as_ref().map(|token| token.value.as_str())
}

fn collection_render_for(render: &ERBRenderNode, receiver: &str, block_argument: &str) -> Option<String> {
  let keywords = render.keywords.as_ref()?;

  let partial = keywords.partial.as_ref().map(|token| token.value.as_str())?;

  let call = render.prism()?;
  let expression = render_partial_expression(call)?;

  if !is_static_partial_path(expression.node) || expression.node.is("IfNode") {
    return None;
  }

  if has_keyword_splat(call) {
    return None;
  }

  let local_name = block_argument_local_name(render, keywords, partial, block_argument)?;

  if partial.starts_with(['"', '\'', '%']) || partial.starts_with("<<") {
    return None;
  }

  let as_name = if local_name == collection_local_name_for(partial) {
    String::new()
  } else {
    format!(", as: :{local_name}")
  };

  Some(format!(
    "<%= render partial: \"{}\", collection: {receiver}{as_name} %>",
    quote_partial(partial)
  ))
}

impl Visitor for PreferCollectionRenderVisitor {
  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    if let Some(suggestion) = suggestion_for(node) {
      self.add_offense(
        format!("Prefer `{suggestion}` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item."),
        node.location.required(),
      );
    }

    self.walk_erb_iteration_block_node(node);
  }
}

fn suggestion_for(node: &ERBIterationBlockNode) -> Option<String> {
  if node.message.as_ref().map(|token| token.value.as_str()) != Some("each") {
    return None;
  }

  let receiver = node.receiver.as_ref().map(|token| token.value.as_str())?;
  let block_argument = single_block_argument_name(node)?;
  let render = single_render_node_in_body(node)?;

  collection_render_for(render, receiver, block_argument)
}
