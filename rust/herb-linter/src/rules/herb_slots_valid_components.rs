use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::built_in_components::{component_attribute, component_definition, is_built_in_component, is_component_tag_name, is_deferred_component};
use crate::utils::derived_state::slots_directive_mode_of;
use crate::utils::tag_utils::{get_attribute_name, get_open_tag_children, get_static_attribute_value_content, get_tag_name_from_element, has_erb_output};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbSlotsValidComponentsRule;

fn is_whole_number(value: &str) -> bool {
  !value.is_empty() && value.chars().all(|character| character.is_ascii_digit())
}

/// The component a node names, when it is spelled like one.
fn component_name(node: &AnyNode) -> Option<String> {
  let element = match node {
    AnyNode::HTMLElementNode(element) => element,
    _ => return None,
  };

  let name = get_tag_name_from_element(element)?.to_string();

  if !is_component_tag_name(&name) {
    return None;
  }

  Some(name)
}

struct SlotsDirectiveChecker {
  declares_slots: bool,
}

impl Visitor for SlotsDirectiveChecker {
  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    if slots_directive_mode_of(&content).is_some() {
      self.declares_slots = true;
    }
  }
}

struct SlotsValidComponentsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: Vec<Option<String>>,
  iteration_depth: usize,
}

impl SlotsValidComponentsVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn add_warning(&mut self, message: String, location: herb::Location) {
    self
      .offenses
      .push(UnboundOffense::with_severity(self.rule_name, message, location, Severity::Warning));
  }

  fn parent_component(&self) -> Option<String> {
    self.element_stack.last().cloned().flatten()
  }

  fn attributes_of(node: &HTMLElementNode) -> Vec<HTMLAttributeNode> {
    get_open_tag_children(node)
      .iter()
      .filter_map(|child| match child {
        AnyNode::HTMLAttributeNode(attribute) => Some(attribute.as_ref().clone()),
        _ => None,
      })
      .collect()
  }

  fn check_component(&mut self, node: &HTMLElementNode, name: &str) {
    if !is_built_in_component(name) {
      self.add_offense(format!("`<{name}>` is not a component Herb knows."), node.location.required());

      return;
    }

    if name == "Fallback" {
      self.check_fallback(node);

      return;
    }

    self.check_attributes(node, name);
    self.check_fallbacks(node, name);

    if name == "Fragment" && self.parent_component().as_deref() == Some("Fallback") {
      self.add_offense(
        "A `<Fragment>` sits inside a `<Fallback>`, which renders once and stays static, so nothing inside it can stay live.".to_string(),
        node.location.required(),
      );
    }

    if is_deferred_component(name) && self.iteration_depth > 0 {
      self.add_offense(
        format!("A `<{name}>` sits inside a collection, and a deferred block cannot stand per item yet."),
        node.location.required(),
      );
    }
  }

  fn check_fallback(&mut self, node: &HTMLElementNode) {
    let inside = self.parent_component();

    if inside.is_none() || inside.as_deref() == Some("Fallback") {
      self.add_offense(
        "`<Fallback>` sits outside a `<Fragment>`, so there is nothing for it to stand in for.".to_string(),
        node.location.required(),
      );
    }

    if node.open_tag.is_some() && !Self::attributes_of(node).is_empty() {
      self.add_offense("`<Fallback>` takes no attributes yet.".to_string(), node.location.required());
    }
  }

  fn check_attributes(&mut self, node: &HTMLElementNode, name: &str) {
    let definition = match component_definition(name) {
      Some(definition) => definition,
      None => return,
    };

    let allowed: Vec<&str> = definition.attributes.iter().map(|attribute| attribute.name).collect();
    let attributes = Self::attributes_of(node);

    let unknown = attributes.iter().any(|attribute| {
      let attribute_name = get_attribute_name(attribute).unwrap_or_default();

      !allowed.contains(&attribute_name.as_str())
    });

    if unknown {
      let listed = allowed.iter().map(|attribute| format!("`{attribute}`")).collect::<Vec<String>>().join(" and ");

      self.add_offense(format!("`<{name}>` only takes {listed}."), node.location.required());
    }

    for attribute in &attributes {
      let attribute_name = match get_attribute_name(attribute) {
        Some(attribute_name) if allowed.contains(&attribute_name.as_str()) => attribute_name,
        _ => continue,
      };

      let children = attribute.value.as_ref().map(|value| value.children.clone()).unwrap_or_default();

      if has_erb_output(&children) {
        continue;
      }

      let value = get_static_attribute_value_content(attribute).unwrap_or_default();

      let takes_milliseconds = component_attribute(name, &attribute_name).is_some_and(|attribute| attribute.kind == "milliseconds");

      if takes_milliseconds && !is_whole_number(value.trim()) {
        self.add_offense(
          format!("`{attribute_name}` on a `<{name}>` takes a whole number of milliseconds."),
          attribute.location.required(),
        );
      }

      let names_no_state = value
        .split(|character: char| character == ',' || character.is_whitespace())
        .all(|state| state.is_empty());

      if name == "Fragment" && attribute_name == "on" && names_no_state {
        self.add_offense(
          "`on` names the states that mask this `<Fragment>`, and it names none.".to_string(),
          attribute.location.required(),
        );
      }
    }
  }

  fn check_fallbacks(&mut self, node: &HTMLElementNode, name: &str) {
    let fallbacks = node.body.iter().filter(|child| component_name(child).as_deref() == Some("Fallback")).count();

    if fallbacks > 1 {
      self.add_offense(
        format!("A `<{name}>` holds {fallbacks} `<Fallback>` elements, and it can only stand one in."),
        node.location.required(),
      );
    }

    if name == "Fragment" && fallbacks == 0 {
      self.add_warning(
        "`<Fragment>` holds no `<Fallback>`, so it wraps nothing and compiles away.".to_string(),
        node.location.required(),
      );
    }
  }
}

impl Visitor for SlotsValidComponentsVisitor {
  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    self.iteration_depth += 1;
    self.walk_erb_iteration_block_node(node);
    self.iteration_depth -= 1;
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let name = component_name(&AnyNode::HTMLElementNode(Box::new(node.clone())));

    match name {
      Some(name) => {
        self.check_component(node, &name);

        self.element_stack.push(Some(name));
        self.walk_html_element_node(node);
        self.element_stack.pop();
      }

      None => {
        self.element_stack.push(None);
        self.walk_html_element_node(node);
        self.element_stack.pop();
      }
    }
  }
}

impl Rule for HerbSlotsValidComponentsRule {
  fn name(&self) -> &'static str {
    "herb-slots-valid-components"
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

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      iteration_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbSlotsValidComponentsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut directive = SlotsDirectiveChecker { declares_slots: false };

    directive.visit_document_node(&result.value);

    if !directive.declares_slots {
      return Vec::new();
    }

    let mut visitor = SlotsValidComponentsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: Vec::new(),
      iteration_depth: 0,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
