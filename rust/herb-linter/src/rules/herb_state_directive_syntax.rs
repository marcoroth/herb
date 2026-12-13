use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};

use herb::errors::AnyError;
use herb::nodes::HerbStateDirectiveNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

const CANONICAL_TAG_OPENING: &str = "<%#";
const CANONICAL_TAG_CLOSING: &str = "%>";

pub struct HerbStateDirectiveSyntaxRule;

/// The content between the canonical delimiters, or `None` when the expected
/// spelling the parser reports is not a well-formed ERB comment.
fn content_of(expected: &str) -> Option<&str> {
  expected
    .strip_prefix(CANONICAL_TAG_OPENING)
    .and_then(|rest| rest.strip_suffix(CANONICAL_TAG_CLOSING))
}

fn non_canonical_error(node: &HerbStateDirectiveNode) -> Option<(&str, &herb::Location)> {
  node.errors.iter().find_map(|error| match error {
    AnyError::HerbStateNonCanonicalDirectiveError(error) => Some((error.expected.as_str(), &error.location)),
    _ => None,
  })
}

struct StateDirectiveSyntaxVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
}

impl Visitor for StateDirectiveSyntaxVisitor {
  fn visit_herb_state_directive_node(&mut self, node: &HerbStateDirectiveNode) {
    if let Some((expected, location)) = non_canonical_error(node) {
      if content_of(expected).is_some() {
        self.offenses.push(
          UnboundOffense::new(
            self.rule_name,
            format!(
              "The `herb:state` directive has to be spelled `{expected}`. Write it on one line as `<%# herb:state (...) %>`, with a single space in each gap, so the states it declares are read the same way everywhere."
            ),
            location.clone(),
          )
          .not_autofixable(),
        );
      }
    }

    self.walk_herb_state_directive_node(node);
  }
}

impl Rule for HerbStateDirectiveSyntaxRule {
  fn name(&self) -> &'static str {
    "herb-state-directive-syntax"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn consumes_parser_errors(&self) -> bool {
    true
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateDirectiveSyntaxRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = StateDirectiveSyntaxVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
