use crate::location::RequiredLocation;
use crate::utils::html_character_references::named_character_reference;
use crate::utils::tag_utils::{get_element_attribute, get_element_static_attribute_value, get_static_attribute_value, get_tag_local_name};

use herb::nodes::{AnyNode, HTMLElementNode};
use herb::union_types::{
  ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode, ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode,
};
use herb::Visitor;

const BANNED_GENERIC_TEXT: &[&str] = &["read more", "learn more", "click here", "more", "link", "here"];
const NON_RENDERED_ELEMENTS: &[&str] = &["script", "style", "template"];
const REPLACEMENT_CHARACTER: char = '\u{fffd}';

rule_visitor!(AvoidGenericLinkTextVisitor);
define_parser_rule!(
  A11yAvoidGenericLinkTextRule,
  "a11y-avoid-generic-link-text",
  Warning,
  AvoidGenericLinkTextVisitor,
  enabled: false,
  parser_options: { action_view_helpers: true },
  introduced_in: "0.10.2"
);

fn strip_text(text: &str) -> String {
  let mut result = String::new();
  let mut in_separator = false;

  for character in text.to_lowercase().chars() {
    if character.is_alphanumeric() || character == '_' {
      result.push(character);
      in_separator = false;
    } else if !in_separator {
      result.push(' ');
      in_separator = true;
    }
  }

  result.trim().to_string()
}

fn is_banned_text(text: &str) -> bool {
  BANNED_GENERIC_TEXT.contains(&strip_text(text).as_str())
}

fn contains_text(label: &str, text: &str) -> bool {
  format!(" {} ", strip_text(label)).contains(&format!(" {} ", strip_text(text)))
}

fn decode_code_point(code_point: u32) -> char {
  if code_point == 0 || code_point > 0x10ffff || (0xd800..=0xdfff).contains(&code_point) {
    return REPLACEMENT_CHARACTER;
  }

  char::from_u32(code_point).unwrap_or(REPLACEMENT_CHARACTER)
}

/// Mirrors `/&(?:#[xX]([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z][a-zA-Z0-9]*));/g`, so
/// text is compared the way a browser renders it.
fn decode_character_references(text: &str) -> String {
  let mut result = String::new();
  let mut rest = text;

  while let Some(ampersand) = rest.find('&') {
    result.push_str(&rest[..ampersand]);

    let reference = &rest[ampersand..];

    match decode_reference(reference) {
      Some((decoded, length)) => {
        result.push_str(&decoded);
        rest = &reference[length..];
      }

      None => {
        result.push('&');
        rest = &reference[1..];
      }
    }
  }

  result.push_str(rest);
  result
}

/// The text a reference at the start of the input decodes to, with the number of
/// bytes it spans.
fn decode_reference(reference: &str) -> Option<(String, usize)> {
  let body = reference.strip_prefix('&')?;

  if let Some(rest) = body.strip_prefix('#') {
    let (digits, radix) = match rest.strip_prefix(['x', 'X']) {
      Some(hex) => (hex.chars().take_while(char::is_ascii_hexdigit).collect::<String>(), 16),
      None => (rest.chars().take_while(char::is_ascii_digit).collect::<String>(), 10),
    };

    if digits.is_empty() {
      return None;
    }

    let prefix = if radix == 16 { 2 } else { 1 };

    if !rest[digits.len() + prefix - 1..].starts_with(';') {
      return None;
    }

    let code_point = u32::from_str_radix(&digits, radix).unwrap_or(0x110000);

    return Some((decode_code_point(code_point).to_string(), 1 + prefix + digits.len()));
  }

  if !body.starts_with(|character: char| character.is_ascii_alphabetic()) {
    return None;
  }

  let name: String = body.chars().take_while(char::is_ascii_alphanumeric).collect();

  if !body[name.len()..].starts_with(';') {
    return None;
  }

  let length = 1 + name.len() + 1;

  match named_character_reference(&name) {
    Some(characters) => Some((characters.to_string(), length)),
    None => Some((reference[..length].to_string(), length)),
  }
}

#[derive(Default)]
struct LinkText {
  source: String,
  text: String,
}

enum AriaValue {
  Missing,
  Dynamic,
  Static(String),
}

fn is_erb_node(node: &AnyNode) -> bool {
  node.node_type().starts_with("AST_ERB_")
}

fn is_dynamic_output(node: &AnyNode) -> bool {
  match node {
    AnyNode::RubyLiteralNode(_) => true,
    AnyNode::ERBContentNode(erb) => erb.tag_opening.as_ref().is_some_and(|token| token.value == "<%=" || token.value == "<%=="),
    AnyNode::ERBYieldNode(erb) => erb.tag_opening.as_ref().is_some_and(|token| token.value == "<%=" || token.value == "<%=="),
    _ => false,
  }
}

