use herb::action_view_helpers;
use herb::ast_utils::{create_synthetic_token, get_static_attribute_name, is_erb_output_node};
use herb::nodes::{AnyNode, ERBEndNode, ERBOpenTagNode, HTMLAttributeValueNode, HTMLElementNode, HTMLVirtualCloseTagNode};
use herb::union_types::{
  ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode, ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode,
};
use herb::{Location, MutationVisitor};

use crate::ast_rewriter::ASTRewriter;
use crate::context::RewriteContext;
use crate::error::RewriteError;

fn escape_ruby_string(content: &str) -> String {
  let characters: Vec<char> = content.chars().collect();
  let mut escaped = String::with_capacity(content.len());

  for (index, character) in characters.iter().enumerate() {
    match character {
      '\\' => escaped.push_str("\\\\"),
      '"' => escaped.push_str("\\\""),
      '#' if matches!(characters.get(index + 1), Some('{') | Some('$') | Some('@')) => escaped.push_str("\\#"),
      _ => escaped.push(*character),
    }
  }

  escaped
}

fn ruby_string(content: &str) -> String {
  format!("\"{}\"", escape_ruby_string(content))
}

fn has_top_level_whitespace(expression: &str) -> bool {
  let characters: Vec<char> = expression.chars().collect();

  let mut depth: i32 = 0;
  let mut quote: Option<char> = None;
  let mut index = 0;

  while index < characters.len() {
    let character = characters[index];

    if let Some(open) = quote {
      if character == '\\' {
        index += 1;
      } else if character == open {
        quote = None;
      }
    } else if character == '"' || character == '\'' {
      quote = Some(character);
    } else if character == '(' || character == '[' || character == '{' {
      depth += 1;
    } else if character == ')' || character == ']' || character == '}' {
      depth -= 1;

      if depth < 0 {
        return true;
      }
    } else if depth == 0 && character.is_whitespace() {
      return true;
    }

    index += 1;
  }

  false
}

fn serialize_expression(node: &AnyNode) -> Option<String> {
  let AnyNode::ERBContentNode(erb) = node else { return None };

  if !is_erb_output_node(erb.as_ref()) {
    return None;
  }

  let expression = erb.content.as_ref().map(|content| content.value.trim()).unwrap_or("");

  if expression.is_empty() {
    None
  } else {
    Some(expression.to_string())
  }
}

fn serialize_attribute_value(value: &HTMLAttributeValueNode) -> Option<String> {
  if value.children.len() == 1 {
    if let Some(child @ AnyNode::ERBContentNode(_)) = value.children.first() {
      let expression = serialize_expression(child)?;

      return Some(if has_top_level_whitespace(&expression) {
        format!("({expression})")
      } else {
        expression
      });
    }
  }

  let mut parts: Vec<String> = Vec::new();

  for child in &value.children {
    if let AnyNode::LiteralNode(literal) = child {
      if contains_entity_reference(&literal.content) {
        return None;
      }

      parts.push(escape_ruby_string(&literal.content));

      continue;
    }

    parts.push(format!("#{{{}}}", serialize_expression(child)?));
  }

  Some(format!("\"{}\"", parts.join("")))
}

fn dash_to_underscore(value: &str) -> String {
  value.replace('-', "_")
}

fn single_literal_body_content(body: &[AnyNode]) -> Option<&str> {
  if body.len() != 1 {
    return None;
  }

  literal_content(body.first())
}

fn has_tag_open(content: &str) -> bool {
  let characters: Vec<char> = content.chars().collect();

  characters
    .iter()
    .enumerate()
    .any(|(index, character)| *character == '<' && characters.get(index + 1).is_some_and(|next| next.is_ascii_alphabetic()))
}

fn uses_string_body_form(body: &[AnyNode]) -> bool {
  single_literal_body_content(body).is_some_and(has_tag_open)
}

fn needs_content_tag(tag: &str) -> bool {
  !is_ruby_label(&dash_to_underscore(tag))
}

