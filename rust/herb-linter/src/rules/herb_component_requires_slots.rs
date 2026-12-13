use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::is_known_html_element;
use crate::utils::derived_state::slots_directive_mode_of;
use crate::utils::tag_utils::get_tag_name_from_open_tag;

use herb::nodes::{ERBCommentNode, HTMLOpenTagNode, XMLDeclarationNode};
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbComponentRequiresSlotsRule;

struct ComponentRequiresSlotsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  declares_slots: bool,
  xml: bool,
  components: Vec<(String, herb::Location)>,
}

impl ComponentRequiresSlotsVisitor {
  fn report_outside_slots(&mut self) {
    if self.declares_slots || self.xml {
      return;
    }

    let components = self.components.clone();

    for (name, location) in components {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "`<{name}>` is written like a component, but this template never opts into slots, so the browser renders it as a literal unknown element. Add `<%# herb:slots client %>` to compile it, or lowercase the tag if it is meant as plain HTML."
        ),
        location,
      ));
    }
  }
}

impl Visitor for ComponentRequiresSlotsVisitor {
  fn visit_xml_declaration_node(&mut self, _node: &XMLDeclarationNode) {
    self.xml = true;
  }

  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    if slots_directive_mode_of(&content).is_some() {
      self.declares_slots = true;
    }
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    if let Some(name) = get_tag_name_from_open_tag(node).map(|name| name.to_string()) {
      let pascal_case = name.chars().next().is_some_and(|first| first.is_ascii_uppercase());

      if pascal_case && !is_known_html_element(&name.to_lowercase()) {
        self.components.push((name, node.location.required()));
      }
    }

    self.walk_html_open_tag_node(node);
  }
}

impl Rule for HerbComponentRequiresSlotsRule {
  fn name(&self) -> &'static str {
    "herb-component-requires-slots"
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

impl ParserRule for HerbComponentRequiresSlotsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    if context.file_name.as_ref().is_some_and(|name| name.ends_with(".xml.erb")) {
      return Vec::new();
    }

    let mut visitor = ComponentRequiresSlotsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      declares_slots: false,
      xml: false,
      components: Vec::new(),
    };

    visitor.visit_document_node(&result.value);
    visitor.report_outside_slots();

    visitor.offenses
  }
}
