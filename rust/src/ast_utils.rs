use crate::nodes::{AnyNode, ERBContentNode, ERBNode, HTMLAttributeNameNode, LiteralNode, WhitespaceNode};
use crate::{Location, Range, Token};

pub const SYNTHETIC_TOKEN_TYPE: &str = "TOKEN_SYNTHETIC";

pub fn create_synthetic_token(value: &str) -> Token {
  create_synthetic_token_with_type(value, SYNTHETIC_TOKEN_TYPE)
}

pub fn create_synthetic_token_with_type(value: &str, token_type: &str) -> Token {
  Token::new(token_type.to_string(), value.to_string(), Location::zero(), Range::zero())
}

pub fn create_literal(content: &str) -> LiteralNode {
  LiteralNode {
    node_type: "AST_LITERAL_NODE".to_string(),
    location: Some(Location::zero()),
    errors: Vec::new(),
    content: content.to_string(),
  }
}

pub fn create_whitespace_node() -> WhitespaceNode {
  WhitespaceNode {
    node_type: "AST_WHITESPACE_NODE".to_string(),
    location: Some(Location::zero()),
    errors: Vec::new(),
    value: Some(create_synthetic_token(" ")),
  }
}

pub fn create_erb_output_node(expression: &str) -> ERBContentNode {
  create_erb_node(expression, "<%=", "%>")
}

pub fn create_erb_silent_node(expression: &str) -> ERBContentNode {
  create_erb_node(expression, "<%", "%>")
}

pub fn create_erb_node(expression: &str, tag_opening: &str, tag_closing: &str) -> ERBContentNode {
  ERBContentNode {
    node_type: "AST_ERB_CONTENT_NODE".to_string(),
    location: Some(Location::zero()),
    errors: Vec::new(),
    tag_opening: Some(create_synthetic_token(tag_opening)),
    content: Some(create_synthetic_token(expression)),
    tag_closing: Some(create_synthetic_token(tag_closing)),
    parsed: false,
    valid: true,
    prism_node: None,
    source: None,
    #[cfg(feature = "prism")]
    prism_cache: std::sync::OnceLock::new(),
  }
}

pub fn get_static_string_from_nodes(nodes: &[AnyNode]) -> Option<String> {
  let mut content = String::new();

  for node in nodes {
    match node {
      AnyNode::LiteralNode(literal) => content.push_str(&literal.content),
      _ => return None,
    }
  }

  Some(content)
}

pub fn get_static_attribute_name(node: &HTMLAttributeNameNode) -> Option<String> {
  get_static_string_from_nodes(&node.children)
}

pub fn is_erb_output_node(node: &dyn ERBNode) -> bool {
  match node.tag_opening() {
    Some(token) => token.value == "<%=" || token.value == "<%==",
    None => false,
  }
}
