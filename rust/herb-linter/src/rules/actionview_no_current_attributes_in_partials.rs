use std::collections::HashSet;

use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::file_utils::is_partial_file;
use crate::utils::source_slice::{location_from_offset, offset_of, substring_from_byte_offset};

use herb::nodes::{AnyNode, ERBStrictLocalsNode, RubyParameterNode};
use herb::prism::PrismNode;
use herb::ruby_keywords::is_ruby_keyword;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct ActionViewNoCurrentAttributesInPartialsRule;

const COMPARISON_OPERATORS: &[&str] = &["==", "!=", "<=", ">=", "==="];

const ATTRIBUTE_WRITE_NODES: &[&str] = &["CallOrWriteNode", "CallAndWriteNode", "CallOperatorWriteNode", "CallTargetNode"];

const INDEX_WRITE_NODES: &[&str] = &["IndexOrWriteNode", "IndexAndWriteNode", "IndexOperatorWriteNode", "IndexTargetNode"];

#[derive(Clone, Copy, PartialEq, Eq)]
enum CurrentUsage {
  Read,
  Write,
  Reference,
}

struct CurrentReference {
  usage: CurrentUsage,
  attribute: Option<String>,
  start_offset: usize,
  length: usize,
  local: Option<String>,
}

fn is_setter_name(name: Option<&str>) -> bool {
  match name {
    Some(name) => name.ends_with('=') && !COMPARISON_OPERATORS.contains(&name),
    None => false,
  }
}

fn local_variable_name(attribute: Option<&str>) -> Option<&str> {
  let attribute = attribute?;
  let mut characters = attribute.chars();

  match characters.next() {
    Some(first) if first.is_ascii_lowercase() || first == '_' => {}
    _ => return None,
  }

  if !characters.all(|character| character.is_ascii_alphanumeric() || character == '_') {
    return None;
  }

  if is_ruby_keyword(attribute) {
    return None;
  }

  Some(attribute)
}

fn is_current_constant(node: Option<&PrismNode>) -> bool {
  match node {
    Some(node) => node.name.as_deref() == Some("Current") && (node.is("ConstantReadNode") || node.is("ConstantPathNode")),
    None => false,
  }
}

/// `Current` is only ever one node per source position, so its span identifies
/// it the way object identity does in the JavaScript rule.
fn constant_key(node: &PrismNode) -> (usize, usize) {
  (node.start_offset, node.end_offset)
}

#[derive(Default)]
struct CurrentReferenceCollector {
  references: Vec<CurrentReference>,
  handled_constants: HashSet<(usize, usize)>,
}

impl CurrentReferenceCollector {
  fn collect(&mut self, node: &PrismNode) {
    self.collect_node(node);

    for child in &node.children {
      self.collect(child);
    }
  }

  fn collect_node(&mut self, node: &PrismNode) {
    {
      match node.node_type.as_str() {
        "CallNode" => {
          let usage = if is_setter_name(node.name.as_deref()) {
            CurrentUsage::Write
          } else {
            CurrentUsage::Read
          };

          self.collect_attribute_access(node, usage, node.name.clone());
        }

        node_type if ATTRIBUTE_WRITE_NODES.contains(&node_type) => self.collect_attribute_access(node, CurrentUsage::Write, None),

        node_type if INDEX_WRITE_NODES.contains(&node_type) => self.collect_index_access(node),

        "ConstantReadNode" => self.collect_reference(node),

        "ConstantPathNode" => {
          if let Some(parent) = node.field_one("parent") {
            if is_current_constant(Some(parent)) {
              self.handled_constants.insert(constant_key(parent));
            }
          }

          self.collect_reference(node);
        }

        _ => {}
      }
    }
  }

  fn collect_attribute_access(&mut self, node: &PrismNode, usage: CurrentUsage, attribute: Option<String>) {
    let receiver = match node.receiver() {
      Some(receiver) if is_current_constant(Some(receiver)) => receiver,
      _ => return,
    };

    let message = match node.field_location("message_loc") {
      Some(message) => message,
      None => return,
    };

    self.handled_constants.insert(constant_key(receiver));

    let start_offset = receiver.start_offset;

    self.references.push(CurrentReference {
      usage,
      attribute,
      start_offset,
      length: message.1.saturating_sub(start_offset),
      local: None,
    });
  }

  fn collect_index_access(&mut self, node: &PrismNode) {
    let receiver = match node.receiver() {
      Some(receiver) if is_current_constant(Some(receiver)) => receiver,
      _ => return,
    };

    let closing = match node.field_location("closing_loc") {
      Some(closing) => closing,
      None => return,
    };

    self.handled_constants.insert(constant_key(receiver));

    let start_offset = receiver.start_offset;

    self.references.push(CurrentReference {
      usage: CurrentUsage::Write,
      attribute: None,
      start_offset,
      length: closing.1.saturating_sub(start_offset),
      local: None,
    });
  }

