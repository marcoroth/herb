use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::is_state_directive_content;
use crate::utils::state_scopes::block_scope;

use herb::nodes::{ERBBlockNode, ERBCommentNode};
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateSingleDeclarationRule;

struct StateSingleDeclarationVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  stack: Vec<Option<(usize, usize)>>,
  first_in_scope: Vec<(Option<(usize, usize)>, u32)>,
}

impl Visitor for StateSingleDeclarationVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    if !is_state_directive_content(&content) {
      self.walk_erb_comment_node(node);

      return;
    }

    let scope = self.stack.last().copied().flatten();

    match self.first_in_scope.iter().find(|(seen, _)| *seen == scope) {
      Some((_, line)) => {
        let line = *line;

        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "This scope already declares its states in the `herb:state` directive on line {line}. Merge these states into that signature, so every state of the scope reads from one declaration."
          ),
          node.location.required(),
        ));
      }

      None => self.first_in_scope.push((scope, node.location.required().start.line)),
    }

    self.walk_erb_comment_node(node);
  }
}

impl Rule for HerbStateSingleDeclarationRule {
  fn name(&self) -> &'static str {
    "herb-state-single-declaration"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }
}

impl ParserRule for HerbStateSingleDeclarationRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = StateSingleDeclarationVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      stack: vec![None],
      first_in_scope: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
