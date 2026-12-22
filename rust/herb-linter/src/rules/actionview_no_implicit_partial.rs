use std::collections::{HashMap, HashSet};

use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::file_utils::is_component_template;
use crate::rules::prism_rule_utils::{constructs_object, is_static_partial_path, render_partial_expression};
use crate::utils::erb_utils::is_output_render;
use crate::utils::source_slice::location_from_offset;

use herb::nodes::ERBRenderNode;
use herb::prism::PrismNode;
use herb::source_path::SourcePath;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

const SEQUENTIAL_NODES: &[&str] = &["ProgramNode", "StatementsNode", "ParenthesesNode", "ArgumentsNode", "ElseNode"];

const JUMP_NODES: &[&str] = &["BreakNode", "NextNode", "RedoNode", "RetryNode", "ReturnNode"];

const OTHER_BINDING_NODES: &[&str] = &[
  "LocalVariableTargetNode",
  "LocalVariableOperatorWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableAndWriteNode",
  "RequiredParameterNode",
  "OptionalParameterNode",
  "RestParameterNode",
  "RequiredKeywordParameterNode",
  "OptionalKeywordParameterNode",
  "KeywordRestParameterNode",
  "BlockParameterNode",
  "BlockLocalVariableNode",
];

/// `safe_navigation` on a call, `begin_modifier` on a `while` or `until`.
const PRISM_FLAG_BIT_2: u32 = 1 << 2;

fn contains_break(node: &PrismNode) -> bool {
  node.is("BreakNode") || node.children.iter().any(contains_break)
}

fn constructs_component(node: &PrismNode) -> bool {
  if !node.is("CallNode") || node.name.as_deref() != Some("new") {
    return false;
  }

  let receiver = match node.receiver() {
    Some(receiver) if receiver.is("ConstantReadNode") || receiver.is("ConstantPathNode") => receiver,
    _ => return false,
  };

  receiver.name.as_deref().is_some_and(|name| name.ends_with("Component"))
}

/// Tracks which locals hold a component instance at each point in the template's
/// Ruby, so a `render component` of one is not read as an implicit partial.
/// `assigned` is `None` where control flow cannot reach the statement.
struct ComponentLocalCollector {
  other_locals: HashSet<String>,
  component_reads: HashMap<usize, String>,
  assigned: Option<HashSet<String>>,
}

impl Default for ComponentLocalCollector {
  fn default() -> Self {
    Self {
      other_locals: HashSet::new(),
      component_reads: HashMap::new(),
      assigned: Some(HashSet::new()),
    }
  }
}

impl ComponentLocalCollector {
  fn component_read_offsets(&self) -> HashSet<usize> {
    self
      .component_reads
      .iter()
      .filter(|(_, name)| !self.other_locals.contains(*name))
      .map(|(offset, _)| *offset)
      .collect()
  }

  fn visit(&mut self, node: &PrismNode) {
    match node.node_type.as_str() {
      "LocalVariableReadNode" => self.visit_local_variable_read(node),
      "LocalVariableWriteNode" => self.visit_local_variable_write(node),
      "CallNode" => self.visit_call(node),

      "AndNode" | "OrNode" => {
        if let Some(left) = node.field_one("left") {
          self.visit(left);
        }

        self.visit_optional(node.field_one("right"));
      }

      "IfNode" => {
        if let Some(predicate) = node.field_one("predicate") {
          self.visit(predicate);
        }

        self.visit_branches(&[node.field_one("statements"), node.field_one("subsequent")]);
      }

      "UnlessNode" => {
        if let Some(predicate) = node.field_one("predicate") {
          self.visit(predicate);
        }

        self.visit_branches(&[node.field_one("statements"), node.field_one("else_clause")]);
      }

      "CaseNode" | "CaseMatchNode" => {
        if let Some(predicate) = node.field_one("predicate") {
          self.visit(predicate);
        }

        let mut branches: Vec<Option<&PrismNode>> = node.field("conditions").iter().map(Some).collect();
        branches.push(node.field_one("else_clause"));

        self.visit_branches(&branches);
      }

      "WhenNode" => {
        for condition in node.field("conditions") {
          self.visit_optional(Some(condition));
        }

        if let Some(statements) = node.field_one("statements") {
          self.visit(statements);
        }
      }

      "InNode" => {
        self.visit_optional(node.field_one("pattern"));

        if let Some(statements) = node.field_one("statements") {
          self.visit(statements);
        }
      }

      "WhileNode" | "UntilNode" => self.visit_loop(node),

      "ForNode" => {
        if let Some(collection) = node.field_one("collection") {
          self.visit(collection);
        }

        self.visit_optional(node.field_one("index"));
        self.visit_optional(node.field_one("statements"));
      }

      "BeginNode" => self.visit_begin(node),

      _ => self.visit_child_nodes(node),
    }
  }

