use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::bare_read_name;
use crate::utils::state_scopes::{block_scope, StateScopeMap};

use herb::nodes::{ERBBlockNode, ERBContentNode};
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateNoSilentReadsRule;

struct StateNoSilentReadsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: StateScopeMap,
  stack: Vec<Option<(usize, usize)>>,
}

impl Visitor for StateNoSilentReadsVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let is_silent = node.tag_opening.as_ref().is_some_and(|token| token.value == "<%");

    if !is_silent {
      self.walk_erb_content_node(node);

      return;
    }

    let expression = node.content.as_ref().map(|token| token.value.trim().to_string()).unwrap_or_default();

    if let Some(name) = bare_read_name(&expression) {
      if self.states.resolve(&self.stack, &name).is_some() {
        self.offenses.push(UnboundOffense::with_tags(
          self.rule_name,
          format!(
            "`<% {expression} %>` reads the state `{name}` and discards the value, so it renders nothing and changes nothing. Show it with `<%= {name} %>`, or write it from markup with `data-herb-set`."
          ),
          node.location.required(),
          vec!["unnecessary".to_string()],
        ));
      }
    }

    self.walk_erb_content_node(node);
  }
}

impl Rule for HerbStateNoSilentReadsRule {
  fn name(&self) -> &'static str {
    "herb-state-no-silent-reads"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::PerMode {
      cli: Severity::Error,
      editor: Severity::Info,
    }
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateNoSilentReadsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value);

    if !states.has_declarations() {
      return Vec::new();
    }

    let mut visitor = StateNoSilentReadsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
      stack: vec![None],
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
