use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::file_utils::is_partial_file;

use herb::nodes::ERBStrictLocalsNode;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct ActionViewStrictLocalsPartialOnlyRule;

rule_visitor!(ActionViewStrictLocalsPartialOnlyVisitor);

impl Visitor for ActionViewStrictLocalsPartialOnlyVisitor {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    self.add_offense(
      "Only partials should declare strict locals. Use instance variables in a template, or `content_for` in a layout.",
      node.location.required(),
    );
  }
}

impl Rule for ActionViewStrictLocalsPartialOnlyRule {
  fn name(&self) -> &'static str {
    "actionview-strict-locals-partial-only"
  }

  fn frameworks(&self) -> Option<&'static [herb_config::Framework]> {
    Some(&[herb_config::Framework::ActionView])
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.9.3")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewStrictLocalsPartialOnlyRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let is_not_partial = context.file_name.as_deref().map(|file_name| !is_partial_file(file_name)).unwrap_or(false);

    if !is_not_partial {
      return Vec::new();
    }

    let mut visitor = ActionViewStrictLocalsPartialOnlyVisitor::new(<Self as Rule>::name(self));

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
