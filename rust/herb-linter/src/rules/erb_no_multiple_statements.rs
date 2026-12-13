use crate::location::RequiredLocation;
use crate::location::RequiredRange;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::location_from_offset;

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::{ParseResult, Token, Visitor};
use herb_config::{Severity, SeverityConfig};

const CLAUSE_TYPES: &[&str] = &["IfNode", "UnlessNode", "ElseNode", "WhenNode", "InNode", "RescueNode", "EnsureNode"];

pub struct ERBNoMultipleStatementsRule;

#[derive(Clone, Copy)]
struct StatementSpan {
  start_offset: usize,
  end_offset: usize,
}

struct StatementsScope {
  depth: usize,
  statements: Vec<StatementSpan>,
}

struct Clause {
  start: usize,
  statements: Vec<StatementSpan>,
}

fn span_of(node: &PrismNode) -> StatementSpan {
  StatementSpan {
    start_offset: node.start_offset,
    end_offset: node.end_offset,
  }
}

fn statements_of(node: &PrismNode) -> Vec<StatementSpan> {
  node
    .field_one("statements")
    .map(|statements| statements.field("body").iter().map(span_of).collect())
    .unwrap_or_default()
}

fn collect(node: &PrismNode, depth: usize, scopes: &mut Vec<StatementsScope>, clauses: &mut Vec<Clause>) {
  if CLAUSE_TYPES.contains(&node.node_type.as_str()) {
    clauses.push(Clause {
      start: node.start_offset,
      statements: statements_of(node),
    });

    for child in &node.children {
      collect(child, depth, scopes, clauses);
    }

    return;
  }

  if node.is("StatementsNode") {
    scopes.push(StatementsScope {
      depth,
      statements: node.field("body").iter().map(span_of).collect(),
    });

    for child in &node.children {
      collect(child, depth + 1, scopes, clauses);
    }

    return;
  }

  for child in &node.children {
    collect(child, depth, scopes, clauses);
  }
}

struct NoMultipleStatementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  source: String,
  scopes: Vec<StatementsScope>,
  clauses: Vec<Clause>,
}

impl NoMultipleStatementsVisitor {
  fn clause_statements_in(&self, from: usize, to: usize) -> Vec<StatementSpan> {
    let clause = self
      .clauses
      .iter()
      .filter(|clause| clause.start >= from && clause.start < to)
      .min_by_key(|clause| clause.start);

    match clause {
      Some(clause) => clause
        .statements
        .iter()
        .copied()
        .filter(|statement| statement.start_offset >= from && statement.end_offset <= to)
        .collect(),

      None => Vec::new(),
    }
  }

  fn shallowest_statements_in(&self, from: usize, to: usize) -> Vec<StatementSpan> {
    let mut shallowest_depth: Option<usize> = None;
    let mut statements: Vec<StatementSpan> = Vec::new();

    for scope in &self.scopes {
      if shallowest_depth.is_some_and(|depth| scope.depth > depth) {
        continue;
      }

      let in_range: Vec<StatementSpan> = scope
        .statements
        .iter()
        .copied()
        .filter(|statement| statement.start_offset >= from && statement.start_offset < to)
        .collect();

      if in_range.is_empty() {
        continue;
      }

      if shallowest_depth.is_none_or(|depth| scope.depth < depth) {
        shallowest_depth = Some(scope.depth);
        statements = in_range;
      } else {
        statements.extend(in_range);
      }
    }

    statements.sort_by_key(|statement| statement.start_offset);

    statements
  }

  fn add_statement_offense(&mut self, statement: StatementSpan, message: &str) {
    let location = location_from_offset(&self.source, statement.start_offset, statement.end_offset);

    self.offenses.push(UnboundOffense::new(self.rule_name, message.to_string(), location));
  }

  fn check_control_flow_tag(&mut self, tag_opening: Option<&Token>, tag_closing: Option<&Token>, content: Option<&Token>) {
    if tag_opening.is_none() || tag_closing.is_none() {
      return;
    }

    let content = match content {
      Some(content) => content,
      None => return,
    };

    let range = content.range.required();
    let statements = self.clause_statements_in(range.from, range.to);

    for statement in statements {
      self.add_statement_offense(
        statement,
        "Avoid Ruby statements in a control-flow ERB tag. Move this statement into its own ERB tag for better readability.",
      );
    }
  }
}

impl Visitor for NoMultipleStatementsVisitor {
  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_if_node(node);
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_unless_node(node);
  }

  fn visit_erb_else_node(&mut self, node: &ERBElseNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_else_node(node);
  }

  fn visit_erb_when_node(&mut self, node: &ERBWhenNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_when_node(node);
  }

  fn visit_erb_in_node(&mut self, node: &ERBInNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_in_node(node);
  }

  fn visit_erb_rescue_node(&mut self, node: &ERBRescueNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_rescue_node(node);
  }

  fn visit_erb_ensure_node(&mut self, node: &ERBEnsureNode) {
    let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

    self.check_control_flow_tag(opening.as_ref(), closing.as_ref(), content.as_ref());
    self.walk_erb_ensure_node(node);
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    if node.location.required().start.line != node.location.required().end.line {
      self.walk_erb_content_node(node);

      return;
    }

    let content = match node.content.as_ref() {
      Some(content) => content.clone(),
      None => {
        self.walk_erb_content_node(node);

        return;
      }
    };

    let range = content.range.required();
    let statements = self.shallowest_statements_in(range.from, range.to);

    if statements.len() > 1 {
      for statement in statements.into_iter().skip(1) {
        self.add_statement_offense(
          statement,
          "Avoid multiple Ruby statements in a single-line ERB tag. Move this statement into its own ERB tag for better readability.",
        );
      }
    }

    self.walk_erb_content_node(node);
  }
}

impl Rule for ERBNoMultipleStatementsRule {
  fn name(&self) -> &'static str {
    "erb-no-multiple-statements"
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
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBNoMultipleStatementsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let program = match result.value.prism() {
      Some(program) => program,
      None => return Vec::new(),
    };

    let source = match result.value.source.as_ref() {
      Some(source) => source.to_string(),
      None => return Vec::new(),
    };

    let mut scopes = Vec::new();
    let mut clauses = Vec::new();

    collect(program, 0, &mut scopes, &mut clauses);

    if scopes.is_empty() {
      return Vec::new();
    }

    let mut visitor = NoMultipleStatementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      source,
      scopes,
      clauses,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
