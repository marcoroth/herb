use crate::rules::html_data::is_boolean_attribute;
use crate::utils::tag_utils::get_static_attribute_name;

use herb::nodes::{AnyNode, HTMLAttributeValueNode};

const OPENING_BRACKETS: &[char] = &['(', '[', '{'];
const CLOSING_BRACKETS: &[char] = &[')', ']', '}'];

pub struct SerializedAttributes {
  pub attributes: String,
  pub href: Option<String>,
}

/// Whether the name is usable as a Ruby label, matching `/^[a-z_][a-z0-9_]*$/`.
fn is_ruby_label(name: &str) -> bool {
  let mut characters = name.chars();

  let first = match characters.next() {
    Some(first) => first,
    None => return false,
  };

  if !(first.is_ascii_lowercase() || first == '_') {
    return false;
  }

  characters.all(|character| character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_')
}

/// Whether the text holds an HTML entity reference, which cannot be moved into
/// a Ruby string unchanged.
fn has_entity_reference(content: &str) -> bool {
  let bytes: Vec<char> = content.chars().collect();

  for (index, character) in bytes.iter().enumerate() {
    if *character != '&' {
      continue;
    }

    let rest = &bytes[index + 1..];

    let (digits, radix): (&[char], u32) = match rest.first() {
      Some('#') => match rest.get(1) {
        Some('x') | Some('X') => (&rest[2..], 16),
        _ => (&rest[1..], 10),
      },

      Some(character) if character.is_ascii_alphabetic() => (rest, 0),
      _ => continue,
    };

    let mut length = 0;

    for character in digits {
      let valid = match radix {
        16 => character.is_ascii_hexdigit(),
        10 => character.is_ascii_digit(),
        _ => character.is_ascii_alphanumeric(),
      };

      if !valid {
        break;
      }

      length += 1;
    }

    if length > 0 && digits.get(length) == Some(&';') {
      return true;
    }
  }

  false
}

fn has_top_level_whitespace(expression: &str) -> bool {
  let mut depth: i32 = 0;
  let mut quote: Option<char> = None;
  let mut characters = expression.chars();

  while let Some(character) = characters.next() {
    if let Some(open_quote) = quote {
      if character == '\\' {
        characters.next();
      } else if character == open_quote {
        quote = None;
      }

      continue;
    }

    if character == '"' || character == '\'' {
      quote = Some(character);
    } else if OPENING_BRACKETS.contains(&character) {
      depth += 1;
    } else if CLOSING_BRACKETS.contains(&character) {
      depth -= 1;
    } else if depth == 0 && character.is_whitespace() {
      return true;
    }
  }

  false
}

fn escape_for_double_quoted_string(content: &str) -> String {
  let mut escaped = String::with_capacity(content.len());
  let mut characters = content.chars().peekable();

  while let Some(character) = characters.next() {
    match character {
      '\\' => escaped.push_str("\\\\"),
      '"' => escaped.push_str("\\\""),

      '#' if matches!(characters.peek(), Some('{') | Some('@') | Some('$')) => escaped.push_str("\\#"),

      _ => escaped.push(character),
    }
  }

  escaped
}

fn is_erb_output(node: &AnyNode) -> bool {
  match node {
    AnyNode::ERBContentNode(erb) => erb.tag_opening.as_ref().is_some_and(|token| token.value == "<%=" || token.value == "<%=="),

    _ => false,
  }
}

fn serialize_expression(node: &AnyNode) -> Option<String> {
  if !is_erb_output(node) {
    return None;
  }

  let expression = match node {
    AnyNode::ERBContentNode(erb) => erb.content.as_ref().map(|token| token.value.trim().to_string())?,
    _ => return None,
  };

  if expression.is_empty() {
    None
  } else {
    Some(expression)
  }
}

fn serialize_attribute_value(value: &HTMLAttributeValueNode) -> Option<String> {
  let children = &value.children;

  if children.len() == 1 && matches!(children[0], AnyNode::ERBContentNode(_)) {
    let expression = serialize_expression(&children[0])?;

    return Some(if has_top_level_whitespace(&expression) {
      format!("({expression})")
    } else {
      expression
    });
  }

  let mut parts = String::new();

  for child in children {
    if let AnyNode::LiteralNode(literal) = child {
      if has_entity_reference(&literal.content) {
        return None;
      }

      parts.push_str(&escape_for_double_quoted_string(&literal.content));

      continue;
    }

    let expression = serialize_expression(child)?;

    parts.push_str(&format!("#{{{expression}}}"));
  }

  Some(format!("\"{parts}\""))
}

/// Mirrors the rewriter's `serializeTagHelperAttributes`, turning an open tag's
/// attributes into the option list an Action View tag helper takes.
pub fn serialize_tag_helper_attributes(children: &[&AnyNode], extract_href: bool) -> Option<SerializedAttributes> {
  let mut regular: Vec<String> = Vec::new();
  let mut prefixed: Vec<(String, Vec<String>)> = Vec::new();
  let mut seen: Vec<String> = Vec::new();
  let mut href: Option<String> = None;

  for child in children {
    let attribute = match child {
      AnyNode::HTMLAttributeNode(attribute) => attribute,
      _ => return None,
    };

    let name = get_static_attribute_name(attribute)?.to_lowercase();

    if name.is_empty() || seen.contains(&name) {
      return None;
    }

    seen.push(name.clone());

    if attribute.value.is_none() && !is_boolean_attribute(&name) {
      return None;
    }

    let value = match attribute.value.as_ref() {
      Some(value) => serialize_attribute_value(value)?,
      None => "true".to_string(),
    };

    if value.is_empty() {
      return None;
    }

    if extract_href && name == "href" {
      href = Some(value);

      continue;
    }

    let prefix = ["data", "aria"]
      .into_iter()
      .find(|prefix| name.starts_with(prefix) && name.len() > prefix.len() + 1 && name.as_bytes()[prefix.len()] == b'-');

    match prefix {
      Some(prefix) => {
        let key = name[prefix.len() + 1..].replace('-', "_");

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
  })
}
