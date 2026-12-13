use crate::location::RequiredLocation;
use crate::rules::html_data::TOKEN_LIST_ATTRIBUTES;
use herb::nodes::*;
use herb::union_types::*;
use herb::Location;
use herb::Token;

pub fn tag_name_location(node: &HTMLOpenTagNode) -> Location {
  node
    .tag_name
    .as_ref()
    .map(|token| token.location.required())
    .unwrap_or_else(|| node.location.required())
}

pub fn get_tag_name_from_open_tag(node: &HTMLOpenTagNode) -> Option<&str> {
  node.tag_name.as_ref().map(|token| token.value.as_str())
}

pub fn get_tag_name_from_close_tag(node: &HTMLCloseTagNode) -> Option<&str> {
  node.tag_name.as_ref().map(|token| token.value.as_str())
}

pub fn get_tag_name_from_element(node: &HTMLElementNode) -> Option<&str> {
  node.tag_name.as_ref().map(|token| token.value.as_str())
}

pub fn get_open_tag(element: &HTMLElementNode) -> Option<&HTMLOpenTagNode> {
  match &element.open_tag {
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node)) => Some(node),
    _ => None,
  }
}

pub fn get_attributes(node: &HTMLOpenTagNode) -> Vec<&HTMLAttributeNode> {
  filter_html_attribute_nodes(&node.children)
}

pub fn filter_html_attribute_nodes(children: &[AnyNode]) -> Vec<&HTMLAttributeNode> {
  children
    .iter()
    .filter_map(|child| match child {
      AnyNode::HTMLAttributeNode(attribute) => Some(attribute.as_ref()),
      _ => None,
    })
    .collect()
}

pub fn get_open_tag_children(element: &HTMLElementNode) -> &[AnyNode] {
  match &element.open_tag {
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node)) => &node.children,
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(node)) => &node.children,
    _ => &[],
  }
}

pub fn get_open_tag_name_token(element: &HTMLElementNode) -> Option<&Token> {
  match &element.open_tag {
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node)) => node.tag_name.as_ref(),
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(node)) => node.tag_name.as_ref(),
    _ => None,
  }
}

pub fn get_element_attributes(element: &HTMLElementNode) -> Vec<&HTMLAttributeNode> {
  filter_html_attribute_nodes(get_open_tag_children(element))
}

pub fn find_attribute_by_name<'node>(attributes: &[&'node HTMLAttributeNode], attribute_name: &str) -> Option<&'node HTMLAttributeNode> {
  let lowercase = attribute_name.to_lowercase();

  attributes
    .iter()
    .copied()
    .find(|attribute| get_attribute_name(attribute).map(|name| name.to_lowercase() == lowercase).unwrap_or(false))
}

pub fn get_element_attribute<'node>(element: &'node HTMLElementNode, attribute_name: &str) -> Option<&'node HTMLAttributeNode> {
  find_attribute_by_name(&get_element_attributes(element), attribute_name)
}

pub fn has_element_attribute(element: &HTMLElementNode, attribute_name: &str) -> bool {
  get_element_attribute(element, attribute_name).is_some()
}

pub fn get_tag_local_name(element: &HTMLElementNode) -> Option<String> {
  get_tag_name_from_element(element).map(|name| name.to_lowercase())
}

pub fn element_tag_name_location(element: &HTMLElementNode) -> Location {
  element
    .tag_name
    .as_ref()
    .map(|token| token.location.required())
    .unwrap_or_else(|| element.location.required())
}

pub fn has_attribute_value(attribute: &HTMLAttributeNode) -> bool {
  attribute.value.is_some()
}

pub fn has_attribute(node: &HTMLOpenTagNode, attribute_name: &str) -> bool {
  get_attribute(node, attribute_name).is_some()
}

/// Finds an attribute among a tag's children, so the same lookup works for the
/// attributes Action View synthesizes onto an `ERBOpenTagNode`.
pub fn get_attribute_in<'node>(children: &'node [AnyNode], attribute_name: &str) -> Option<&'node HTMLAttributeNode> {
  let lowercase = attribute_name.to_lowercase();

  children.iter().find_map(|child| match child {
    AnyNode::HTMLAttributeNode(attribute) => get_attribute_name(attribute)
      .filter(|name| name.to_lowercase() == lowercase)
      .map(|_| attribute.as_ref()),
    _ => None,
  })
}

