use std::collections::{HashMap, HashSet};

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::control_flow_tracker::{ControlFlowTracker, ControlFlowType};
use crate::utils::tag_utils::{get_static_attribute_name, get_tag_local_name, get_validatable_static_content, print_output_content};

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

const IMPLICIT_BLOCK_PARAMETERS: &[&str] = &["it", "_1", "_2", "_3", "_4", "_5", "_6", "_7", "_8", "_9"];

pub struct HTMLNoDuplicateIdsRule;

struct ScopeFrame {
  varying: HashSet<String>,
  is_loop: bool,
  outer_varying: HashSet<String>,
}

struct LoopVaryingReadCollector<'a> {
  read_offsets: Vec<usize>,
  frames: Vec<ScopeFrame>,
  parameters_by_opening: &'a HashMap<usize, Vec<String>>,
}

impl LoopVaryingReadCollector<'_> {
  fn innermost_loop_index(&self) -> Option<usize> {
    self.frames.iter().rposition(|frame| frame.is_loop)
  }

  fn with_frame(&mut self, varying: HashSet<String>, is_loop: bool, nodes: &[&PrismNode]) {
    self.frames.push(ScopeFrame {
      varying,
      is_loop,
      outer_varying: HashSet::new(),
    });

    for node in nodes {
      self.visit(node);
    }

    self.frames.pop();
  }

  fn read(&mut self, name: &str, depth: usize, offset: usize) {
    let loop_index = match self.innermost_loop_index() {
      Some(loop_index) => loop_index,
      None => return,
    };

    let frame_index = match (self.frames.len() - 1).checked_sub(depth) {
      Some(frame_index) => frame_index,
      None => return,
    };

    let varies = if frame_index < loop_index {
      self.frames[loop_index].outer_varying.contains(&format!("{frame_index}:{name}"))
    } else {
      self.frames.get(frame_index).is_some_and(|frame| frame.varying.contains(name))
    };

    if varies {
      self.read_offsets.push(offset);
    }
  }

  fn assign(&mut self, targets: &[(String, usize)], value: Option<&PrismNode>, replaces: bool) {
    let reads_before = self.read_offsets.len();

    if let Some(value) = value {
      self.visit(value);
    }

    let varies = self.read_offsets.len() > reads_before;
    let loop_index = self.innermost_loop_index();

    for (name, depth) in targets {
      let frame_index = match (self.frames.len() - 1).checked_sub(*depth) {
        Some(frame_index) if frame_index < self.frames.len() => frame_index,
        _ => continue,
      };

      let outer_index = match loop_index {
        Some(loop_index) if frame_index < loop_index => Some(loop_index),
        _ => None,
      };

      let key = format!("{frame_index}:{name}");

      if varies {
        self.frames[frame_index].varying.insert(name.clone());

        if let Some(outer_index) = outer_index {
          self.frames[outer_index].outer_varying.insert(key);
        }
      } else if replaces {
        self.frames[frame_index].varying.remove(name);

        if let Some(outer_index) = outer_index {
          self.frames[outer_index].outer_varying.remove(&key);
        }
      }
    }
  }

  fn targets(&self, node: &PrismNode) -> Vec<(String, usize)> {
    if node.is("LocalVariableTargetNode") {
      return match node.name.as_ref() {
        Some(name) => vec![(name.clone(), node.depth.unwrap_or(0) as usize)],
        None => Vec::new(),
      };
    }

    node.children.iter().flat_map(|child| self.targets(child)).collect()
  }

  fn visit_children(&mut self, node: &PrismNode) {
    for child in &node.children {
      self.visit(child);
    }
  }

  fn visit(&mut self, node: &PrismNode) {
    match node.node_type.as_str() {
      "ProgramNode" | "LambdaNode" | "DefNode" | "ClassNode" | "ModuleNode" | "SingletonClassNode" => {
        let children: Vec<&PrismNode> = node.children.iter().collect();

        self.with_frame(HashSet::new(), false, &children);
      }

      "BlockNode" => {
        let parameters = node
          .field_location("opening_loc")
          .and_then(|(start, _)| self.parameters_by_opening.get(&start))
          .cloned();

        match parameters {
          Some(parameters) => {
            let body: Vec<&PrismNode> = node.field_one("body").into_iter().collect();

            self.with_frame(parameters.into_iter().collect(), true, &body);
          }

          None => {
            let children: Vec<&PrismNode> = node.children.iter().collect();

            self.with_frame(HashSet::new(), false, &children);
          }
        }
      }

      "LocalVariableReadNode" => {
        if let Some(name) = node.name.clone() {
          self.read(&name, node.depth.unwrap_or(0) as usize, node.start_offset);
        }
      }

      "ItLocalVariableReadNode" => self.read("it", 0, node.start_offset),

      "LocalVariableWriteNode" | "LocalVariableOperatorWriteNode" | "LocalVariableOrWriteNode" | "LocalVariableAndWriteNode" => {
        let replaces = node.is("LocalVariableWriteNode");

        let targets = match node.name.clone() {
          Some(name) => vec![(name, node.depth.unwrap_or(0) as usize)],
          None => Vec::new(),
        };

        let value = node.field_one("value").cloned();

        self.assign(&targets, value.as_ref(), replaces);
      }

      "MultiWriteNode" => {
        let mut targets: Vec<(String, usize)> = Vec::new();

        for child in node.field("lefts") {
          targets.extend(self.targets(child));
        }

        if let Some(rest) = node.field_one("rest") {
          targets.extend(self.targets(rest));
        }

        for child in node.field("rights") {
          targets.extend(self.targets(child));
        }

        let value = node.field_one("value").cloned();

        self.assign(&targets, value.as_ref(), true);
      }

      _ => self.visit_children(node),
    }
  }
}