  fn visit_child_nodes(&mut self, node: &PrismNode) {
    let node_type = node.node_type.as_str();

    if OTHER_BINDING_NODES.contains(&node_type) {
      if let Some(name) = node.name.as_deref() {
        self.other_locals.insert(name.to_string());
      }
    }

    if SEQUENTIAL_NODES.contains(&node_type) {
      for child in &node.children {
        self.visit(child);
      }
    } else {
      for child in &node.children {
        self.visit_optional(Some(child));
      }
    }

    if JUMP_NODES.contains(&node_type) {
      self.assigned = None;
    }
  }

  fn visit_local_variable_read(&mut self, node: &PrismNode) {
    let name = match node.name.as_deref() {
      Some(name) => name,
      None => return,
    };

    if self.assigned.as_ref().is_some_and(|assigned| assigned.contains(name)) {
      self.component_reads.insert(node.start_offset, name.to_string());
    }
  }

  fn visit_local_variable_write(&mut self, node: &PrismNode) {
    let value = node.field_one("value");

    if let Some(value) = value {
      self.visit(value);
    }

    let name = match node.name.as_deref() {
      Some(name) => name,
      None => return,
    };

    if !value.is_some_and(constructs_component) {
      self.other_locals.insert(name.to_string());
    } else if let Some(assigned) = self.assigned.as_mut() {
      assigned.insert(name.to_string());
    }
  }

  fn visit_call(&mut self, node: &PrismNode) {
    if let Some(receiver) = node.receiver() {
      self.visit(receiver);
    }

    let arguments = node.field_one("arguments");

    if node.flags & PRISM_FLAG_BIT_2 != 0 {
      self.visit_optional(arguments);
    } else if let Some(arguments) = arguments {
      self.visit(arguments);
    }

    self.visit_optional(node.field_one("block"));

    if node.receiver().is_none() && node.name.as_deref() == Some("raise") {
      self.assigned = None;
    }
  }

  fn visit_loop(&mut self, node: &PrismNode) {
    if node.flags & PRISM_FLAG_BIT_2 != 0 {
      self.visit_optional(node.field_one("statements"));
      self.visit_optional(node.field_one("predicate"));

      return;
    }

    let before = self.assigned.clone();

    if let Some(predicate) = node.field_one("predicate") {
      self.visit(predicate);
    }

    self.visit_optional(node.field_one("statements"));

    if node.field_one("predicate").is_some_and(contains_break) {
      self.assigned = before;
    }
  }

  fn visit_begin(&mut self, node: &PrismNode) {
    let before = self.assigned.clone();

    if let Some(statements) = node.field_one("statements") {
      self.visit(statements);
    }

    if let Some(else_clause) = node.field_one("else_clause") {
      self.visit(else_clause);
    }

    let completed = self.assigned.clone();

    self.assigned = before;
    self.visit_optional(node.field_one("rescue_clause"));
    self.visit_optional(node.field_one("ensure_clause"));

    if node.field_one("rescue_clause").is_none() {
      self.assigned = completed;
    }
  }

  fn visit_optional(&mut self, node: Option<&PrismNode>) {
    let node = match node {
      Some(node) => node,
      None => return,
    };

    let before = self.assigned.clone();

    self.visit(node);

    self.assigned = before;
  }