fn has_dynamic_text(nodes: &[AnyNode]) -> bool {
  nodes
    .iter()
    .any(|node| is_dynamic_output(node) || (is_erb_node(node) && !matches!(node, AnyNode::ERBContentNode(_) | AnyNode::ERBCommentNode(_))))
}

fn is_hidden_element(element: &HTMLElementNode) -> bool {
  if NON_RENDERED_ELEMENTS.contains(&get_tag_local_name(element).unwrap_or_default().as_str()) {
    return true;
  }

  if get_element_attribute(element, "hidden").is_some() {
    return true;
  }

  get_element_static_attribute_value(element, "aria-hidden").is_some_and(|value| value.trim().to_lowercase() == "true")
}

/// A tag helper renders its attributes already decoded, but its body is still
/// markup, so only the body of an ERB-opened element decodes.
fn decodes_text_content(element: &HTMLElementNode) -> bool {
  let erb_open_tag = matches!(
    element.open_tag,
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(_))
  );

  let erb_close_tag = matches!(
    element.close_tag,
    Some(ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::ERBEndNode(_))
  );

  !erb_open_tag || erb_close_tag
}

fn get_static_link_text(nodes: &[AnyNode], decode: bool) -> Option<LinkText> {
  if has_dynamic_text(nodes) {
    return None;
  }

  let mut link_text = LinkText::default();

  for node in nodes {
    match node {
      AnyNode::HTMLTextNode(text) => {
        link_text.source.push_str(&text.content);
        link_text.text.push_str(&if decode {
          decode_character_references(&text.content)
        } else {
          text.content.clone()
        });
      }

      AnyNode::LiteralNode(literal) => {
        link_text.source.push_str(&literal.content);
        link_text.text.push_str(&if decode {
          decode_character_references(&literal.content)
        } else {
          literal.content.clone()
        });
      }

      AnyNode::HTMLElementNode(element) if !is_hidden_element(element) => {
        let element_text = get_static_link_text(&element.body, decodes_text_content(element))?;

        link_text.source.push_str(&element_text.source);
        link_text.text.push_str(&element_text.text);
      }

      _ => {}
    }
  }

  Some(link_text)
}

fn aria_attribute_value(element: &HTMLElementNode, attribute_name: &str) -> AriaValue {
  let Some(attribute) = get_element_attribute(element, attribute_name) else {
    return AriaValue::Missing;
  };

  if attribute.value.is_none() {
    return AriaValue::Static(String::new());
  }

  match get_static_attribute_value(attribute) {
    Some(value) => AriaValue::Static(value),
    None => AriaValue::Dynamic,
  }
}

fn generic_text_message(text: &str) -> String {
  format!(
    "Avoid using generic link text such as \"{text}\". Screen reader users often navigate by links, and generic text like \"Read more\", \"Learn more\", \"Click here\", \"More\", \"Link\", or \"Here\" is not meaningful out of context."
  )
}

fn label_mismatch_message(text: &str) -> String {
  format!(
    "The `aria-label` of a link with generic text such as \"{text}\" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it."
  )
}

impl AvoidGenericLinkTextVisitor {
  fn check_link_element(&mut self, node: &HTMLElementNode) {
    if get_tag_local_name(node).as_deref() != Some("a") {
      return;
    }

    let Some(link_text) = get_static_link_text(&node.body, decodes_text_content(node)) else {
      return;
    };

    if !is_banned_text(&link_text.text) {
      return;
    }

    match aria_attribute_value(node, "aria-labelledby") {
      AriaValue::Dynamic => return,
      AriaValue::Static(value) if !value.trim().is_empty() => return,
      _ => {}
    }

    let source_label = match aria_attribute_value(node, "aria-label") {
      AriaValue::Dynamic => return,
      AriaValue::Missing => String::new(),
      AriaValue::Static(value) => value,
    };

    let decodes_attributes = !matches!(
      node.open_tag,
      Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(_))
    );

    let label = if decodes_attributes {
      decode_character_references(&source_label)
    } else {
      source_label
    };

    if !label.trim().is_empty() {
      if !contains_text(&label, &link_text.text) {
        self.add_offense(label_mismatch_message(link_text.source.trim()), node.location.required());

        return;
      }

      if !is_banned_text(&label) {
        return;
      }
    }

    self.add_offense(generic_text_message(link_text.source.trim()), node.location.required());
  }
}

impl Visitor for AvoidGenericLinkTextVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.check_link_element(node);
    self.walk_html_element_node(node);
  }
}