fn is_ruby_label(name: &str) -> bool {
  let mut characters = name.chars();

  match characters.next() {
    Some(first) if first.is_ascii_lowercase() || first == '_' => {}
    _ => return false,
  }

  characters.all(|character| character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_')
}

const BOOLEAN_ATTRIBUTES: &[&str] = &[
  "allowfullscreen",
  "async",
  "autobuffer",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "formnovalidate",
  "hidden",
  "inert",
  "ismap",
  "itemscope",
  "loop",
  "multiple",
  "muted",
  "novalidate",
  "open",
  "pubdate",
  "readonly",
  "required",
  "reversed",
  "scoped",
  "seamless",
  "selected",
  "sortable",
  "truespeed",
  "typemustmatch",
];

fn contains_entity_reference(content: &str) -> bool {
  let characters: Vec<char> = content.chars().collect();

  for (index, character) in characters.iter().enumerate() {
    if *character != '&' {
      continue;
    }

    let rest = &characters[index + 1..];

    let (digits, radix): (&[char], u32) = match rest.first() {
      Some('#') => match rest.get(1) {
        Some('x') | Some('X') => (&rest[2..], 16),
        _ => (&rest[1..], 10),
      },
      Some(first) if first.is_ascii_alphabetic() => (rest, 36),
      _ => continue,
    };

    let length = digits
      .iter()
      .take_while(|character| {
        if radix == 36 {
          character.is_ascii_alphanumeric()
        } else {
          character.is_digit(radix)
        }
      })
      .count();

    if length > 0 && digits.get(length) == Some(&';') {
      return true;
    }
  }

  false
}

#[derive(Debug, Default)]
struct SerializeOptions {
  extract_href: bool,
  extract_id: bool,
  extract_src: bool,
  extract_rel: bool,
}

#[derive(Debug, Default)]
struct SerializedAttributes {
  attributes: String,
  href: Option<String>,
  id: Option<String>,
  src: Option<String>,
  #[allow(dead_code)]
  rel: Option<String>,
}

fn serialize_tag_helper_attributes(children: &[&AnyNode], options: &SerializeOptions) -> Option<SerializedAttributes> {
  let mut regular: Vec<String> = Vec::new();
  let mut prefixed: Vec<(String, Vec<String>)> = Vec::new();
  let mut seen: Vec<String> = Vec::new();

  let mut href: Option<String> = None;
  let mut id: Option<String> = None;
  let mut src: Option<String> = None;
  let mut rel: Option<String> = None;

  for child in children {
    let AnyNode::HTMLAttributeNode(attribute) = child else { return None };

    let name = attribute.name.as_ref().and_then(|name| get_static_attribute_name(name))?.to_lowercase();

    if seen.contains(&name) {
      return None;
    }

    seen.push(name.clone());

    if attribute.value.is_none() && !BOOLEAN_ATTRIBUTES.contains(&name.as_str()) {
      return None;
    }

    let value = match &attribute.value {
      Some(value) => serialize_attribute_value(value)?,
      None => "true".to_string(),
    };

    if options.extract_href && name == "href" {
      href = Some(value);
      continue;
    }

    if options.extract_id && name == "id" {
      id = Some(value);
      continue;
    }

    if options.extract_src && name == "src" {
      src = Some(value);
      continue;
    }

    if options.extract_rel && name == "rel" {
      rel = Some(value);
      continue;
    }

    match split_prefixed_attribute(&name) {
      Some((prefix, rest)) => {
        let key = dash_to_underscore(rest);

        if !is_ruby_label(&key) {
          return None;
        }

        let entry = format!("{key}: {value}");

        match prefixed.iter_mut().find(|(existing, _)| existing == prefix) {
          Some((_, entries)) => entries.push(entry),
          None => prefixed.push((prefix.to_string(), vec![entry])),
        }
      }

      None => {
        if !is_ruby_label(&name) {
          return None;
        }

        regular.push(format!("{name}: {value}"));
      }
    }
  }

  let mut parts = regular;

  for (prefix, entries) in prefixed {
    parts.push(format!("{prefix}: {{ {} }}", entries.join(", ")));
  }

  Some(SerializedAttributes {
    attributes: parts.join(", "),
    href,
    id,
    src,
    rel,
  })
}

fn get_static_attribute_value(children: &[&AnyNode], attribute_name: &str) -> Option<String> {
  for child in children {
    let AnyNode::HTMLAttributeNode(attribute) = child else { continue };

    if attribute.name.as_ref().and_then(|name| get_static_attribute_name(name)).as_deref() != Some(attribute_name) {
      continue;
    }

    let value = attribute.value.as_ref()?;
    let mut content = String::new();

    for part in &value.children {
      let AnyNode::LiteralNode(literal) = part else { return None };

      content.push_str(&literal.content);
    }

    return Some(content);
  }

  None
}

fn split_prefixed_attribute(name: &str) -> Option<(&str, &str)> {
  for prefix in ["data", "aria"] {
    if let Some(rest) = name.strip_prefix(prefix).and_then(|rest| rest.strip_prefix('-')) {
      if !rest.is_empty() {
        return Some((prefix, rest));
      }
    }
  }

  None
}

fn html_text_content(node: Option<&AnyNode>) -> Option<&str> {
  match node {
    Some(AnyNode::HTMLTextNode(text)) => Some(&text.content),
    _ => None,
  }
}

fn literal_content(node: Option<&AnyNode>) -> Option<&str> {
  match node {
    Some(AnyNode::LiteralNode(literal)) => Some(&literal.content),
    _ => None,
  }
}

fn is_text_only_body(body: &[AnyNode]) -> bool {
  match html_text_content(body.first()) {
    Some(content) if body.len() == 1 => !content.contains('\n'),
    _ => false,
  }
}

fn join_arguments(arguments: &[String]) -> String {
  arguments.join(", ")
}

fn build_tag_content(tag: &str, body: &[AnyNode], is_void: bool, attributes: &str, is_inline_content: bool) -> String {
  let method_name = dash_to_underscore(tag);

  if uses_string_body_form(body) {
    let text = ruby_string(single_literal_body_content(body).expect("body is a single literal"));

    return if attributes.is_empty() {
      format!(" tag.{method_name} {text} ")
    } else {
      format!(" tag.{method_name} {text}, {attributes} ")
    };
  }

  if is_void {
    return if attributes.is_empty() {
      format!(" tag.{method_name} ")
    } else {
      format!(" tag.{method_name} {attributes} ")
    };
  }

  if is_inline_content {
    if let Some(text_content) = html_text_content(body.first()) {
      return if attributes.is_empty() {
        format!(" tag.{method_name} {} ", ruby_string(text_content))
      } else {
        format!(" tag.{method_name} {}, {attributes} ", ruby_string(text_content))
      };
    }
  }

  if attributes.is_empty() {
    format!(" tag.{method_name} do ")
  } else {
    format!(" tag.{method_name} {attributes} do ")
  }
}

fn build_content_tag_content(tag: &str, body: &[AnyNode], is_void: bool, attributes: &str, is_inline_content: bool) -> String {
  let name = ruby_string(tag);

  if is_void {
    return if attributes.is_empty() {
      format!(" content_tag {name} ")
    } else {
      format!(" content_tag {name}, nil, {attributes} ")
    };
  }

  if is_inline_content {
    if let Some(text_content) = html_text_content(body.first()) {
      let text = ruby_string(text_content);

      return if attributes.is_empty() {
        format!(" content_tag {name}, {text} ")
      } else {
        format!(" content_tag {name}, {text}, {attributes} ")
      };
    }
  }

  if attributes.is_empty() {
    format!(" content_tag {name} do ")
  } else {
    format!(" content_tag {name}, {attributes} do ")
  }
}

fn build_turbo_frame_tag_content(body: &[AnyNode], attributes: &str, id: Option<&str>, is_inline_content: bool) -> String {
  let mut arguments: Vec<String> = Vec::new();

  if let Some(id) = id {
    arguments.push(id.to_string());
  }

  if is_inline_content {
    if let Some(text_content) = html_text_content(body.first()) {
      arguments.push(ruby_string(text_content));
    }
  }

  if !attributes.is_empty() {
    arguments.push(attributes.to_string());
  }

  let argument_string = join_arguments(&arguments);

  if is_inline_content || body.is_empty() {
    return if argument_string.is_empty() {
      " turbo_frame_tag ".to_string()
    } else {
      format!(" turbo_frame_tag {argument_string} ")
    };
  }

  if argument_string.is_empty() {
    " turbo_frame_tag do ".to_string()
  } else {
    format!(" turbo_frame_tag {argument_string} do ")
  }
}

fn build_javascript_tag_content(body: &[AnyNode], attributes: &str, is_inline_content: bool) -> String {
  if uses_string_body_form(body) {
    let text = ruby_string(single_literal_body_content(body).expect("body is a single literal"));

    return if attributes.is_empty() {
      format!(" javascript_tag {text} ")
    } else {
      format!(" javascript_tag {text}, {attributes} ")
    };
  }

  let body_node = body.first();
  let inline_literal = literal_content(body_node).filter(|_| body.len() == 1).filter(|content| !content.contains('\n'));
  let inline_text = if is_inline_content { html_text_content(body_node) } else { None };

  if let Some(text_content) = inline_text.or(inline_literal) {
    let mut arguments = vec![ruby_string(text_content)];

    if !attributes.is_empty() {
      arguments.push(attributes.to_string());
    }

    return format!(" javascript_tag {} ", join_arguments(&arguments));
  }

  if attributes.is_empty() {
    " javascript_tag do ".to_string()
  } else {
    format!(" javascript_tag {attributes} do ")
  }
}

fn build_javascript_include_tag_content(attributes: &str, source: Option<&str>) -> String {
  let mut arguments: Vec<String> = Vec::new();

  if let Some(source) = source {
    arguments.push(source.to_string());
  }

  if !attributes.is_empty() {
    arguments.push(attributes.to_string());
  }

  let argument_string = join_arguments(&arguments);

  if argument_string.is_empty() {
    " javascript_include_tag ".to_string()
  } else {
    format!(" javascript_include_tag {argument_string} ")
  }
}

fn build_stylesheet_link_tag_content(attributes: &str, href: Option<&str>) -> String {
  let mut arguments: Vec<String> = Vec::new();

  if let Some(href) = href {
    arguments.push(href.to_string());
  }

  if !attributes.is_empty() {
    arguments.push(attributes.to_string());
  }

  let argument_string = join_arguments(&arguments);

  if argument_string.is_empty() {
    " stylesheet_link_tag ".to_string()
  } else {
    format!(" stylesheet_link_tag {argument_string} ")
  }
}

fn build_image_tag_content(attributes: &str, source: Option<&str>) -> String {
  let mut arguments: Vec<String> = Vec::new();

  if let Some(source) = source {
    arguments.push(source.to_string());
  }

  if !attributes.is_empty() {
    arguments.push(attributes.to_string());
  }

  let argument_string = join_arguments(&arguments);

  if argument_string.is_empty() {
    " image_tag ".to_string()
  } else {
    format!(" image_tag {argument_string} ")
  }
}

fn build_link_to_content(body: &[AnyNode], attributes: &str, href: Option<&str>, is_inline_content: bool) -> String {
  let mut arguments: Vec<String> = Vec::new();

  if is_inline_content {
    if let Some(text_content) = html_text_content(body.first()) {
      arguments.push(ruby_string(text_content));
    }
  }

  if let Some(href) = href {
    arguments.push(href.to_string());
  }

  if !attributes.is_empty() {
    arguments.push(attributes.to_string());
  }

  let argument_string = join_arguments(&arguments);

  if is_inline_content {
    return if argument_string.is_empty() {
      " link_to ".to_string()
    } else {
      format!(" link_to {argument_string} ")
    };
  }

  if argument_string.is_empty() {
    " link_to do ".to_string()
  } else {
    format!(" link_to {argument_string} do ")
  }
}

#[derive(Default)]
struct HTMLToActionViewTagHelperVisitor {
  shallow: bool,
}

impl MutationVisitor for HTMLToActionViewTagHelperVisitor {
  fn visit_html_element_node(&mut self, node: &mut HTMLElementNode) {
    let open_tag = match node.open_tag.take() {
      Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag)) => open_tag,

      other => {
        node.open_tag = other;
        self.walk_html_element_node(node);

        return;
      }
    };

    let tag_name = match open_tag.tag_name.clone() {
      Some(tag_name) => tag_name,

      None => {
        node.open_tag = Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag));
        self.walk_html_element_node(node);

        return;
      }
    };

    if !self.shallow {
      self.visit_all(&mut node.body);
    }

    let preferred_helper = action_view_helpers::find_preferred_for_tag(&tag_name.value);
    let attributes: Vec<&AnyNode> = open_tag.children.iter().filter(|child| !matches!(child, AnyNode::WhitespaceNode(_))).collect();
    let implicit_attribute_name = preferred_helper.and_then(|helper| helper.implicit_attribute).map(|attribute| attribute.name);

    let has_src_attribute = attributes.iter().any(|child| match child {
      AnyNode::HTMLAttributeNode(attribute) => attribute.name.as_ref().and_then(|name| get_static_attribute_name(name)).as_deref() == Some("src"),
      _ => false,
    });

    let has_href_attribute = attributes.iter().any(|child| match child {
      AnyNode::HTMLAttributeNode(attribute) => attribute.name.as_ref().and_then(|name| get_static_attribute_name(name)).as_deref() == Some("href"),
      _ => false,
    });

    let is_stylesheet_link = tag_name.value == "link" && has_href_attribute && get_static_attribute_value(&attributes, "rel").as_deref() == Some("stylesheet");

    let serialized = serialize_tag_helper_attributes(
      &attributes,
      &SerializeOptions {
        extract_href: implicit_attribute_name == Some("href") || is_stylesheet_link,
        extract_id: implicit_attribute_name == Some("id"),
        extract_src: implicit_attribute_name == Some("src") || tag_name.value == "script",
        extract_rel: is_stylesheet_link,
      },
    );

    drop(attributes);

    let Some(serialized) = serialized else {
      node.open_tag = Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag));

      return;
    };

    let attributes_string = serialized.attributes.as_str();
    let has_body = !node.body.is_empty() && !node.is_void;
    let is_inline_content = has_body && is_text_only_body(&node.body);

    let helper_name = preferred_helper.map(|helper| helper.name);

    let (content, element_source) = if helper_name == Some("link_to") {
      (
        build_link_to_content(&node.body, attributes_string, serialized.href.as_deref(), is_inline_content),
        preferred_helper.expect("preferred helper is present").source,
      )
    } else if helper_name == Some("turbo_frame_tag") {
      (
        build_turbo_frame_tag_content(&node.body, attributes_string, serialized.id.as_deref(), is_inline_content),
        preferred_helper.expect("preferred helper is present").source,
      )
    } else if helper_name == Some("image_tag") {
      (
        build_image_tag_content(attributes_string, serialized.src.as_deref()),
        preferred_helper.expect("preferred helper is present").source,
      )
    } else if is_stylesheet_link {
      (
        build_stylesheet_link_tag_content(attributes_string, serialized.href.as_deref()),
        helper_source("stylesheet_link_tag"),
      )
    } else if tag_name.value == "script" && has_src_attribute {
      (
        build_javascript_include_tag_content(attributes_string, serialized.src.as_deref()),
        helper_source("javascript_include_tag"),
      )
    } else if tag_name.value == "script" {
      (
        build_javascript_tag_content(&node.body, attributes_string, is_inline_content),
        helper_source("javascript_tag"),
      )
    } else if needs_content_tag(&tag_name.value) {
      (
        build_content_tag_content(&tag_name.value, &node.body, node.is_void, attributes_string, is_inline_content),
        helper_source("content_tag"),
      )
    } else {
      (
        build_tag_content(&tag_name.value, &node.body, node.is_void, attributes_string, is_inline_content),
        helper_source("tag"),
      )
    };

    let erb_open_tag = ERBOpenTagNode {
      node_type: "AST_ERB_OPEN_TAG_NODE".to_string(),
      location: open_tag.location,
      errors: Vec::new(),
      tag_opening: Some(create_synthetic_token("<%=")),
      content: Some(create_synthetic_token(&content)),
      tag_closing: Some(create_synthetic_token("%>")),
      tag_name: Some(create_synthetic_token(&tag_name.value)),
      children: Vec::new(),
    };

    node.open_tag = Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(Box::new(
      erb_open_tag,
    )));
    node.element_source = element_source.to_string();

    let is_script = tag_name.value == "script";
    let is_inline_literal_content =
      is_script && has_body && node.body.len() == 1 && literal_content(node.body.first()).is_some_and(|content| !content.contains('\n'));
    let is_void_helper = preferred_helper.map(|helper| helper.is_void).unwrap_or(node.is_void);

    let is_inline_form = is_inline_content
      || is_inline_literal_content
      || uses_string_body_form(&node.body)
      || is_void_helper
      || (helper_name == Some("turbo_frame_tag") && !has_body)
      || (is_script && has_src_attribute);

    if node.is_void {
      node.close_tag = None;
    } else if is_inline_form {
      node.body = Vec::new();

      let virtual_close_tag = HTMLVirtualCloseTagNode {
        node_type: "AST_HTML_VIRTUAL_CLOSE_TAG_NODE".to_string(),
        location: Some(Location::zero()),
        errors: Vec::new(),
        tag_name: Some(create_synthetic_token(&tag_name.value)),
      };

      node.close_tag =
        Some(ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLVirtualCloseTagNode(Box::new(virtual_close_tag)));
    } else if let Some(close_tag) = &node.close_tag {
      let erb_end = ERBEndNode {
        node_type: "AST_ERB_END_NODE".to_string(),
        location: close_tag.location().copied(),
        errors: Vec::new(),
        tag_opening: Some(create_synthetic_token("<%")),
        content: Some(create_synthetic_token(" end ")),
        tag_closing: Some(create_synthetic_token("%>")),
      };

      node.close_tag = Some(ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::ERBEndNode(
        Box::new(erb_end),
      ));
    }
  }
}

fn helper_source(name: &str) -> &'static str {
  action_view_helpers::find_by_name(name)
    .map(|helper| helper.source)
    .unwrap_or("ActionView::Helpers::TagHelper#tag")
}

#[derive(Debug, Default)]
pub struct HTMLToActionViewTagHelperRewriter;

impl HTMLToActionViewTagHelperRewriter {
  pub fn new() -> Self {
    Self
  }
}

impl ASTRewriter for HTMLToActionViewTagHelperRewriter {
  fn name(&self) -> &str {
    "html-to-action-view-tag-helper"
  }

  fn description(&self) -> &str {
    "Converts raw HTML elements to ActionView tag helpers (tag.*, turbo_frame_tag, javascript_tag, javascript_include_tag, image_tag)"
  }

  fn rewrite(&mut self, node: &mut AnyNode, context: &RewriteContext) -> Result<(), RewriteError> {
    let mut visitor = HTMLToActionViewTagHelperVisitor {
      shallow: context.boolean("shallow").unwrap_or(false),
    };

    visitor.visit(node);

    Ok(())
  }
}