struct IterationParameterCollector {
  source: String,
  parameters_by_opening: HashMap<usize, Vec<String>>,
}

impl Visitor for IterationParameterCollector {
  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    if let Some(opening) = node.block_opening.as_ref() {
      let declared: Vec<String> = node
        .block_arguments
        .iter()
        .filter_map(|argument| match argument {
          AnyNode::RubyParameterNode(parameter) => parameter.name.as_ref().map(|name| name.value.clone()),
          _ => None,
        })
        .filter(|name| !name.is_empty())
        .collect();

      let parameters = if declared.is_empty() {
        IMPLICIT_BLOCK_PARAMETERS.iter().map(|name| name.to_string()).collect()
      } else {
        declared
      };

      if let Some(offset) =
        crate::utils::source_slice::offset_of(&self.source, opening.location.required().start.line, opening.location.required().start.column)
      {
        self.parameters_by_opening.insert(offset, parameters);
      }
    }

    self.walk_erb_iteration_block_node(node);
  }
}

fn collect_loop_varying_reads(document: &DocumentNode) -> Option<Vec<usize>> {
  let source = document.source.as_ref()?.to_string();
  let program = document.prism()?;

  let mut iteration_blocks = IterationParameterCollector {
    source,
    parameters_by_opening: HashMap::new(),
  };

  iteration_blocks.visit_document_node(document);

  let mut collector = LoopVaryingReadCollector {
    read_offsets: Vec::new(),
    frames: Vec::new(),
    parameters_by_opening: &iteration_blocks.parameters_by_opening,
  };

  collector.visit(program);

  Some(collector.read_offsets)
}

fn is_erb_output(node: &AnyNode) -> bool {
  match node {
    AnyNode::ERBContentNode(erb) => erb
      .tag_opening
      .as_ref()
      .map(|token| token.value == "<%=" || token.value == "<%==")
      .unwrap_or(false),
    _ => false,
  }
}

/// Mirrors `hasDynamicOutput`, which counts ERB output tags and Ruby literals
/// that Action View helpers leave behind.
fn has_dynamic_output(children: &[AnyNode]) -> bool {
  children
    .iter()
    .any(|child| is_erb_output(child) || matches!(child, AnyNode::RubyLiteralNode(_)))
}

struct NoDuplicateIdsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  document_ids: HashSet<String>,
  tracker: ControlFlowTracker<HashSet<String>>,
  loop_variable_scopes: Vec<Vec<String>>,
  loop_varying_reads: Option<Vec<usize>>,
  source: Option<String>,
}

impl NoDuplicateIdsVisitor {
  fn fallback_child_indices(node: &HTMLElementNode) -> Vec<usize> {
    let name = match crate::utils::tag_utils::get_tag_name_from_element(node) {
      Some(name) => name.to_string(),
      None => return Vec::new(),
    };

    if !name.chars().next().is_some_and(|character| character.is_ascii_uppercase()) {
      return Vec::new();
    }

    if crate::rules::html_data::is_known_html_element(&name.to_lowercase()) {
      return Vec::new();
    }

    node
      .body
      .iter()
      .enumerate()
      .filter(|(_, child)| match child {
        AnyNode::HTMLElementNode(child) => crate::utils::tag_utils::get_tag_name_from_element(child) == Some("Fallback"),
        _ => false,
      })
      .map(|(index, _)| index)
      .collect()
  }

  fn visit_element_with_fallbacks(&mut self, node: &HTMLElementNode, fallbacks: &[usize]) {
    self.tracker.enter_control_flow(ControlFlowType::Conditional);

    if let Some(open_tag) = node.open_tag.as_ref() {
      match open_tag {
        herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag) => self.visit_html_open_tag_node(open_tag),

        herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLConditionalOpenTagNode(open_tag) => {
          self.visit_html_conditional_open_tag_node(open_tag)
        }

        herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(open_tag) => self.visit_erb_open_tag_node(open_tag),
      }
    }