const NESTED_ATTRIBUTE_VALUE_PREFIX: &str = "::Herb::Engine.nested_attribute_value(";

/// Whether a tag-helper attribute was written with a `nil` value, which Action
/// View omits from the rendered tag, so the attribute counts as absent.
pub fn is_nil_attribute_value(attribute: &HTMLAttributeNode) -> bool {
  let value = match attribute.value.as_ref() {
    Some(value) if value.children.len() == 1 => value,
    _ => return false,
  };

  let content = match &value.children[0] {
    AnyNode::RubyLiteralNode(literal) => literal.content.trim(),
    _ => return false,
  };

  let content = match content.strip_prefix(NESTED_ATTRIBUTE_VALUE_PREFIX) {
    Some(inner) => match inner.strip_suffix(')') {
      Some(inner) => inner.trim(),
      None => content,
    },
    None => content,
  };

  content == "nil"
}

pub fn has_attribute_in(children: &[AnyNode], attribute_name: &str) -> bool {
  get_attribute_in(children, attribute_name).is_some()
}

pub fn get_attribute<'node>(node: &'node HTMLOpenTagNode, attribute_name: &str) -> Option<&'node HTMLAttributeNode> {
  let lowercase = attribute_name.to_lowercase();
  get_attributes(node)
    .into_iter()
    .find(|attribute| get_attribute_name(attribute).map(|name| name.to_lowercase() == lowercase).unwrap_or(false))
}

pub fn get_attribute_name(attribute: &HTMLAttributeNode) -> Option<String> {
  Some(get_static_attribute_name(attribute)?.to_lowercase())
}

pub fn get_static_attribute_value(attribute: &HTMLAttributeNode) -> Option<String> {
  let value_node = attribute.value.as_ref()?;
  let mut result = String::new();

  for child in &value_node.children {
    match child {
      AnyNode::LiteralNode(literal) => result.push_str(&literal.content),
      _ => return None,
    }
  }

  Some(result)
}

pub fn print_attribute_name(attribute: &HTMLAttributeNode) -> String {
  let name_node = match &attribute.name {
    Some(name_node) => name_node,
    None => return String::new(),
  };

  let mut result = String::new();

  for child in &name_node.children {
    match child {
      AnyNode::LiteralNode(literal) => result.push_str(&literal.content),
      AnyNode::ERBContentNode(erb) => {
        if let Some(ref opening) = erb.tag_opening {
          result.push_str(&opening.value);
        }

        if let Some(ref content) = erb.content {
          result.push_str(&content.value);
        }

        if let Some(ref closing) = erb.tag_closing {
          result.push_str(&closing.value);
        }
      }
      _ => {}
    }
  }

  result
}

// TODO: use IdentityPrinter from herb-printer to print the attribute node
pub fn print_attribute(attribute: &HTMLAttributeNode) -> String {
  let mut result = print_attribute_name(attribute);

  if let Some(ref equals) = attribute.equals {
    result.push_str(&equals.value);
  }

  if let Some(ref value_node) = attribute.value {
    if value_node.quoted {
      result.push_str(value_node.open_quote.as_ref().map(|token| token.value.as_str()).unwrap_or("\""));
    }

    for child in &value_node.children {
      match child {
        AnyNode::LiteralNode(literal) => result.push_str(&literal.content),
        AnyNode::ERBContentNode(erb) => {
          if let Some(ref opening) = erb.tag_opening {
            result.push_str(&opening.value);
          }

          if let Some(ref content) = erb.content {
            result.push_str(&content.value);
          }

          if let Some(ref closing) = erb.tag_closing {
            result.push_str(&closing.value);
          }
        }

        // `action_view_helpers` can parse ERB inside a value into a whole
        // element, so anything else is printed back the way it was written
        other => result.push_str(&herb_printer::IdentityPrinter::print_nodes(std::slice::from_ref(other))),
      }
    }
    if value_node.quoted {
      result.push_str(value_node.close_quote.as_ref().map(|token| token.value.as_str()).unwrap_or("\""));
    }
  }

  result
}