  fn visit_branches(&mut self, branches: &[Option<&PrismNode>]) {
    let before = self.assigned.clone();
    let mut outcomes: Vec<HashSet<String>> = Vec::new();

    for branch in branches {
      self.assigned = before.clone();

      if let Some(branch) = branch {
        self.visit(branch);
      }

      if let Some(outcome) = self.assigned.clone() {
        outcomes.push(outcome);
      }
    }

    self.assigned = outcomes.split_first().map(|(first, rest)| {
      first
        .iter()
        .filter(|name| rest.iter().all(|outcome| outcome.contains(*name)))
        .cloned()
        .collect()
    });
  }
}

pub struct ActionViewNoImplicitPartialRule;

impl Rule for ActionViewNoImplicitPartialRule {
  fn name(&self) -> &'static str {
    "actionview-no-implicit-partial"
  }

  fn frameworks(&self) -> Option<&'static [herb_config::Framework]> {
    Some(&[herb_config::Framework::ActionView])
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Info)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      render_nodes: true,
      prism_nodes: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

struct NoImplicitPartialVisitor<'rule> {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  source: &'rule str,
  component_read_offsets: HashSet<usize>,
}

/// `render Component.with_collection(...)` renders a component, whatever the
/// receiver chain looks like.
fn renders_component_collection(node: &PrismNode) -> bool {
  let mut current = Some(node);

  while let Some(node) = current {
    if node.is("CallNode") && node.name.as_deref() == Some("with_collection") {
      return true;
    }

    current = node.receiver();
  }

  false
}

fn passes_block(node: &ERBRenderNode, call: &PrismNode) -> bool {
  if node.end_node.is_some() {
    return true;
  }

  call
    .field_one("block")
    .is_some_and(|block| block.is("BlockNode") || block.is("BlockArgumentNode"))
}

fn is_renderable_object(node: &PrismNode) -> bool {
  if constructs_object(node) || renders_component_collection(node) {
    return true;
  }

  let root = node.root_receiver();

  root.is("ConstantReadNode") || root.is("ConstantPathNode")
}

impl<'rule> NoImplicitPartialVisitor<'rule> {
  fn check_render(&mut self, node: &ERBRenderNode) {
    let call = match node.prism() {
      Some(call) => call,
      None => return,
    };

    if !is_output_render(node) || self.source.is_empty() {
      return;
    }

    if passes_block(node, call) {
      return;
    }

    let expression = match render_partial_expression(call) {
      Some(expression) if !expression.explicit => expression,
      _ => return,
    };

    if is_static_partial_path(expression.node) || expression.node.is("InterpolatedStringNode") || is_renderable_object(expression.node) {
      return;
    }

    if expression.node.is("LocalVariableReadNode") && self.component_read_offsets.contains(&expression.node.start_offset) {
      return;
    }

    let object = node
      .keywords
      .as_ref()
      .and_then(|keywords| keywords.object.as_ref())
      .map(|token| format!(" on `{}`", token.value))
      .unwrap_or_default();

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      format!(
        "Rails derives the partial from `to_partial_path`{object} when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: \"...\", object: @post %>` for a single record or `<%= render partial: \"...\", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them."
      ),
      location_from_offset(self.source, expression.node.start_offset, expression.node.end_offset),
    ));
  }
}

impl<'rule> Visitor for NoImplicitPartialVisitor<'rule> {
  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    self.check_render(node);

    self.walk_erb_render_node(node);
  }
}

impl ParserRule for ActionViewNoImplicitPartialRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = if context.source.is_empty() { &result.source } else { &context.source };

    if let Some(file_name) = context.file_name.as_deref() {
      let path = SourcePath::new(file_name).with_project_path(context.project_path.as_deref());

      if is_component_template(path.absolute_path().to_str()) {
        return Vec::new();
      }
    }

    let mut collector = ComponentLocalCollector::default();

    if let Some(program) = result.value.prism() {
      collector.visit(program);
    }

    let mut visitor = NoImplicitPartialVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      source,
      component_read_offsets: collector.component_read_offsets(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