    for (index, child) in node.body.iter().enumerate() {
      if !fallbacks.contains(&index) {
        self.visit_all(std::slice::from_ref(child));
      }
    }

    for index in fallbacks {
      if let Some(AnyNode::HTMLElementNode(fallback)) = node.body.get(*index) {
        self.tracker.enter_branch();
        self.walk_html_element_node(fallback);
        self.tracker.exit_branch();
      }
    }

    if let Some(close_tag) = node.close_tag.as_ref() {
      match close_tag {
        herb::union_types::ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLCloseTagNode(close_tag) => {
          self.visit_html_close_tag_node(close_tag)
        }

        herb::union_types::ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLOmittedCloseTagNode(close_tag) => {
          self.visit_html_omitted_close_tag_node(close_tag)
        }

        herb::union_types::ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLVirtualCloseTagNode(close_tag) => {
          self.visit_html_virtual_close_tag_node(close_tag)
        }

        herb::union_types::ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::ERBEndNode(close_tag) => {
          self.visit_erb_end_node(close_tag)
        }
      }
    }

    self.handle_exit_control_flow();
  }

  fn handle_exit_control_flow(&mut self) {
    if let Some(exit_info) = self.tracker.exit_control_flow() {
      if exit_info.was_conditional {
        if exit_info.returning_to_top_level {
          for id in &exit_info.values {
            self.document_ids.insert(id.clone());
          }
        } else {
          for id in exit_info.values {
            self.tracker.control_flow_values.insert(id);
          }
        }
      }
    }
  }

  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn add_hint(&mut self, message: String, location: herb::Location) {
    self
      .offenses
      .push(UnboundOffense::with_severity(self.rule_name, message, location, Severity::Hint));
  }

  /// Whether the id embeds a local that changes on every pass of the enclosing
  /// iteration, as the loop-varying read analysis sees it.
  fn varies_per_iteration(&self, attribute: &HTMLAttributeNode) -> bool {
    let reads = match self.loop_varying_reads.as_ref() {
      Some(reads) => reads,
      None => return true,
    };

    let children = match attribute.value.as_ref() {
      Some(value) => &value.children,
      None => return false,
    };

    children.iter().any(|child| {
      if !is_erb_output(child) && !matches!(child, AnyNode::RubyLiteralNode(_)) {
        return false;
      }

      let location = child.location().required();
      let source = match self.source.as_ref() {
        Some(source) => source,
        None => return false,
      };

      let start = crate::utils::source_slice::offset_of(source, location.start.line, location.start.column);
      let end = crate::utils::source_slice::offset_of(source, location.end.line, location.end.column);

      match (start, end) {
        (Some(start), Some(end)) => reads.iter().any(|offset| *offset >= start && *offset < end),
        _ => false,
      }
    })
  }

  fn check_attribute(&mut self, attribute: &HTMLAttributeNode) {
    if attribute.value.is_none() || attribute.name.is_none() || get_static_attribute_name(attribute).as_deref() != Some("id") {
      return;
    }

    let children = &attribute.value.as_ref().unwrap().children;
    let is_dynamic = has_dynamic_output(children);

    let identifier = if is_dynamic {
      print_output_content(children)
    } else {
      match get_validatable_static_content(children) {
        Some(value) => value,
        None => return,
      }
    };

    if identifier.is_empty() || (!identifier.is_empty() && identifier.trim().is_empty()) {
      return;
    }

    let location = attribute.location.clone();

    if !self.tracker.is_in_control_flow {
      self.handle_global_id(&identifier, location.required(), is_dynamic);

      return;
    }

    if self.tracker.current_control_flow_type == Some(ControlFlowType::Loop) {
      self.handle_loop_id(&identifier, location.required(), is_dynamic, attribute);
    } else {
      self.handle_conditional_id(&identifier, location.required(), is_dynamic);
    }

    self.tracker.current_branch_values.insert(identifier);
  }

  fn handle_loop_id(&mut self, identifier: &str, location: herb::Location, is_dynamic: bool, attribute: &HTMLAttributeNode) {
    if self.tracker.current_branch_values.contains(identifier) {
      if is_dynamic {
        self.add_hint(
          format!(
            "Potential duplicate ID `{identifier}` found within the same loop iteration. If this expression evaluates to the same value, IDs must be unique."
          ),
          location,
        );
      } else {
        self.add_offense(
          format!("Duplicate ID `{identifier}` found within the same loop iteration. IDs must be unique within the same loop iteration."),
          location,
        );
      }

      return;
    }

    if !is_dynamic {
      self.add_offense(format!("Duplicate ID `{identifier}` found. IDs must be unique within a document."), location);

      return;
    }

    if !self.loop_variable_scopes.is_empty() && !self.varies_per_iteration(attribute) {
      self.add_offense(format!("Duplicate ID `{identifier}` found. IDs must be unique within a document."), location);
    }
  }

  fn handle_conditional_id(&mut self, identifier: &str, location: herb::Location, is_dynamic: bool) {
    if self.tracker.current_branch_values.contains(identifier) {
      if is_dynamic {
        self.add_hint(
          format!("Potential duplicate ID `{identifier}` found within the same control flow branch. If this expression evaluates to the same value, IDs must be unique."),
          location,
        );
      } else {
        self.add_offense(
          format!("Duplicate ID `{identifier}` found within the same control flow branch. IDs must be unique within the same control flow branch."),
          location,
        );
      }

      return;
    }

    if !is_dynamic && self.document_ids.contains(identifier) {
      self.add_offense(format!("Duplicate ID `{identifier}` found. IDs must be unique within a document."), location);

      return;
    }

    if !is_dynamic {
      self.tracker.control_flow_values.insert(identifier.to_string());
    }
  }

  fn handle_global_id(&mut self, identifier: &str, location: herb::Location, is_dynamic: bool) {
    if self.document_ids.contains(identifier) {
      if is_dynamic {
        self.add_hint(
          format!("Potential duplicate ID `{identifier}` found. If this expression evaluates to the same value, IDs must be unique within a document."),
          location,
        );
      } else {
        self.add_offense(format!("Duplicate ID `{identifier}` found. IDs must be unique within a document."), location);
      }

      return;
    }

    self.document_ids.insert(identifier.to_string());
  }

  /// A `<template>` holds a document fragment of its own, so ids inside it do
  /// not collide with the surrounding document.
  fn visit_template_element_node(&mut self, node: &HTMLElementNode) {
    if let Some(herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag)) = node.open_tag.as_ref() {
      self.visit_html_open_tag_node(open_tag);
    }

    let previous_document_ids = std::mem::take(&mut self.document_ids);
    let previous_branch_values = std::mem::take(&mut self.tracker.current_branch_values);
    let previous_control_flow_values = std::mem::take(&mut self.tracker.control_flow_values);
    let previous_is_in_control_flow = self.tracker.is_in_control_flow;
    let previous_control_flow_type = self.tracker.current_control_flow_type;

    self.tracker.is_in_control_flow = false;
    self.tracker.current_control_flow_type = None;

    for child in &node.body {
      self.visit(child);
    }

    self.document_ids = previous_document_ids;
    self.tracker.current_branch_values = previous_branch_values;
    self.tracker.control_flow_values = previous_control_flow_values;
    self.tracker.is_in_control_flow = previous_is_in_control_flow;
    self.tracker.current_control_flow_type = previous_control_flow_type;

    if let Some(herb::union_types::ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLCloseTagNode(close_tag)) =
      node.close_tag.as_ref()
    {
      self.visit_html_close_tag_node(close_tag);
    }
  }
}