pub fn get_attribute_name_literal_content(attribute: &HTMLAttributeNode) -> Option<String> {
  if let Some(name) = get_attribute_name(attribute) {
    return Some(name.to_string());
  }

  let name_node = attribute.name.as_ref()?;
  let mut result = String::new();
  let mut has_literal = false;

  for child in &name_node.children {
    if let AnyNode::LiteralNode(literal) = child {
      result.push_str(&literal.content);
      has_literal = true;
    }
  }

  if has_literal {
    Some(result)
  } else {
    None
  }
}

pub fn get_combined_attribute_name(attribute: &HTMLAttributeNode) -> Option<String> {
  let name_node = attribute.name.as_ref()?;
  let mut result = String::new();
  let mut has_content = false;

  for child in &name_node.children {
    match child {
      AnyNode::LiteralNode(literal) => {
        result.push_str(&literal.content);
        has_content = true;
      }

      AnyNode::ERBContentNode(_) => {
        has_content = true;
      }
      _ => {}
    }
  }

  if has_content {
    Some(result)
  } else {
    None
  }
}

pub fn is_erb_output_node(node: &ERBContentNode) -> bool {
  node
    .tag_opening
    .as_ref()
    .map(|token| token.value == "<%=" || token.value == "<%==")
    .unwrap_or(false)
}

pub fn has_erb_output(children: &[AnyNode]) -> bool {
  children.iter().any(|child| match child {
    AnyNode::ERBContentNode(erb) => is_erb_output_node(erb),
    _ => false,
  })
}

pub fn is_effectively_static(children: &[AnyNode]) -> bool {
  !has_erb_output(children)
}

pub fn get_validatable_static_content(children: &[AnyNode]) -> Option<String> {
  if has_erb_output(children) {
    return None;
  }

  Some(
    children
      .iter()
      .filter_map(|child| match child {
        AnyNode::LiteralNode(literal) => Some(literal.content.as_str()),
        _ => None,
      })
      .collect(),
  )
}

pub fn get_static_string_from_nodes(children: &[AnyNode]) -> Option<String> {
  if !children.iter().all(|child| matches!(child, AnyNode::LiteralNode(_))) {
    return None;
  }

  Some(
    children
      .iter()
      .filter_map(|child| match child {
        AnyNode::LiteralNode(literal) => Some(literal.content.as_str()),
        _ => None,
      })
      .collect(),
  )
}

pub fn get_static_attribute_name(attribute: &HTMLAttributeNode) -> Option<String> {
  get_static_string_from_nodes(&attribute.name.as_ref()?.children)
}

pub fn print_output_content(children: &[AnyNode]) -> String {
  let mut result = String::new();

  for child in children {
    match child {
      AnyNode::LiteralNode(literal) => result.push_str(&literal.content),

      AnyNode::ERBContentNode(erb) if is_erb_output_node(erb) => {
        if let Some(ref opening) = erb.tag_opening {
          result.push_str(&opening.value);
        }

        if let Some(ref content) = erb.content {
          result.push_str(&content.value);
        }

        if let Some(ref closing) = erb.tag_closing {
          result.push_str(&closing.value);
        }
      }

      // Action View helpers leave interpolation behind as a `RubyLiteralNode`,
      // which prints back as the `#{...}` it came from
      AnyNode::RubyLiteralNode(literal) => {
        result.push('#');
        result.push('{');
        result.push_str(&literal.content);
        result.push('}');
      }

      _ => {}
    }
  }

  result
}

pub fn get_static_body_text(children: &[AnyNode]) -> Option<String> {
  if has_erb_output(children) {
    return None;
  }

  let literals = children.iter().filter_map(|child| match child {
    AnyNode::LiteralNode(literal) => Some(literal.content.as_str()),
    _ => None,
  });

  let texts = children.iter().filter_map(|child| match child {
    AnyNode::HTMLTextNode(text) => Some(text.content.as_str()),
    _ => None,
  });

  Some(literals.chain(texts).collect())
}

