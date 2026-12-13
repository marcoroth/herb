use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::slots_directive_mode_of;

use herb::nodes::ERBCommentNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbSlotsSingleDirectiveRule;

struct SlotsSingleDirectiveVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  directives: Vec<(herb::Location, &'static str)>,
}

impl SlotsSingleDirectiveVisitor {
  fn report_duplicates(&mut self) {
    let (first_location, first_mode) = match self.directives.first() {
      Some(first) if self.directives.len() > 1 => first.clone(),
      _ => return,
    };

    let line = first_location.start.line;
    let duplicates: Vec<herb::Location> = self.directives[1..].iter().map(|(location, _)| location.clone()).collect();

    for location in duplicates {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "This template already declares `herb:slots {first_mode}` on line {line}, and the engine reads only the first directive, so this one does nothing. Remove it, and put the mode the template should use on the first directive."
        ),
        location,
      ));
    }
  }
}

impl Visitor for SlotsSingleDirectiveVisitor {
  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    if let Some(mode) = slots_directive_mode_of(&content) {
      self.directives.push((node.location.required(), mode));
    }

    self.walk_erb_comment_node(node);
  }
}

impl Rule for HerbSlotsSingleDirectiveRule {
  fn name(&self) -> &'static str {
    "herb-slots-single-directive"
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

impl ParserRule for HerbSlotsSingleDirectiveRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = SlotsSingleDirectiveVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      directives: Vec::new(),
    };

    visitor.visit_document_node(&result.value);
    visitor.report_duplicates();

    visitor.offenses
  }
}
