use herb::ast_utils::{create_erb_output_node, create_synthetic_token, create_whitespace_node};
use herb::nodes::{AnyNode, HTMLAttributeNode, HTMLAttributeValueNode, HTMLCloseTagNode, HTMLElementNode, HTMLOpenTagNode};
use herb::union_types::{
  ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode, ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode,
};
use herb::MutationVisitor;

use crate::ast_rewriter::ASTRewriter;
use crate::context::RewriteContext;
use crate::error::RewriteError;

fn whitespace() -> AnyNode {
  AnyNode::WhitespaceNode(Box::new(create_whitespace_node()))
}

fn normalize_equals(attribute: &mut HTMLAttributeNode) {
  if let Some(equals) = &attribute.equals {
    if equals.value != "=" {
      attribute.equals = Some(create_synthetic_token("="));
    }
  }
}

fn transform_attribute_value(value: &mut HTMLAttributeValueNode) {
  let has_ruby_literal = value.children.iter().any(|child| matches!(child, AnyNode::RubyLiteralNode(_)));

  if has_ruby_literal {
    value.children = std::mem::take(&mut value.children)
      .into_iter()
      .map(|child| match child {
        AnyNode::RubyLiteralNode(literal) => {
          let mut erb = create_erb_output_node(&format!(" {} ", literal.content));
          erb.location = literal.location;

          AnyNode::ERBContentNode(Box::new(erb))
        }

        other => other,
      })
      .collect();
  }

  if !value.quoted {
    value.quoted = true;
    value.open_quote = Some(create_synthetic_token("\""));
    value.close_quote = Some(create_synthetic_token("\""));
  }
}

struct ActionViewTagHelperToHTMLVisitor {
  shallow: bool,
  include_body: bool,
}

impl ActionViewTagHelperToHTMLVisitor {
  fn new(shallow: bool, include_body: bool) -> Self {
    Self { shallow, include_body }
  }
}

impl MutationVisitor for ActionViewTagHelperToHTMLVisitor {
  fn visit_html_open_tag_node(&mut self, node: &mut HTMLOpenTagNode) {
    let children = std::mem::take(&mut node.children);
    let whitespace_flags: Vec<bool> = children.iter().map(|child| matches!(child, AnyNode::WhitespaceNode(_))).collect();

    let mut new_children: Vec<AnyNode> = Vec::with_capacity(children.len());

    for (index, child) in children.into_iter().enumerate() {
      match child {
        AnyNode::HTMLAttributeNode(mut attribute) => {
          normalize_equals(&mut attribute);

          if let Some(value) = attribute.value.as_mut() {
            transform_attribute_value(value);
          }

          if index == 0 || !whitespace_flags[index - 1] {
            new_children.push(whitespace());
          }

          new_children.push(AnyNode::HTMLAttributeNode(attribute));
        }

        other => new_children.push(other),
      }
    }

    node.children = new_children;

    self.walk_html_open_tag_node(node);
  }

  fn visit_html_element_node(&mut self, node: &mut HTMLElementNode) {
    if node.element_source.is_empty() {
      self.walk_html_element_node(node);

      return;
    }

    let open_tag = match node.open_tag.take() {
      Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(open_tag)) => open_tag,

      other => {
        node.open_tag = other;
        self.walk_html_element_node(node);

        return;
      }
    };

    let tag_name = match open_tag.tag_name.clone() {
      Some(tag_name) => tag_name,

      None => {
        node.open_tag = Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::ERBOpenTagNode(open_tag));
        self.walk_html_element_node(node);

        return;
      }
    };

    let mut html_children: Vec<AnyNode> = Vec::new();

    for child in open_tag.children.into_iter() {
      match child {
        AnyNode::RubyHTMLAttributesSplatNode(splat) => {
          html_children.push(whitespace());
          html_children.push(AnyNode::ERBContentNode(Box::new(create_erb_output_node(&format!(" {} ", splat.content)))));
        }

        AnyNode::HTMLAttributeNode(mut attribute) => {
          html_children.push(whitespace());

          normalize_equals(&mut attribute);

          if let Some(value) = attribute.value.as_mut() {
            transform_attribute_value(value);
          }

          html_children.push(AnyNode::HTMLAttributeNode(attribute));
        }

        _ => html_children.push(whitespace()),
      }
    }

    let html_open_tag = HTMLOpenTagNode {
      node_type: "AST_HTML_OPEN_TAG_NODE".to_string(),
      location: open_tag.location,
      errors: Vec::new(),
      tag_opening: Some(create_synthetic_token("<")),
      tag_name: Some(create_synthetic_token(&tag_name.value)),
      tag_closing: Some(create_synthetic_token(if node.is_void { " />" } else { ">" })),
      children: html_children,
      is_void: node.is_void,
    };

    node.open_tag = Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(Box::new(
      html_open_tag,
    )));

    if node.is_void {
      node.close_tag = None;
    } else if let Some(close_tag) = &node.close_tag {
      let html_close_tag = HTMLCloseTagNode {
        node_type: "AST_HTML_CLOSE_TAG_NODE".to_string(),
        location: close_tag.location().copied(),
        errors: Vec::new(),
        tag_opening: Some(create_synthetic_token("</")),
        tag_name: Some(create_synthetic_token(&tag_name.value)),
        children: Vec::new(),
        tag_closing: Some(create_synthetic_token(">")),
      };

      node.close_tag = Some(ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLCloseTagNode(Box::new(html_close_tag)));
    }

    node.element_source = "HTML".to_string();

    if !self.include_body {
      node.body = Vec::new();

      return;
    }

    node.body = std::mem::take(&mut node.body)
      .into_iter()
      .map(|child| match child {
        AnyNode::RubyLiteralNode(literal) => {
          let mut erb = create_erb_output_node(&format!(" {} ", literal.content));
          erb.location = literal.location;

          AnyNode::ERBContentNode(Box::new(erb))
        }

        mut other => {
          if !self.shallow {
            self.visit(&mut other);
          }

          other
        }
      })
      .collect();
  }
}

#[derive(Debug, Default)]
pub struct ActionViewTagHelperToHTMLRewriter;

impl ActionViewTagHelperToHTMLRewriter {
  pub fn new() -> Self {
    Self
  }
}

impl ASTRewriter for ActionViewTagHelperToHTMLRewriter {
  fn name(&self) -> &str {
    "action-view-tag-helper-to-html"
  }

  fn description(&self) -> &str {
    "Converts ActionView tag helpers to raw HTML elements"
  }

  fn rewrite(&mut self, node: &mut AnyNode, context: &RewriteContext) -> Result<(), RewriteError> {
    let shallow = context.boolean("shallow").unwrap_or(false);
    let include_body = context.boolean("include_body").unwrap_or(true);

    let mut visitor = ActionViewTagHelperToHTMLVisitor::new(shallow, include_body);

    visitor.visit(node);

    Ok(())
  }
}