pub fn has_dynamic_attribute_value(attribute: &HTMLAttributeNode) -> bool {
  attribute
    .value
    .as_ref()
    .map(|value_node| value_node.children.iter().any(|child| matches!(child, AnyNode::ERBContentNode(_))))
    .unwrap_or(false)
}

pub fn get_attribute_value(attribute: &HTMLAttributeNode) -> Option<String> {
  let value_node = attribute.value.as_ref()?;

  if value_node.children.is_empty() {
    return None;
  }

  let mut result = String::new();

  for child in &value_node.children {
    match child {
      AnyNode::ERBContentNode(erb) => {
        if let Some(ref content) = erb.content {
          result.push_str(erb.tag_opening.as_ref().map(|token| token.value.as_str()).unwrap_or(""));
          result.push_str(&content.value);
          result.push_str(erb.tag_closing.as_ref().map(|token| token.value.as_str()).unwrap_or(""));
        }
      }

      AnyNode::LiteralNode(literal) => result.push_str(&literal.content),

      _ => {}
    }
  }

  Some(result)
}

pub fn get_element_static_attribute_value(element: &HTMLElementNode, attribute_name: &str) -> Option<String> {
  get_static_attribute_value(get_element_attribute(element, attribute_name)?)
}

fn token_list(value: Option<&str>) -> Vec<&str> {
  value.map(|value| value.split_whitespace().collect()).unwrap_or_default()
}

pub fn is_equivalent_attribute(first: &HTMLAttributeNode, second: &HTMLAttributeNode) -> bool {
  let first_name = get_attribute_name(first);

  if first_name != get_attribute_name(second) {
    return false;
  }

  let first_value = get_attribute_value(first);
  let second_value = get_attribute_value(second);

  if let Some(ref name) = first_name {
    if TOKEN_LIST_ATTRIBUTES.contains(&name.as_str()) {
      let mut first_tokens = token_list(first_value.as_deref());
      let mut second_tokens = token_list(second_value.as_deref());

      if first_tokens.len() != second_tokens.len() {
        return false;
      }

      first_tokens.sort_unstable();
      second_tokens.sort_unstable();

      return first_tokens == second_tokens;
    }
  }

  first_value == second_value
}

pub fn is_equivalent_open_tag(first: &HTMLOpenTagNode, second: &HTMLOpenTagNode) -> bool {
  let first_tag_name = first.tag_name.as_ref().map(|token| token.value.as_str());
  let second_tag_name = second.tag_name.as_ref().map(|token| token.value.as_str());

  if first_tag_name != second_tag_name {
    return false;
  }

  let first_attributes = get_attributes(first);
  let second_attributes = get_attributes(second);

  if first_attributes.len() != second_attributes.len() {
    return false;
  }

  first_attributes
    .iter()
    .all(|attribute| second_attributes.iter().any(|other| is_equivalent_attribute(attribute, other)))
}

pub fn is_equivalent_element(first: &HTMLElementNode, second: &HTMLElementNode) -> bool {
  match (get_open_tag(first), get_open_tag(second)) {
    (Some(first_open_tag), Some(second_open_tag)) => is_equivalent_open_tag(first_open_tag, second_open_tag),
    _ => false,
  }
}

pub fn element_has_aria_hidden(element: &HTMLElementNode) -> bool {
  match get_element_attribute(element, "aria-hidden") {
    None => false,
    Some(attribute) => match get_static_attribute_value(attribute) {
      None => true,
      Some(value) => value == "true",
    },
  }
}

pub fn has_aria_hidden(node: &HTMLOpenTagNode) -> bool {
  match get_attribute(node, "aria-hidden") {
    None => false,
    Some(attribute) => match get_static_attribute_value(attribute) {
      None => true,
      Some(value) => value.is_empty() || value == "true",
    },
  }
}

