use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::herb_attributes::{INTO_ATTRIBUTE, NAME_ATTRIBUTE};
use crate::utils::tag_utils::{container_children, get_attribute_name, get_open_tag_children, get_static_attribute_value_content, has_erb_output};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbIntoRequiresCollectionRule;

struct IntoTarget {
  location: herb::Location,
  /// The static value, or `None` when ERB output produces it.
  value: Option<String>,
}

/// Whether the comment opens a `herb:key` directive with a key after it,
/// matching `/^\s*herb:key\s+\S/`.
fn is_key_directive(content: &str) -> bool {
  let rest = match content.trim_start().strip_prefix("herb:key") {
    Some(rest) => rest,
    None => return false,
  };

  let trimmed = rest.trim_start();

  rest.len() != trimmed.len() && !trimmed.is_empty()
}

fn attribute_value_children(attribute: &HTMLAttributeNode) -> Vec<AnyNode> {
  attribute.value.as_ref().map(|value| value.children.clone()).unwrap_or_default()
}

fn holds_keyed_loop(element: &HTMLElementNode) -> bool {
  element.body.iter().any(contains_keyed_block)
}

fn contains_keyed_block(node: &AnyNode) -> bool {
  let children = container_children(node);

  if matches!(node, AnyNode::ERBBlockNode(_)) && keyed_body(&children) {
    return true;
  }

  children.iter().any(contains_keyed_block)
}

fn keyed_body(children: &[AnyNode]) -> bool {
  let keyed_comment = children.iter().any(|child| match child {
    AnyNode::ERBCommentNode(comment) => {
      let content = comment.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

      is_key_directive(&content)
    }

    _ => false,
  });

  if keyed_comment {
    return true;
  }

  let elements: Vec<&AnyNode> = children.iter().filter(|child| matches!(child, AnyNode::HTMLElementNode(_))).collect();

  elements.len() == 1 && keys_items(elements[0])
}

/// Whether the element identifies its items, which a send needs so the client
/// can place one.
fn keys_items(node: &AnyNode) -> bool {
  let element = match node {
    AnyNode::HTMLElementNode(element) => element,
    _ => return false,
  };

  get_open_tag_children(element).iter().any(|child| match child {
    AnyNode::HTMLAttributeNode(attribute) => {
      let name = get_attribute_name(attribute).unwrap_or_default();

      (name == "id" || name == "herb-key") && has_erb_output(&attribute_value_children(attribute))
    }

    _ => false,
  })
}

struct IntoRequiresCollectionVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  targets: Vec<IntoTarget>,
  collections: Vec<String>,
  named: Vec<String>,
}

impl IntoRequiresCollectionVisitor {
  fn report(&mut self) {
    let mut offenses = Vec::new();

    for target in &self.targets {
      let value = match target.value.as_ref() {
        Some(value) if !value.is_empty() => value,

        _ => {
          offenses.push(UnboundOffense::new(
            self.rule_name,
            format!(
              "`{INTO_ATTRIBUTE}` must be a static, non-empty value. Write the collection's name out, since a send target is an address client code resolves."
            ),
            target.location.clone(),
          ));

          continue;
        }
      };

      if self.collections.contains(value) {
        continue;
      }

      if self.named.contains(value) {
        offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "`{INTO_ATTRIBUTE}=\"{value}\"` names a slot that is not a keyed collection. A send inserts an item, so name the element around a keyed loop."
          ),
          target.location.clone(),
        ));

        continue;
      }

      let listing = if self.collections.is_empty() {
        String::new()
      } else {
        format!(
          " Collections in this template: {}.",
          self.collections.iter().map(|name| format!("`{name}`")).collect::<Vec<String>>().join(", ")
        )
      };

      offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "`{INTO_ATTRIBUTE}=\"{value}\"` names nothing in this template. Name a keyed collection with `{NAME_ATTRIBUTE}` on the element around the loop.{listing}"
        ),
        target.location.clone(),
      ));
    }

    self.offenses.extend(offenses);
  }
}

impl Visitor for IntoRequiresCollectionVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    for child in get_open_tag_children(node).to_vec() {
      let attribute = match &child {
        AnyNode::HTMLAttributeNode(attribute) => attribute.as_ref(),
        _ => continue,
      };

      let attribute_name = get_attribute_name(attribute).unwrap_or_default();

      if attribute_name == INTO_ATTRIBUTE {
        let dynamic = has_erb_output(&attribute_value_children(attribute));

        self.targets.push(IntoTarget {
          location: attribute.location.required(),
          value: if dynamic {
            None
          } else {
            Some(
              get_static_attribute_value_content(attribute)
                .map(|value| value.trim().to_string())
                .unwrap_or_default(),
            )
          },
        });
      }

      if attribute_name == NAME_ATTRIBUTE {
        let name = get_static_attribute_value_content(attribute).map(|value| value.trim().to_string());

        if let Some(name) = name.filter(|name| !name.is_empty()) {
          if !self.named.contains(&name) {
            self.named.push(name.clone());
          }

          if holds_keyed_loop(node) && !self.collections.contains(&name) {
            self.collections.push(name);
          }
        }
      }
    }

    self.walk_html_element_node(node);
  }
}

impl Rule for HerbIntoRequiresCollectionRule {
  fn name(&self) -> &'static str {
    "herb-into-requires-collection"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }
}

impl ParserRule for HerbIntoRequiresCollectionRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = IntoRequiresCollectionVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      targets: Vec::new(),
      collections: Vec::new(),
      named: Vec::new(),
    };

    visitor.visit_document_node(&result.value);
    visitor.report();

    visitor.offenses
  }
}
