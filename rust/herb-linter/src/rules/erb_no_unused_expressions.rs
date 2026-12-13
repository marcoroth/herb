use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::{is_call_on_local, is_debug_output_call, is_side_effect_call, is_sleep_call};
use crate::utils::erb_utils::is_output_tag_opening;

use crate::utils::source_slice::{collapse_newline_runs, location_from_offset};
use herb::prism::PrismNode as PrismNodeRef;

use herb::nodes::{AnyNode, ERBBlockNode, ERBContentNode, ERBRenderNode};
use herb::prism::PrismNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

const MUTATION_METHODS: &[&str] = &[
  "<<",
  "[]=",
  "push",
  "append",
  "prepend",
  "pop",
  "shift",
  "unshift",
  "delete",
  "clear",
  "replace",
  "insert",
  "concat",
  "assert_valid_keys",
];

const READ_NODES: &[&str] = &[
  "InstanceVariableReadNode",
  "ClassVariableReadNode",
  "GlobalVariableReadNode",
  "LocalVariableReadNode",
  "ConstantReadNode",
  "ConstantPathNode",
];

pub struct ERBNoUnusedExpressionsRule;

struct UnusedExpressionCollector<'node> {
  expressions: Vec<&'node PrismNode>,
  block_local_names: Vec<String>,
  slot_builder_names: Vec<String>,
  state_names: Vec<String>,
}

impl<'node> UnusedExpressionCollector<'node> {
  fn visit(&mut self, node: &'node PrismNode) {
    if node.is("ProgramNode") || node.is("StatementsNode") {
      for child in &node.children {
        self.visit(child);
      }

      return;
    }

    if node.node_type.ends_with("WriteNode") || Self::is_attribute_write_call(node) {
      return;
    }

    if self.is_unused_expression(node) {
      self.expressions.push(node);
    }
  }

  /// A bare read of a declared `herb:state`, with or without a `?` predicate
  /// spelling, is the template observing state rather than a dead expression.
  fn is_state_read(&self, node: &PrismNode) -> bool {
    if self.state_names.is_empty() || node.receiver().is_some() || node.has_block {
      return false;
    }

    let has_arguments = node.field_one("arguments").is_some_and(|arguments| !arguments.field("arguments").is_empty());

    if has_arguments {
      return false;
    }

    let spelled = match node.name.as_deref() {
      Some(spelled) => spelled,
      None => return false,
    };

    let name = spelled.strip_suffix('?').unwrap_or(spelled);

    self.state_names.iter().any(|state| state == name)
  }

  /// A `with_*` call on a block-local is a slot setter on a component builder,
  /// so its discarded return value is expected.
  fn is_slot_setter_on_block_local(&self, node: &PrismNode) -> bool {
    if self.slot_builder_names.is_empty() || node.receiver().is_none() {
      return false;
    }

    if !node.name.as_deref().is_some_and(|name| name.starts_with("with_")) {
      return false;
    }

    is_call_on_local(node, &self.slot_builder_names)
  }

  /// An attribute write such as `record.name = value` is a setter call, so its
  /// discarded return value is not a sign of a useless expression.
  fn is_attribute_write_call(node: &PrismNode) -> bool {
    const COMPARISON_METHODS: &[&str] = &["==", "===", "!=", "<=", ">=", "<=>", "=~"];

    if !node.is("CallNode") || node.receiver().is_none() {
      return false;
    }

    match node.name.as_deref() {
      Some(name) => name.ends_with('=') && !COMPARISON_METHODS.contains(&name),
      None => false,
    }
  }

  fn is_mutation_call(node: &PrismNode) -> bool {
    match node.name.as_deref() {
      Some(name) => name.ends_with('!') || MUTATION_METHODS.contains(&name),
      None => false,
    }
  }

  fn is_unused_expression(&self, node: &PrismNode) -> bool {
    if node.is("CallNode") {
      if node.has_block || Self::is_mutation_call(node) || is_side_effect_call(node) || is_debug_output_call(node) || is_sleep_call(node) {
        return false;
      }

      if !self.block_local_names.is_empty() && is_call_on_local(node, &self.block_local_names) {
        return false;
      }

      if self.is_state_read(node) {
        return false;
      }

      if self.is_slot_setter_on_block_local(node) {
        return false;
      }

      return true;
    }

    READ_NODES.contains(&node.node_type.as_str())
  }
}

struct ERBNoUnusedExpressionsVisitor<'rule> {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  source: &'rule str,
  exempt_local_names: Vec<String>,
  block_local_names: Vec<String>,
  states: crate::utils::state_scopes::StateScopeMap,
  scope_stack: Vec<Option<(usize, usize)>>,
}