pub fn has_aria_hidden_true(node: &HTMLOpenTagNode) -> bool {
  get_attribute(node, "aria-hidden")
    .and_then(|attribute| get_static_attribute_value(attribute))
    .map(|value| value == "true")
    .unwrap_or(false)
}

pub fn open_tag_location(element: &HTMLElementNode) -> Location {
  match &element.open_tag {
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node)) => node.location.required(),
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(node)) => node.location.required(),
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLConditionalOpenTagNode(node)) => node.location.required(),
    None => element.location.required(),
  }
}

const NON_JS_SCRIPT_TYPES: &[&str] = &["application/json", "application/ld+json", "text/template", "text/html", "text/x-template"];

pub fn is_javascript_tag_element(element: &HTMLElementNode) -> bool {
  let type_attribute = match get_element_attribute(element, "type") {
    Some(attribute) => attribute,
    None => return true,
  };

  match get_static_attribute_value(type_attribute) {
    None => true,
    Some(value) => !NON_JS_SCRIPT_TYPES.contains(&value.to_lowercase().as_str()),
  }
}

const NATIVELY_KEYBOARD_FOCUSABLE_ELEMENTS: &[&str] = &["button", "input", "select", "summary", "textarea"];

const KEYBOARD_DISABLEABLE_ELEMENTS: &[&str] = &["button", "input", "select", "textarea"];

/// `Number.parseInt(value, 10)`, which stops at the first character that is not
/// part of the number rather than rejecting the whole string.
fn parse_leading_integer(value: &str) -> Option<i32> {
  let trimmed = value.trim_start();
  let digits = trimmed.strip_prefix(['+', '-']).unwrap_or(trimmed);
  let length = digits.chars().take_while(|character| character.is_ascii_digit()).count();

  if length == 0 {
    return None;
  }

  let end = trimmed.len() - digits.len() + length;

  trimmed[..end].parse::<i32>().ok()
}

/// Whether an HTML element can be reached through sequential keyboard navigation.
///
/// This deliberately excludes elements with a negative `tabindex`, even though
/// scripts can still focus them, because callers use it to detect keyboard-focus
/// accessibility problems.
fn is_keyboard_focusable(tag_name: &str, attributes: &[&HTMLAttributeNode]) -> bool {
  if KEYBOARD_DISABLEABLE_ELEMENTS.contains(&tag_name) && find_attribute_by_name(attributes, "disabled").is_some() {
    return false;
  }

  if tag_name == "input" {
    let input_type = find_attribute_by_name(attributes, "type").and_then(get_static_attribute_value);

    if input_type.map(|value| value.to_lowercase()).as_deref() == Some("hidden") {
      return false;
    }
  }

  let tabindex_attribute = find_attribute_by_name(attributes, "tabindex");

  let tabindex = tabindex_attribute
    .and_then(get_static_attribute_value)
    .filter(|value| !value.trim().is_empty())
    .and_then(|value| parse_leading_integer(&value));

  if let Some(tabindex) = tabindex {
    return tabindex >= 0;
  }

  if tag_name == "a" {
    return find_attribute_by_name(attributes, "href").is_some();
  }

  NATIVELY_KEYBOARD_FOCUSABLE_ELEMENTS.contains(&tag_name)
}

pub fn is_keyboard_focusable_element(element: &HTMLElementNode) -> bool {
  match get_tag_local_name(element) {
    Some(tag_name) => is_keyboard_focusable(&tag_name, &get_element_attributes(element)),
    None => false,
  }
}

pub fn is_keyboard_focusable_open_tag(open_tag: &HTMLOpenTagNode) -> bool {
  match get_tag_name_from_open_tag(open_tag).map(|name| name.to_lowercase()) {
    Some(tag_name) => is_keyboard_focusable(&tag_name, &get_attributes(open_tag)),
    None => false,
  }
}

/// The literal text of an attribute value, ignoring ERB parts, matching
/// `getStaticAttributeValueContent`.
pub fn get_static_attribute_value_content(attribute: &HTMLAttributeNode) -> Option<String> {
  let value_node = attribute.value.as_ref()?;

  let literals: Vec<String> = value_node
    .children
    .iter()
    .filter_map(|child| match child {
      AnyNode::LiteralNode(literal) => Some(literal.content.clone()),
      _ => None,
    })
    .collect();

  if literals.is_empty() {
    return None;
  }

  Some(literals.join(""))
}

