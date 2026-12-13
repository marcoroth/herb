use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::state_scopes::block_scope;
use crate::utils::tag_utils::{
  container_children_with_tags, get_attribute_name, get_open_tag_children, get_static_attribute_value_content, get_tag_local_name, has_erb_output,
};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbValidSlotNamesRule;

const NAME_ATTRIBUTE: &str = "data-herb-name";

type Scope = Option<(usize, usize)>;
type Identity = (u32, u32, u32, u32);

fn identity(location: &herb::Location) -> Identity {
  (location.start.line, location.start.column, location.end.line, location.end.column)
}

struct NamedElement {
  attribute_location: herb::Location,
  element: HTMLElementNode,
  tag: Option<String>,
  name: String,
  scope: Scope,
}

fn attribute_value_children(attribute: &HTMLAttributeNode) -> Vec<AnyNode> {
  attribute.value.as_ref().map(|value| value.children.clone()).unwrap_or_default()
}

fn contains_element(outer: &HTMLElementNode, inner: &HTMLElementNode) -> bool {
  if identity(outer.location.required_ref()) == identity(inner.location.required_ref()) {
    return false;
  }

  let target = identity(inner.location.required_ref());

  outer.body.iter().any(|child| contains_element_node(child, target))
}

fn contains_element_node(node: &AnyNode, target: Identity) -> bool {
  if identity(node.location().required_ref()) == target {
    return true;
  }

  container_children_with_tags(node).iter().any(|child| contains_element_node(child, target))
}

/// Whether the node holds ERB anywhere outside the excluded element, which
/// would mean the two elements do not hold the same slot.
fn contains_erb_outside(node: &AnyNode, excluded: Identity) -> bool {
  if identity(node.location().required_ref()) == excluded {
    return false;
  }

  if node.node_type().starts_with("AST_ERB_") {
    return true;
  }

  container_children_with_tags(node).iter().any(|child| contains_erb_outside(child, excluded))
}

fn contains_dynamic_content(element: &HTMLElementNode) -> bool {
  if element.body.iter().any(contains_erb) {
    return true;
  }

  container_children_with_tags(&AnyNode::HTMLElementNode(Box::new(element.clone())))
    .iter()
    .filter(|child| !matches!(child, AnyNode::HTMLElementNode(_)))
    .any(contains_erb)
}

fn contains_erb(node: &AnyNode) -> bool {
  if node.node_type().starts_with("AST_ERB_") {
    return true;
  }

  container_children_with_tags(node).iter().any(contains_erb)
}

struct ValidSlotNamesVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  named: Vec<NamedElement>,
  attribute_slots: Vec<(Scope, String)>,
  stack: Vec<Scope>,
}

impl ValidSlotNamesVisitor {
  fn record_named(&mut self, element: &HTMLElementNode, attribute: &HTMLAttributeNode) {
    let tag = get_tag_local_name(element);
    let dynamic = has_erb_output(&attribute_value_children(attribute));

    let value = if dynamic {
      None
    } else {
      Some(
        get_static_attribute_value_content(attribute)
          .map(|value| value.trim().to_string())
          .unwrap_or_default(),
      )
    };

    let value = match value {
      Some(value) if !value.is_empty() => value,

      _ => {
        let tag = tag.unwrap_or_default();

        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "`{NAME_ATTRIBUTE}` on `<{tag}>` must be a static, non-empty value. Write the name out, since a slot name is an address client code resolves and cannot be computed."
          ),
          attribute.location.required(),
        ));

        return;
      }
    };

    self.named.push(NamedElement {
      attribute_location: attribute.location.required(),
      element: element.clone(),
      tag,
      name: value,
      scope: self.stack.last().copied().flatten(),
    });
  }

  fn report(&mut self) {
    let mut taken: Vec<(Scope, String)> = Vec::new();
    let mut offenses = Vec::new();

    for (index, named) in self.named.iter().enumerate() {
      if taken.iter().any(|(scope, name)| *scope == named.scope && *name == named.name) {
        offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "Two slots in the same scope are both named `{}`. Rename one of them, since `{}` has to resolve to a single slot.",
            named.name, named.name
          ),
          named.attribute_location.clone(),
        ));

        continue;
      }

      let collides = self.attribute_slots.iter().any(|(scope, name)| *scope == named.scope && *name == named.name);

      if collides {
        offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "The name `{}` collides with the `{}` attribute slot in the same scope. Pick another name, since the attribute is already addressable as `{}`.",
            named.name, named.name, named.name
          ),
          named.attribute_location.clone(),
        ));

        continue;
      }

      if !contains_dynamic_content(&named.element) {
        let tag = named.tag.clone().unwrap_or_default();

        offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "`{NAME_ATTRIBUTE}=\"{}\"` on `<{tag}>` names no slot, because the element holds nothing dynamic. Remove the name, or move it onto the element that renders the value.",
            named.name
          ),
          named.attribute_location.clone(),
        ));

        continue;
      }

      let inner = identity(named.element.location.required_ref());

      let outer = self.named.iter().enumerate().find(|(other, candidate)| {
        *other != index
          && contains_element(&candidate.element, &named.element)
          && !contains_erb_outside(&AnyNode::HTMLElementNode(Box::new(candidate.element.clone())), inner)
      });

      if let Some((_, outer)) = outer {
        offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "`{NAME_ATTRIBUTE}=\"{}\"` claims the slot already named `{}`. Keep one name or wrap what each should address, since both elements hold the same slot.",
            named.name, outer.name
          ),
          named.attribute_location.clone(),
        ));

        continue;
      }

      taken.push((named.scope, named.name.clone()));
    }

    self.offenses.extend(offenses);
  }
}

impl Visitor for ValidSlotNamesVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    for child in get_open_tag_children(node).to_vec() {
      let attribute = match &child {
        AnyNode::HTMLAttributeNode(attribute) => attribute.as_ref(),
        _ => continue,
      };

      let attribute_name = match get_attribute_name(attribute) {
        Some(name) if !name.is_empty() => name,
        _ => continue,
      };

      if attribute_name == NAME_ATTRIBUTE {
        self.record_named(node, attribute);

        continue;
      }

      if has_erb_output(&attribute_value_children(attribute)) {
        let scope = self.stack.last().copied().flatten();

        if !self.attribute_slots.iter().any(|(seen, name)| *seen == scope && *name == attribute_name) {
          self.attribute_slots.push((scope, attribute_name));
        }
      }
    }

    self.walk_html_element_node(node);
  }
}

impl Rule for HerbValidSlotNamesRule {
  fn name(&self) -> &'static str {
    "herb-valid-slot-names"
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

impl ParserRule for HerbValidSlotNamesRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = ValidSlotNamesVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      named: Vec::new(),
      attribute_slots: Vec::new(),
      stack: vec![None],
    };

    visitor.visit_document_node(&result.value);
    visitor.report();

    visitor.offenses
  }
}