impl<'rule> ERBNoUnusedExpressionsVisitor<'rule> {
  fn block_argument_names(block_arguments: &[AnyNode]) -> Vec<String> {
    block_arguments
      .iter()
      .filter_map(|argument| match argument {
        AnyNode::RubyParameterNode(parameter) => parameter.name.as_ref().map(|name| name.value.clone()),
        _ => None,
      })
      .collect()
  }

  /// Block arguments of a slot-setter block are exempt outright, and also
  /// tracked as slot builders.
  fn collect_block_arguments(&mut self, block_arguments: &[AnyNode]) -> (Vec<String>, Vec<String>) {
    let previous = (self.exempt_local_names.clone(), self.block_local_names.clone());
    let names = Self::block_argument_names(block_arguments);

    self.exempt_local_names.extend(names.clone());
    self.block_local_names.extend(names);

    previous
  }

  /// Block arguments of any other block are only tracked, so a `with_*` call on
  /// them is still recognised as a slot setter.
  fn track_block_arguments(&mut self, block_arguments: &[AnyNode]) -> Vec<String> {
    let previous = self.block_local_names.clone();

    self.block_local_names.extend(Self::block_argument_names(block_arguments));

    previous
  }
}

fn is_slot_setter_call(node: &PrismNodeRef) -> bool {
  node.is("CallNode") && node.receiver().is_some() && node.name.as_deref().map(|name| name.starts_with("with_")).unwrap_or(false)
}

impl<'rule> Visitor for ERBNoUnusedExpressionsVisitor<'rule> {
  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    let (previous_exempt, previous_block) = self.collect_block_arguments(&node.block_arguments);

    self.walk_erb_render_node(node);

    self.exempt_local_names = previous_exempt;
    self.block_local_names = previous_block;
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.scope_stack.push(crate::utils::state_scopes::block_scope(node));

    let is_slot_setter = node.prism().map(is_slot_setter_call).unwrap_or(false);

    if !is_slot_setter {
      let previous_block = self.track_block_arguments(&node.block_arguments);

      self.walk_erb_block_node(node);

      self.block_local_names = previous_block;
      self.scope_stack.pop();

      return;
    }

    let (previous_exempt, previous_block) = self.collect_block_arguments(&node.block_arguments);

    self.walk_erb_block_node(node);

    self.exempt_local_names = previous_exempt;
    self.block_local_names = previous_block;
    self.scope_stack.pop();
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let tag_opening = node.tag_opening.as_ref().map(|token| token.value.as_str()).unwrap_or("");

    if is_output_tag_opening(tag_opening) {
      return;
    }

    let prism_node = match node.prism() {
      Some(prism_node) => prism_node,
      None => return,
    };

    if self.source.is_empty() {
      return;
    }

    let mut collector = UnusedExpressionCollector {
      expressions: Vec::new(),
      block_local_names: self.exempt_local_names.clone(),
      slot_builder_names: self.block_local_names.clone(),
      state_names: self.states.names_in(&self.scope_stack),
    };

    collector.visit(prism_node);

    let tag_closing = node.tag_closing.as_ref().map(|token| token.value.as_str()).unwrap_or("%>");
    let tag_opening_value = if tag_opening.is_empty() { "<%" } else { tag_opening };

    for expression in collector.expressions {
      let expression_source = self.source.get(expression.start_offset..expression.end_offset).unwrap_or("");
      let collapsed = collapse_newline_runs(expression_source);

      self.offenses.push(UnboundOffense::with_tags(
        self.rule_name,
        format!(
          "Avoid unused expressions in silent ERB tags. `{tag_opening_value} {collapsed} {tag_closing}` is evaluated but its return value is discarded. Use `<%= {collapsed} {tag_closing}` to output the value or remove the expression."
        ),
        location_from_offset(self.source, expression.start_offset, expression.end_offset),
        vec!["unnecessary".to_string()],
      ));
    }
  }
}

impl Rule for ERBNoUnusedExpressionsRule {
  fn name(&self) -> &'static str {
    "erb-no-unused-expressions"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.9.3")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::PerMode {
      cli: Severity::Error,
      editor: Severity::Info,
    }
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_nodes: true,
      render_nodes: true,
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBNoUnusedExpressionsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = if context.source.is_empty() { &result.source } else { &context.source };

    let mut visitor = ERBNoUnusedExpressionsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      source,
      exempt_local_names: Vec::new(),
      block_local_names: Vec::new(),
      states: crate::utils::state_scopes::StateScopeMap::collect(&result.value),
      scope_stack: vec![None],
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