  fn collect_reference(&mut self, node: &PrismNode) {
    if !is_current_constant(Some(node)) || self.handled_constants.contains(&constant_key(node)) {
      return;
    }

    self.references.push(CurrentReference {
      usage: CurrentUsage::Reference,
      attribute: None,
      start_offset: node.start_offset,
      length: node.end_offset.saturating_sub(node.start_offset),
      local: None,
    });
  }
}

/// A `Current` reference in a strict-locals default renders on every call that
/// leaves the local out, so the defaults are collected alongside the template's
/// own Ruby.
struct StrictLocalsDefaultCollector<'source> {
  source: &'source str,
  references: Vec<CurrentReference>,
}

impl StrictLocalsDefaultCollector<'_> {
  fn collect_default(&mut self, local: &RubyParameterNode) {
    let default_value = match local.default_value.as_ref() {
      Some(default_value) => default_value,
      None => return,
    };

    let name = match local.name.as_ref() {
      Some(name) => name.value.clone(),
      None => return,
    };

    let location = match default_value.location.as_ref() {
      Some(location) => location,
      None => return,
    };

    let program = match parse_ruby(&default_value.content) {
      Some(program) => program,
      None => return,
    };

    let default_start_offset = match offset_of(self.source, location.start.line, location.start.column) {
      Some(offset) => offset,
      None => return,
    };

    let mut collector = CurrentReferenceCollector::default();

    collector.collect(&program);

    for reference in collector.references {
      self.references.push(CurrentReference {
        start_offset: default_start_offset + reference.start_offset,
        local: Some(name.clone()),
        ..reference
      });
    }
  }
}

impl Visitor for StrictLocalsDefaultCollector<'_> {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    for local in &node.locals {
      if let AnyNode::RubyParameterNode(local) = local {
        self.collect_default(local);
      }
    }
  }
}

fn parse_ruby(source: &str) -> Option<PrismNode> {
  let result = herb::parse_ruby(source).ok()?;

  herb::prism::deserialize(&result.serialize(), source)
}

impl Rule for ActionViewNoCurrentAttributesInPartialsRule {
  fn name(&self) -> &'static str {
    "actionview-no-current-attributes-in-partials"
  }

  fn frameworks(&self) -> Option<&'static [herb_config::Framework]> {
    Some(&[herb_config::Framework::ActionView])
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ActionViewNoCurrentAttributesInPartialsRule {
  fn message_for(&self, reference: &CurrentReference, expression: &str) -> String {
    let advice = match local_variable_name(reference.attribute.as_deref()) {
      Some(local) => format!("Pass `{local}` in as a local instead"),
      None => "Pass the value in as a local instead".to_string(),
    };

    match reference.usage {
      CurrentUsage::Read => format!(
        "Avoid reading `{expression}` in partials. {advice}, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast."
      ),
      CurrentUsage::Write => format!(
        "Avoid assigning `{expression}` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it."
      ),
      CurrentUsage::Reference => format!(
        "Avoid referencing `{expression}` in partials. Pass the values the partial needs in as locals, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast."
      ),
    }
  }

  fn default_message_for(&self, reference: &CurrentReference, expression: &str) -> String {
    let local = match (&reference.local, reference.usage) {
      (Some(local), CurrentUsage::Read) => local,
      _ => return self.message_for(reference, expression),
    };

    format!(
      "Avoid defaulting `{local}` to `{expression}` in partials. Make `{local}` a required local and pass it from the caller, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast."
    )
  }
}

impl ParserRule for ActionViewNoCurrentAttributesInPartialsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    if !context.file_name.as_deref().map(is_partial_file).unwrap_or(false) {
      return Vec::new();
    }

    let source = if context.source.is_empty() { &result.source } else { &context.source };

    let prism_node = match result.value.prism() {
      Some(prism_node) if !source.is_empty() => prism_node,
      _ => return Vec::new(),
    };

    let mut collector = CurrentReferenceCollector::default();

    collector.collect(prism_node);

    let mut offenses: Vec<UnboundOffense> = collector
      .references
      .iter()
      .map(|reference| {
        let expression = substring_from_byte_offset(source, reference.start_offset, reference.length);

        UnboundOffense::new(
          self.name(),
          self.message_for(reference, &expression),
          location_from_offset(source, reference.start_offset, reference.start_offset + reference.length),
        )
      })
      .collect();

    let mut defaults = StrictLocalsDefaultCollector {
      source,
      references: Vec::new(),
    };

    defaults.visit_document_node(&result.value);

    for reference in &defaults.references {
      let expression = substring_from_byte_offset(source, reference.start_offset, reference.length);

      offenses.push(UnboundOffense::new(
        self.name(),
        self.default_message_for(reference, &expression),
        location_from_offset(source, reference.start_offset, reference.start_offset + reference.length),
      ));
    }

    offenses
  }
}
