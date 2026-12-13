use crate::location::RequiredLocation;
use crate::utils::attribute_visitor::{classify_attribute, AttributeKind};
use crate::utils::tag_utils::get_attributes;

use herb::nodes::{AnyNode, HTMLAttributeNode, HTMLOpenTagNode};
use herb::{Location, Visitor};
use herb_printer::IdentityPrinter;

rule_visitor!(HTMLAttributeNameValidCharactersVisitor);
define_parser_rule!(HTMLAttributeNameValidCharactersRule, "html-attribute-name-valid-characters", Warning, HTMLAttributeNameValidCharactersVisitor,
  introduced_in: "0.11.0", default_enabled_in: "0.11.0"
);

fn is_letter(character: char) -> bool {
  character.is_ascii_lowercase() || character.is_ascii_uppercase()
}

fn is_name_character(character: char) -> bool {
  is_letter(character) || character.is_ascii_digit() || character == '-' || character == '_'
}

/// The characters that are not valid in an attribute name, keeping a single
/// namespace colon that sits between two name characters.
fn invalid_characters_in(name: &str, allow_namespace_colon: bool) -> Vec<char> {
  let characters: Vec<char> = name.chars().collect();
  let namespace_colon_index = characters.iter().position(|character| *character == ':');
  let mut invalid: Vec<char> = Vec::new();

  for (index, character) in characters.iter().enumerate() {
    if is_name_character(*character) {
      continue;
    }

    if *character == ':' && allow_namespace_colon && Some(index) == namespace_colon_index && index > 0 && index < characters.len() - 1 {
      continue;
    }

    if !invalid.contains(character) {
      invalid.push(*character);
    }
  }

  invalid
}

fn format_character_list(characters: &[char]) -> String {
  let quoted: Vec<String> = characters.iter().map(|character| format!("`{character}`")).collect();

  match quoted.len() {
    1 => quoted[0].clone(),
    _ => format!("{} and {}", quoted[..quoted.len() - 1].join(", "), quoted[quoted.len() - 1]),
  }
}

fn attribute_name_location(attribute: &HTMLAttributeNode) -> Location {
  match attribute.name.as_ref() {
    Some(name) => name.location.required(),
    None => attribute.location.required(),
  }
}

impl HTMLAttributeNameValidCharactersVisitor {
  fn report_invalid_characters(&mut self, name: &str, invalid: &[char], attribute: &HTMLAttributeNode) {
    let verb = if invalid.len() == 1 { "is" } else { "are" };

    self.add_offense(
      format!(
        "Attribute name `{name}` contains {}, which {verb} not valid in an HTML attribute name. Use letters, digits, and hyphens.",
        format_character_list(invalid)
      ),
      attribute_name_location(attribute),
    );
  }

  fn check_static_name(&mut self, name: &str, attribute: &HTMLAttributeNode) {
    if name.is_empty() {
      return;
    }

    let invalid = invalid_characters_in(name, true);

    if !invalid.is_empty() {
      self.report_invalid_characters(name, &invalid, attribute);

      return;
    }

    let first = name.chars().next().unwrap_or_default();

    if !is_letter(first) && first != '_' {
      self.add_offense(format!("Attribute name `{name}` must start with a letter."), attribute_name_location(attribute));
    }
  }

  fn check_dynamic_name(&mut self, name_nodes: &[AnyNode], attribute: &HTMLAttributeNode) {
    let mut invalid: Vec<char> = Vec::new();

    for node in name_nodes {
      if let AnyNode::LiteralNode(literal) = node {
        for character in invalid_characters_in(&literal.content, true) {
          if !invalid.contains(&character) {
            invalid.push(character);
          }
        }
      }
    }

    if invalid.is_empty() {
      return;
    }

    let printed = match attribute.name.as_ref() {
      Some(name) => IdentityPrinter::print_nodes(&[AnyNode::HTMLAttributeNameNode(name.clone())]),
      None => String::new(),
    };

    self.report_invalid_characters(&printed, &invalid, attribute);
  }
}

impl Visitor for HTMLAttributeNameValidCharactersVisitor {
  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    for attribute in get_attributes(node) {
      match classify_attribute(attribute) {
        Some(AttributeKind::StaticNameStaticValue { original_attribute_name, .. })
        | Some(AttributeKind::StaticNameDynamicValue { original_attribute_name, .. }) => self.check_static_name(&original_attribute_name.clone(), attribute),

        Some(AttributeKind::DynamicNameStaticValue { name_nodes, .. }) | Some(AttributeKind::DynamicNameDynamicValue { name_nodes, .. }) => {
          let nodes = name_nodes.to_vec();

          self.check_dynamic_name(&nodes, attribute)
        }

        None => {}
      }
    }

    self.walk_html_open_tag_node(node);
  }
}
