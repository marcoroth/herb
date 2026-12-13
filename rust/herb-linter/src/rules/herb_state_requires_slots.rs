use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::{is_state_directive_content, slots_directive_mode_of};

use herb::nodes::ERBCommentNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateRequiresSlotsRule;

struct StateRequiresSlotsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  first_directive: Option<herb::Location>,
  declares_slots: bool,
}

impl StateRequiresSlotsVisitor {
  fn report_missing_slots(&mut self) {
    let location = match self.first_directive.clone() {
      Some(location) if !self.declares_slots => location,
      _ => return,
    };

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      "`herb:state` declares client-owned state, but this template never opts into slots, so the states compile to nothing. Add `<%# herb:slots client %>` to park branch markup up front, or `<%# herb:slots server %>` to fetch it on demand.",
      location,
    ));
  }
}

impl Visitor for StateRequiresSlotsVisitor {
  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    if is_state_directive_content(&content) && self.first_directive.is_none() {
      self.first_directive = Some(node.location.required());
    }

    if slots_directive_mode_of(&content).is_some() {
      self.declares_slots = true;
    }

    self.walk_erb_comment_node(node);
  }
}

impl Rule for HerbStateRequiresSlotsRule {
  fn name(&self) -> &'static str {
    "herb-state-requires-slots"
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

impl ParserRule for HerbStateRequiresSlotsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = StateRequiresSlotsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      first_directive: None,
      declares_slots: false,
    };

    visitor.visit_document_node(&result.value);
    visitor.report_missing_slots();

    visitor.offenses
  }
}
