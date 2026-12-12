use herb::ast_utils::{create_erb_node, create_literal, is_erb_output_node};
use herb::nodes::{AnyNode, ERBContentNode, HTMLAttributeValueNode};
use herb::prism::PrismNode;
use herb::MutationVisitor;

use crate::ast_rewriter::ASTRewriter;
use crate::context::RewriteContext;
use crate::error::RewriteError;

const STRING_NODE_TYPE: &str = "StringNode";
const INTERPOLATED_STRING_NODE_TYPE: &str = "InterpolatedStringNode";
const EMBEDDED_STATEMENTS_NODE_TYPE: &str = "EmbeddedStatementsNode";

const EMBEDDED_STATEMENTS_OPENING: &str = "#{";
const EMBEDDED_STATEMENTS_CLOSING: &str = "}";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReplacementPart {
  Text { content: String },

  Expression { expression: String },
}

pub fn is_string_output_node(prism_node: &PrismNode) -> bool {
  prism_node.is(STRING_NODE_TYPE) || prism_node.is(INTERPOLATED_STRING_NODE_TYPE)
}

pub fn extract_string_content(string_node: &PrismNode) -> String {
  string_node.unescaped.clone().unwrap_or_default()
}

pub fn extract_expression_source(embedded_node: &PrismNode, source: &str) -> Option<String> {
  let start = embedded_node.start_offset + EMBEDDED_STATEMENTS_OPENING.len();
  let end = embedded_node.end_offset.checked_sub(EMBEDDED_STATEMENTS_CLOSING.len())?;

  if start > end {
    return None;
  }

  source.get(start..end).map(|expression| expression.to_string())
}

pub fn extract_replacement_parts(prism_node: &PrismNode, source: &str) -> Option<Vec<ReplacementPart>> {
  if prism_node.is(STRING_NODE_TYPE) {
    return Some(vec![ReplacementPart::Text {
      content: extract_string_content(prism_node),
    }]);
  }

  if prism_node.is(INTERPOLATED_STRING_NODE_TYPE) {
    if prism_node.children.is_empty() {
      return None;
    }

    let mut replacement_parts: Vec<ReplacementPart> = Vec::new();

    for part in &prism_node.children {
      if part.is(STRING_NODE_TYPE) {
        let content = extract_string_content(part);

        if !content.is_empty() {
          replacement_parts.push(ReplacementPart::Text { content });
        }
      } else if part.is(EMBEDDED_STATEMENTS_NODE_TYPE) {
        if let Some(expression) = extract_expression_source(part, source) {
          if !expression.is_empty() {
            replacement_parts.push(ReplacementPart::Expression { expression });
          }
        }
      }
    }

    return if replacement_parts.is_empty() { None } else { Some(replacement_parts) };
  }

  None
}

fn is_safe_to_inline(parts: &[ReplacementPart]) -> bool {
  parts.iter().all(|part| match part {
    ReplacementPart::Text { content } => !content.contains('<') && !content.contains('&'),
    ReplacementPart::Expression { .. } => true,
  })
}

fn replacement_nodes(node: &ERBContentNode) -> Option<Vec<AnyNode>> {
  if !is_erb_output_node(node) {
    return None;
  }

  let prism_node = node.prism()?;
  let source = node.source.as_ref()?;

  if !is_string_output_node(prism_node) {
    return None;
  }

  let replacement_parts = extract_replacement_parts(prism_node, source)?;

  if !is_safe_to_inline(&replacement_parts) {
    return None;
  }

  let tag_opening = node.tag_opening.as_ref().map(|token| token.value.as_str()).unwrap_or("<%=");
  let tag_closing = node.tag_closing.as_ref().map(|token| token.value.as_str()).unwrap_or("%>");

  let nodes = replacement_parts
    .into_iter()
    .map(|part| match part {
      ReplacementPart::Text { content } => AnyNode::LiteralNode(Box::new(create_literal(&content))),

      ReplacementPart::Expression { expression } => {
        AnyNode::ERBContentNode(Box::new(create_erb_node(&format!(" {} ", expression.trim()), tag_opening, tag_closing)))
      }
    })
    .collect();

  Some(nodes)
}

#[derive(Default)]
struct ERBStringToDirectOutputVisitor {
  inside_unquoted_attribute_value: bool,
}

impl MutationVisitor for ERBStringToDirectOutputVisitor {
  fn visit_html_attribute_value_node(&mut self, node: &mut HTMLAttributeValueNode) {
    let previous = self.inside_unquoted_attribute_value;

    self.inside_unquoted_attribute_value = !node.quoted;

    self.walk_html_attribute_value_node(node);

    self.inside_unquoted_attribute_value = previous;
  }

  fn visit_all(&mut self, nodes: &mut Vec<AnyNode>) {
    let mut index = 0;

    while index < nodes.len() {
      let replacement = match &nodes[index] {
        AnyNode::ERBContentNode(node) if !self.inside_unquoted_attribute_value => replacement_nodes(node),
        _ => None,
      };

      match replacement {
        Some(replacement) => {
          let count = replacement.len();

          nodes.splice(index..index + 1, replacement).for_each(drop);

          index += count;
        }

        None => {
          self.visit(&mut nodes[index]);

          index += 1;
        }
      }
    }
  }
}

#[derive(Debug, Default)]
pub struct ERBStringToDirectOutputRewriter;

impl ERBStringToDirectOutputRewriter {
  pub fn new() -> Self {
    Self
  }
}

impl ASTRewriter for ERBStringToDirectOutputRewriter {
  fn name(&self) -> &str {
    "erb-string-to-direct-output"
  }

  fn description(&self) -> &str {
    "Replaces ERB string output with direct text and expression tags"
  }

  fn rewrite(&mut self, node: &mut AnyNode, _context: &RewriteContext) -> Result<(), RewriteError> {
    let mut visitor = ERBStringToDirectOutputVisitor::default();

    visitor.visit(node);

    Ok(())
  }
}
