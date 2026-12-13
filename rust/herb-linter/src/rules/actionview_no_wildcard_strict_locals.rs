use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::actionview_no_redundant_local_assigns::{is_local_assigns_read, lookup_for};

use herb::nodes::{AnyNode, ERBStrictLocalsNode};
use herb::prism::PrismNode;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

const KEYWORD_REST_KIND: &str = "keyword_rest";
const DIG: &str = "dig";

pub struct ActionViewNoWildcardStrictLocalsRule;

impl Rule for ActionViewNoWildcardStrictLocalsRule {
  fn name(&self) -> &'static str {
    "actionview-no-wildcard-strict-locals"
  }

  fn frameworks(&self) -> Option<&'static [herb_config::Framework]> {
    Some(&[herb_config::Framework::ActionView])
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

fn is_local_assigns_dig(node: &PrismNode) -> bool {
  if node.name.as_deref() != Some(DIG) {
    return false;
  }

  if !is_local_assigns_read(node.receiver()) {
    return false;
  }

  node
    .field_one("arguments")
    .and_then(|arguments| arguments.field("arguments").first())
    .is_some_and(|argument| argument.is("SymbolNode"))
}

/// A bare `local_assigns` read forwards every local the caller passed, so the
/// declaration still describes the partial and the `**` is not the thing
/// widening it. A read that only looks one local up does not forward anything,
/// and its receiver is skipped so the lookup is not mistaken for a forward.
fn forwards_local_assigns(node: &PrismNode) -> bool {
  if node.is("CallNode") {
    if lookup_for(node).is_some() || is_local_assigns_dig(node) {
      let receiver = node.receiver().map(std::ptr::from_ref);

      return node
        .children
        .iter()
        .any(|child| Some(std::ptr::from_ref(child)) != receiver && forwards_local_assigns(child));
    }

    if is_local_assigns_read(Some(node)) {
      return true;
    }
  }

  node.children.iter().any(forwards_local_assigns)
}

struct WildcardStrictLocalsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
}

impl Visitor for WildcardStrictLocalsVisitor {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    for local in &node.locals {
      let local = match local {
        AnyNode::RubyParameterNode(local) => local,
        _ => continue,
      };

      if local.kind != KEYWORD_REST_KIND {
        continue;
      }

      if local.name.is_some() {
        continue;
      }

      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.".to_string(),
        local.location.required(),
      ));
    }

    self.walk_erb_strict_locals_node(node);
  }
}

impl ParserRule for ActionViewNoWildcardStrictLocalsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    if let Some(program) = result.value.prism() {
      if forwards_local_assigns(program) {
        return Vec::new();
      }
    }

    let mut visitor = WildcardStrictLocalsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
