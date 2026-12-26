use std::collections::BTreeSet;

use herb::prism::PrismNode;

use super::named_reference::NamedReference;

const LOCAL_VARIABLE_READ: &str = "LocalVariableReadNode";
const CALL_NODE: &str = "CallNode";
const REQUIRED_PARAMETER: &str = "RequiredParameterNode";
const OPTIONAL_PARAMETER: &str = "OptionalParameterNode";
const BLOCK_PARAMETER: &str = "BlockParameterNode";
const REST_PARAMETER: &str = "RestParameterNode";
const LOCAL_VARIABLE_TARGET: &str = "LocalVariableTargetNode";

const LOCAL_WRITE_NODES: [&str; 4] = [
  "LocalVariableWriteNode",
  "LocalVariableAndWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableOperatorWriteNode",
];

const SCOPE_NODES: [&str; 3] = ["BlockNode", "LambdaNode", "DefNode"];
const PARAMETER_CONTAINERS: [&str; 2] = ["BlockParametersNode", "ParametersNode"];

const SIGIL_PARAMETERS: [&str; 2] = [BLOCK_PARAMETER, REST_PARAMETER];

#[derive(Debug, Default)]
pub struct ReferenceCollector {
  pub local_reads: Vec<NamedReference>,
  pub bare_calls: Vec<NamedReference>,
  pub parameters: Vec<NamedReference>,
  pub assignments: Vec<NamedReference>,
  pub shadowed_offsets: BTreeSet<usize>,
  enclosing_parameters: Vec<String>,
}

impl ReferenceCollector {
  pub fn new(program: &PrismNode) -> Self {
    let mut collector = Self::default();
    collector.walk(program);

    collector
  }

  fn walk(&mut self, node: &PrismNode) {
    self.record(node);

    let enclosing_count = self.enclosing_parameters.len();

    if SCOPE_NODES.contains(&node.node_type.as_str()) {
      for child in &node.children {
        if PARAMETER_CONTAINERS.contains(&child.node_type.as_str()) {
          collect_parameter_names(child, &mut self.enclosing_parameters);
        }
      }
    }

    for child in &node.children {
      self.walk(child);
    }

    self.enclosing_parameters.truncate(enclosing_count);
  }

  fn mark_shadowed(&mut self, reference: &NamedReference) {
    if self.enclosing_parameters.contains(&reference.name) {
      self.shadowed_offsets.insert(reference.start_offset);
    }
  }

  fn record(&mut self, node: &PrismNode) {
    self.record_read(node);
    self.record_binding(node);
  }

  fn record_read(&mut self, node: &PrismNode) {
    if node.is(LOCAL_VARIABLE_READ) {
      if let Some(reference) = whole_node(node) {
        self.mark_shadowed(&reference);
        self.local_reads.push(reference);
      }
    } else if node.is(CALL_NODE) && bare_call(node) {
      if let Some(reference) = whole_node(node) {
        self.bare_calls.push(reference);
      }
    }
  }

  fn record_binding(&mut self, node: &PrismNode) {
    if node.is(REQUIRED_PARAMETER) || node.is(LOCAL_VARIABLE_TARGET) {
      if let Some(reference) = whole_node(node) {
        self.parameters_or_assignments(node, reference);
      }

      return;
    }

    if node.is(OPTIONAL_PARAMETER) || SIGIL_PARAMETERS.contains(&node.node_type.as_str()) || LOCAL_WRITE_NODES.contains(&node.node_type.as_str()) {
      let Some(name) = node.name.clone() else {
        return;
      };

      let offset = if SIGIL_PARAMETERS.contains(&node.node_type.as_str()) {
        node.start_offset + 1
      } else {
        node.start_offset
      };

      let length = name.len();
      let reference = NamedReference::new(name, offset, length);

      self.parameters_or_assignments(node, reference);
    }
  }

  fn parameters_or_assignments(&mut self, node: &PrismNode, reference: NamedReference) {
    self.mark_shadowed(&reference);

    if node.is(LOCAL_VARIABLE_TARGET) || LOCAL_WRITE_NODES.contains(&node.node_type.as_str()) {
      self.assignments.push(reference);
    } else {
      self.parameters.push(reference);
    }
  }
}

fn collect_parameter_names(node: &PrismNode, names: &mut Vec<String>) {
  if node.node_type.ends_with("ParameterNode") || node.is("BlockLocalVariableNode") {
    names.extend(node.name.clone());
  }

  for child in &node.children {
    collect_parameter_names(child, names);
  }
}

fn whole_node(node: &PrismNode) -> Option<NamedReference> {
  let name = node.name.clone()?;
  let length = name.len();

  Some(NamedReference::new(name, node.start_offset, length))
}

fn bare_call(node: &PrismNode) -> bool {
  node.receiver().is_none() && !node.has_block && node.children.is_empty() && !node.name.as_ref().is_some_and(|name| name.ends_with('='))
}