/// The `body`, `children` and `statements` of a node, which is the child set
/// the slot rules walk.
pub fn container_children(node: &AnyNode) -> Vec<AnyNode> {
  match node {
    AnyNode::DocumentNode(node) => node.children.clone(),
    AnyNode::HTMLOpenTagNode(node) => node.children.clone(),
    AnyNode::HTMLCloseTagNode(node) => node.children.clone(),
    AnyNode::HTMLElementNode(node) => node.body.clone(),
    AnyNode::HTMLConditionalElementNode(node) => node.body.clone(),
    AnyNode::HTMLAttributeValueNode(node) => node.children.clone(),
    AnyNode::HTMLAttributeNameNode(node) => node.children.clone(),
    AnyNode::ERBOpenTagNode(node) => node.children.clone(),
    AnyNode::HTMLCommentNode(node) => node.children.clone(),
    AnyNode::HTMLDoctypeNode(node) => node.children.clone(),
    AnyNode::XMLDeclarationNode(node) => node.children.clone(),
    AnyNode::XMLProcessingInstructionNode(node) => node.children.clone(),
    AnyNode::CDATANode(node) => node.children.clone(),
    AnyNode::ERBElseNode(node) => node.statements.clone(),
    AnyNode::ERBIfNode(node) => node.statements.clone(),
    AnyNode::ERBBlockNode(node) => node.body.clone(),
    AnyNode::ERBIterationBlockNode(node) => node.body.clone(),
    AnyNode::ERBWhenNode(node) => node.statements.clone(),
    AnyNode::ERBCaseNode(node) => node.children.clone(),
    AnyNode::ERBCaseMatchNode(node) => node.children.clone(),
    AnyNode::ERBWhileNode(node) => node.statements.clone(),
    AnyNode::ERBUntilNode(node) => node.statements.clone(),
    AnyNode::ERBForNode(node) => node.statements.clone(),
    AnyNode::ERBRescueNode(node) => node.statements.clone(),
    AnyNode::ERBEnsureNode(node) => node.statements.clone(),
    AnyNode::ERBBeginNode(node) => node.statements.clone(),
    AnyNode::ERBUnlessNode(node) => node.statements.clone(),
    AnyNode::ERBRenderNode(node) => node.body.clone(),
    AnyNode::ERBInNode(node) => node.statements.clone(),

    _ => Vec::new(),
  }
}

/// The container children plus the open tag and attribute value, which the
/// slot-name rule walks to find ERB.
pub fn container_children_with_tags(node: &AnyNode) -> Vec<AnyNode> {
  let mut children = container_children(node);

  match node {
    AnyNode::HTMLElementNode(element) => {
      if let Some(open_tag) = element.open_tag.as_ref() {
        children.push(open_tag_as_any(open_tag));
      }
    }

    AnyNode::HTMLAttributeNode(attribute) => {
      if let Some(value) = attribute.value.as_ref() {
        children.push(AnyNode::HTMLAttributeValueNode(value.clone()));
      }
    }

    _ => {}
  }

  children
}

fn open_tag_as_any(open_tag: &ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode) -> AnyNode {
  match open_tag {
    ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node) => AnyNode::HTMLOpenTagNode(node.clone()),
    ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(node) => AnyNode::ERBOpenTagNode(node.clone()),

    ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLConditionalOpenTagNode(node) => AnyNode::HTMLConditionalOpenTagNode(node.clone()),
  }
}

/// Whether an element's open tag carries the named attribute.
pub fn element_has_attribute(element: &HTMLElementNode, attribute_name: &str) -> bool {
  get_open_tag_children(element).iter().any(|child| match child {
    AnyNode::HTMLAttributeNode(attribute) => get_attribute_name(attribute).is_some_and(|name| name.eq_ignore_ascii_case(attribute_name)),

    _ => false,
  })
}
