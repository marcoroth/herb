use crate::location::RequiredLocation;
use crate::utils::derived_state::mentions_any_state;
use crate::utils::state_scopes::{block_scope, StateScopeMap};

use herb::nodes::*;
use herb::Visitor;

/// A `name += n` increment inside a loop, which the engine folds into a count.
pub struct CountedFold {
  pub name: String,
  pub by: i64,
  /// Identity of the node the fold is anchored to, which is either the
  /// conditional or the assignment itself.
  pub anchor: (usize, usize),
  pub assignment_location: herb::Location,
  pub block: Option<(usize, usize)>,
}

pub struct FoldIncrement {
  pub name: String,
  pub by: i64,
}

/// Matches `/^([a-z_][a-zA-Z0-9_]*)\s*\+=\s*(-?\d+)$/` and the spelled-out
/// `/^(name)\s*=\s*(name)\s*\+\s*(-?\d+)$/` form.
pub fn fold_increment_of(source: &str) -> Option<FoldIncrement> {
  let trimmed = source.trim();

  if let Some((left, right)) = trimmed.split_once("+=") {
    let name = identifier(left.trim())?;
    let by = integer(right.trim())?;

    return Some(FoldIncrement { name, by });
  }

  let (left, rest) = trimmed.split_once('=')?;
  let name = identifier(left.trim())?;
  let (middle, right) = rest.rsplit_once('+')?;

  if identifier(middle.trim())? != name {
    return None;
  }

  let by = integer(right.trim())?;

  Some(FoldIncrement { name, by })
}

fn identifier(source: &str) -> Option<String> {
  let mut characters = source.chars();
  let first = characters.next()?;

  if !(first.is_ascii_lowercase() || first == '_') {
    return None;
  }

  if !characters.all(|character| character.is_ascii_alphanumeric() || character == '_') {
    return None;
  }

  Some(source.to_string())
}

fn integer(source: &str) -> Option<i64> {
  let digits = source.strip_prefix('-').unwrap_or(source);

  if digits.is_empty() || !digits.chars().all(|character| character.is_ascii_digit()) {
    return None;
  }

  source.parse().ok()
}

pub fn node_identity(location: &herb::Location) -> (usize, usize) {
  (location.start.line as usize, location.start.column as usize)
}

pub fn collect_counted_folds(root: &DocumentNode, states: &StateScopeMap) -> Vec<CountedFold> {
  let mut collector = CountedFoldCollector {
    folds: Vec::new(),
    states,
    stack: vec![None],
    block_depths: Vec::new(),
    container_depth: 0,
  };

  collector.visit_document_node(root);

  collector.folds
}

struct CountedFoldCollector<'a> {
  folds: Vec<CountedFold>,
  states: &'a StateScopeMap,
  stack: Vec<Option<(usize, usize)>>,
  block_depths: Vec<usize>,
  container_depth: usize,
}

impl CountedFoldCollector<'_> {
  fn directly_in_block(&self) -> bool {
    self.block_depths.last().is_some_and(|depth| self.container_depth == *depth)
  }

  /// A conditional whose only statement is a fold increment, which counts the
  /// items the condition selects.
  fn fold_conditional(&self, node: &ERBIfNode) -> Option<CountedFold> {
    if node.subsequent.is_some() || !self.directly_in_block() {
      return None;
    }

    let block = (*self.stack.last()?)?;

    let significant: Vec<&AnyNode> = node
      .statements
      .iter()
      .filter(|child| !is_blank_node(child) || !content_of(child).trim().is_empty())
      .collect();

    if significant.len() != 1 {
      return None;
    }

    let assignment = match significant[0] {
      AnyNode::ERBContentNode(content) => content,
      _ => return None,
    };

    if assignment.tag_opening.as_ref().map(|token| token.value.as_str()) != Some("<%") {
      return None;
    }

    let content = assignment.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();
    let increment = fold_increment_of(&content)?;

    self.states.resolve(&self.stack, &increment.name)?;

    let condition = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();
    let condition = condition.trim();
    let condition = condition.strip_prefix("if").unwrap_or(condition).trim();

    if !mentions_any_state(condition, &self.states.names_in(&self.stack)) {
      return None;
    }

    Some(CountedFold {
      name: increment.name,
      by: increment.by,
      anchor: node_identity(node.location.required_ref()),
      assignment_location: assignment.location.required(),
      block: Some(block),
    })
  }
}

fn is_blank_node(node: &AnyNode) -> bool {
  matches!(node, AnyNode::WhitespaceNode(_) | AnyNode::HTMLTextNode(_) | AnyNode::LiteralNode(_))
}

fn content_of(node: &AnyNode) -> String {
  match node {
    AnyNode::WhitespaceNode(whitespace) => whitespace.value.as_ref().map(|token| token.value.clone()).unwrap_or_default(),

    AnyNode::HTMLTextNode(text) => text.content.clone(),
    AnyNode::LiteralNode(literal) => literal.content.clone(),

    _ => String::new(),
  }
}

impl Visitor for CountedFoldCollector<'_> {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.block_depths.push(self.container_depth + 1);
    self.container_depth += 1;

    self.walk_erb_block_node(node);

    self.container_depth -= 1;
    self.block_depths.pop();
    self.stack.pop();
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    if let Some(fold) = self.fold_conditional(node) {
      self.folds.push(fold);

      return;
    }

    self.container_depth += 1;
    self.walk_erb_if_node(node);
    self.container_depth -= 1;
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    self.container_depth += 1;
    self.walk_erb_unless_node(node);
    self.container_depth -= 1;
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    self.container_depth += 1;
    self.walk_erb_case_node(node);
    self.container_depth -= 1;
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    if node.tag_opening.as_ref().map(|token| token.value.as_str()) != Some("<%") || !self.directly_in_block() {
      return;
    }

    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    let increment = match fold_increment_of(&content) {
      Some(increment) => increment,
      None => return,
    };

    if self.states.resolve(&self.stack, &increment.name).is_none() {
      return;
    }

    let block = match self.stack.last().copied().flatten() {
      Some(block) => block,
      None => return,
    };

    self.folds.push(CountedFold {
      name: increment.name,
      by: increment.by,
      anchor: node_identity(node.location.required_ref()),
      assignment_location: node.location.required(),
      block: Some(block),
    });
  }
}
