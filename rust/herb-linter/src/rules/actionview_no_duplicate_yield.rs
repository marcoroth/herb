use std::collections::{HashMap, HashSet};

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::union_types::ERBElseNodeOrERBIfNode;
use herb::{ParseResult, Visitor};
use herb_config::{Framework, Severity, SeverityConfig};

pub struct ActionViewNoDuplicateYieldRule;

#[derive(Clone, Copy, PartialEq)]
struct BranchFrame {
  control_flow_id: usize,
  branch_index: usize,
  is_loop: bool,
}

struct RecordedYield {
  line: u32,
  path: Vec<BranchFrame>,
}

fn contains_bare_yield(node: Option<&PrismNode>) -> bool {
  fn walk(node: &PrismNode) -> bool {
    if node.is("YieldNode") && node.field_one("arguments").is_none() {
      return true;
    }

    node.children.iter().any(walk)
  }

  node.is_some_and(walk)
}

struct NoDuplicateYieldVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  yields: Vec<RecordedYield>,
  branch_stack: Vec<BranchFrame>,
  elsif_nodes: HashMap<usize, Option<PrismNode>>,
  begin_else_nodes: HashSet<usize>,
  next_control_flow_id: usize,
}

impl NoDuplicateYieldVisitor {
  fn enter_control_flow(&mut self, is_loop: bool) {
    self.branch_stack.push(BranchFrame {
      control_flow_id: self.next_control_flow_id,
      branch_index: 0,
      is_loop,
    });

    self.next_control_flow_id += 1;
  }

  fn exit_control_flow(&mut self) {
    self.branch_stack.pop();
  }

  fn enter_branch(&mut self) {
    if let Some(frame) = self.branch_stack.last_mut() {
      frame.branch_index += 1;
    }
  }

  fn are_mutually_exclusive(recorded: &RecordedYield, current: &[BranchFrame]) -> bool {
    recorded.path.iter().any(|frame| {
      current
        .iter()
        .any(|other| frame.control_flow_id == other.control_flow_id && frame.branch_index != other.branch_index)
    })
  }

  fn record_yield(&mut self, location: &herb::Location) {
    let path = self.branch_stack.clone();

    let previous_line = self
      .yields
      .iter()
      .find(|recorded| !Self::are_mutually_exclusive(recorded, &path))
      .map(|recorded| recorded.line);

    if self.branch_stack.iter().any(|frame| frame.is_loop) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "`yield` is called inside a loop. It renders the same content on every iteration.",
        location.clone(),
      ));
    } else if let Some(line) = previous_line {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!("`yield` is already called on line {line}. Calling it again renders the same content twice."),
        location.clone(),
      ));
    }

    self.yields.push(RecordedYield {
      line: location.start.line,
      path,
    });
  }

  fn check_predicate(&mut self, location: &herb::Location, prism_node: Option<&PrismNode>) {
    if contains_bare_yield(prism_node.and_then(|node| node.field_one("predicate"))) {
      self.record_yield(location);
    }
  }
}

impl Visitor for NoDuplicateYieldVisitor {
  fn visit_erb_yield_node(&mut self, node: &ERBYieldNode) {
    if contains_bare_yield(node.prism()) {
      let location = node.location.clone();

      self.record_yield(location.required_ref());
    }
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    let key = node as *const ERBIfNode as usize;
    let is_elsif = self.elsif_nodes.contains_key(&key);

    let prism_node = if is_elsif {
      self.elsif_nodes.get(&key).cloned().flatten()
    } else {
      node.prism().cloned()
    };

    if let Some(ERBElseNodeOrERBIfNode::ERBIfNode(subsequent)) = node.subsequent.as_ref() {
      let subsequent_key = subsequent.as_ref() as *const ERBIfNode as usize;
      let subsequent_prism = prism_node.as_ref().and_then(|prism| prism.field_one("subsequent").cloned());

      self.elsif_nodes.insert(subsequent_key, subsequent_prism);
    }

    let location = node.location.clone();

    if is_elsif {
      self.enter_branch();
      self.check_predicate(location.required_ref(), prism_node.as_ref());
      self.enter_control_flow(false);
      self.walk_erb_if_node(node);
      self.exit_control_flow();
    } else {
      self.check_predicate(location.required_ref(), prism_node.as_ref());
      self.enter_control_flow(false);
      self.walk_erb_if_node(node);
      self.exit_control_flow();
    }
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    let location = node.location.clone();
    let prism_node = node.prism().cloned();

    self.check_predicate(location.required_ref(), prism_node.as_ref());
    self.enter_control_flow(false);
    self.walk_erb_unless_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    self.enter_control_flow(false);
    self.walk_erb_case_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_case_match_node(&mut self, node: &ERBCaseMatchNode) {
    self.enter_control_flow(false);
    self.walk_erb_case_match_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.enter_control_flow(false);
    self.walk_erb_block_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_while_node(&mut self, node: &ERBWhileNode) {
    self.enter_control_flow(true);
    self.walk_erb_while_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_until_node(&mut self, node: &ERBUntilNode) {
    self.enter_control_flow(true);
    self.walk_erb_until_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_for_node(&mut self, node: &ERBForNode) {
    self.enter_control_flow(true);
    self.walk_erb_for_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    self.enter_control_flow(true);
    self.walk_erb_iteration_block_node(node);
    self.exit_control_flow();
  }

  fn visit_erb_when_node(&mut self, node: &ERBWhenNode) {
    self.enter_branch();
    self.walk_erb_when_node(node);
  }

  fn visit_erb_in_node(&mut self, node: &ERBInNode) {
    self.enter_branch();
    self.walk_erb_in_node(node);
  }

  fn visit_erb_begin_node(&mut self, node: &ERBBeginNode) {
    if let Some(else_clause) = node.else_clause.as_ref() {
      self.begin_else_nodes.insert(else_clause.as_ref() as *const ERBElseNode as usize);
    }

    self.walk_erb_begin_node(node);
  }

  fn visit_erb_else_node(&mut self, node: &ERBElseNode) {
    if self.begin_else_nodes.contains(&(node as *const ERBElseNode as usize)) {
      self.walk_erb_else_node(node);
    } else {
      self.enter_branch();
      self.walk_erb_else_node(node);
    }
  }
}

impl Rule for ActionViewNoDuplicateYieldRule {
  fn name(&self) -> &'static str {
    "actionview-no-duplicate-yield"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn frameworks(&self) -> Option<&'static [Framework]> {
    Some(&[Framework::ActionView])
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      iteration_nodes: true,
      prism_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewNoDuplicateYieldRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoDuplicateYieldVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      yields: Vec::new(),
      branch_stack: Vec::new(),
      elsif_nodes: HashMap::new(),
      begin_else_nodes: HashSet::new(),
      next_control_flow_id: 0,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