impl Visitor for NoDuplicateIdsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    if get_tag_local_name(node).as_deref() == Some("template") {
      self.visit_template_element_node(node);

      return;
    }

    let fallbacks = Self::fallback_child_indices(node);

    if !fallbacks.is_empty() {
      self.visit_element_with_fallbacks(node, &fallbacks);

      return;
    }

    self.walk_html_element_node(node);
  }

  fn visit_html_attribute_node(&mut self, node: &HTMLAttributeNode) {
    self.check_attribute(node);
  }

  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    let declared: Vec<String> = node
      .block_arguments
      .iter()
      .filter_map(|argument| match argument {
        AnyNode::RubyParameterNode(parameter) => parameter.name.as_ref().map(|name| name.value.clone()),
        _ => None,
      })
      .collect();

    let names = if declared.is_empty() {
      IMPLICIT_BLOCK_PARAMETERS.iter().map(|name| name.to_string()).collect()
    } else {
      declared
    };

    self.tracker.enter_control_flow(ControlFlowType::Loop);
    self.loop_variable_scopes.push(names);

    self.walk_erb_iteration_block_node(node);

    self.loop_variable_scopes.pop();
    self.handle_exit_control_flow();
  }

  impl_control_flow_visitor!(NoDuplicateIdsVisitor, tracker);
}

impl Rule for HTMLNoDuplicateIdsRule {
  fn name(&self) -> &'static str {
    "html-no-duplicate-ids"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.4.1")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      iteration_nodes: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HTMLNoDuplicateIdsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoDuplicateIdsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      document_ids: HashSet::new(),
      tracker: ControlFlowTracker::new(),
      loop_variable_scopes: Vec::new(),
      loop_varying_reads: collect_loop_varying_reads(&result.value),
      source: result.value.source.as_ref().map(|source| source.to_string()),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
