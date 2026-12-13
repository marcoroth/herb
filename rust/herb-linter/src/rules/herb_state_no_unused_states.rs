use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::{is_state_directive_content, mentions_any_state, parse_state_signature, state_signature_of_content};
use crate::utils::herb_attributes::{is_action_attribute, BY_ATTRIBUTE};
use crate::utils::source_slice::location_from_content_offset;
use crate::utils::state_scopes::block_scope;
use crate::utils::tag_utils::{get_attribute_name, get_static_attribute_value_content};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateNoUnusedStatesRule;

type Scope = Option<(usize, usize)>;

struct TrackedDeclaration {
  name: String,
  location: herb::Location,
  scope: Scope,
}

struct Use {
  source: String,
  stack: Vec<Scope>,
}

struct UnusedStatesVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  declarations: Vec<TrackedDeclaration>,
  uses: Vec<Use>,
  stack: Vec<Scope>,
}

impl UnusedStatesVisitor {
  fn mark_uses(&mut self, source: &str) {
    if source.is_empty() {
      return;
    }

    self.uses.push(Use {
      source: source.to_string(),
      stack: self.stack.clone(),
    });
  }

  fn content_of(node: &Option<herb::Token>) -> String {
    node.as_ref().map(|token| token.value.clone()).unwrap_or_default()
  }

  fn report_unused(&mut self) {
    let mut offenses = Vec::new();

    for tracked in &self.declarations {
      let used = self
        .uses
        .iter()
        .any(|use_site| use_site.stack.contains(&tracked.scope) && mentions_any_state(&use_site.source, &[tracked.name.clone()]));

      if used {
        continue;
      }

      offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "The state `{}` is never read or written in this template. Remove it, or disable this line when only app code uses it through `stateFor` or `useState`.",
          tracked.name
        ),
        tracked.location.clone(),
      ));
    }

    self.offenses.extend(offenses);
  }
}

impl Visitor for UnusedStatesVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let content = Self::content_of(&node.content);

    self.mark_uses(&content);
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    let content = Self::content_of(&node.content);

    self.mark_uses(&content);
    self.walk_erb_if_node(node);
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    let content = Self::content_of(&node.content);

    self.mark_uses(&content);
    self.walk_erb_unless_node(node);
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    let content = Self::content_of(&node.content);

    self.mark_uses(&content);
    self.walk_erb_case_node(node);
  }

  fn visit_erb_when_node(&mut self, node: &ERBWhenNode) {
    let content = Self::content_of(&node.content);

    self.mark_uses(&content);
    self.walk_erb_when_node(node);
  }

  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = Self::content_of(&node.content);

    if !is_state_directive_content(&content) {
      self.walk_erb_comment_node(node);

      return;
    }

    let content_token = match node.content.as_ref() {
      Some(token) => token,
      None => return,
    };

    let (signature, signature_offset) = match state_signature_of_content(&content) {
      Some(found) => found,
      None => return,
    };

    let parsed = match parse_state_signature(&signature) {
      Ok(parsed) => parsed,
      Err(_) => return,
    };
    let scope = self.stack.last().copied().flatten();

    for declaration in &parsed {
      let name_offset = signature_offset + declaration.name_offset;

      let start = location_from_content_offset(
        content_token.location.required().start.line,
        content_token.location.required().start.column,
        &content,
        name_offset,
      );

      let end = location_from_content_offset(
        content_token.location.required().start.line,
        content_token.location.required().start.column,
        &content,
        name_offset + declaration.name.len(),
      );

      self.declarations.push(TrackedDeclaration {
        name: declaration.name.clone(),
        location: herb::Location::from(start.start.line, start.start.column, end.start.line, end.start.column),
        scope,
      });

      if declaration.is_derived() {
        let source = declaration.default_source.clone();

        self.mark_uses(&source);
      }
    }
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let is_comment = node.tag_opening.as_ref().is_some_and(|token| token.value == "<%#");

    if !is_comment {
      let content = Self::content_of(&node.content);

      self.mark_uses(&content);
    }

    self.walk_erb_content_node(node);
  }

  fn visit_html_attribute_node(&mut self, node: &HTMLAttributeNode) {
    if let Some(name) = get_attribute_name(node) {
      if is_action_attribute(&name) || name == BY_ATTRIBUTE {
        let value = get_static_attribute_value_content(node).unwrap_or_default();

        self.mark_uses(&value);
      }
    }

    self.walk_html_attribute_node(node);
  }
}

impl Rule for HerbStateNoUnusedStatesRule {
  fn name(&self) -> &'static str {
    "herb-state-no-unused-states"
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

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateNoUnusedStatesRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = UnusedStatesVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      declarations: Vec::new(),
      uses: Vec::new(),
      stack: vec![None],
    };

    visitor.visit_document_node(&result.value);
    visitor.report_unused();

    visitor.offenses
  }
}
