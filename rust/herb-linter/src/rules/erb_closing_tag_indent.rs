use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::substring_from_byte_offset;

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::{ParseResult, Token, Visitor};
use herb_config::{Severity, SeverityConfig};

const STRING_LIKE_TYPES: &[&str] = &["StringNode", "InterpolatedStringNode", "XStringNode", "InterpolatedXStringNode"];

pub struct ERBClosingTagIndentRule;

fn contains_block_comment_delimiter(value: &str) -> bool {
  value.split('\n').skip(1).any(|line| {
    let rest = match line.strip_prefix('=') {
      Some(rest) => rest,
      None => return false,
    };

    for keyword in ["begin", "end"] {
      if let Some(tail) = rest.strip_prefix(keyword) {
        if !tail.chars().next().is_some_and(|c| c.is_alphanumeric() || c == '_') {
          return true;
        }
      }
    }

    false
  })
}

fn has_leading_line_comment(value: &str) -> bool {
  value.split('\n').any(|line| line.trim_start_matches([' ', '\t']).starts_with('#'))
}

fn contains_heredoc(node: &PrismNode, source: &str) -> bool {
  if STRING_LIKE_TYPES.contains(&node.node_type.as_str()) {
    if let Some((start, end)) = node.field_location("opening_loc") {
      if substring_from_byte_offset(source, start, end - start).starts_with("<<") {
        return true;
      }
    }
  }

  node.children.iter().any(|child| contains_heredoc(child, source))
}

fn leading_newline_index(value: &str) -> Option<usize> {
  for (index, character) in value.char_indices() {
    match character {
      '\n' => return Some(index),
      ' ' | '\t' | '\r' => {}
      _ => return None,
    }
  }

  None
}

fn trailing_newline_index(value: &str) -> Option<usize> {
  for (index, character) in value.char_indices().rev() {
    match character {
      '\n' => return Some(index),
      ' ' | '\t' | '\r' => {}
      _ => return None,
    }
  }

  None
}

fn trims_whitespace(open_tag: &str, close_tag: &str) -> bool {
  open_tag.ends_with('-') || close_tag.starts_with('-') || close_tag.starts_with('=')
}

struct ClosingTagIndentVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  open_tag_depth: usize,
}

impl ClosingTagIndentVisitor {
  fn check_erb(&mut self, open_tag: Option<&Token>, close_tag: Option<&Token>, content: Option<&Token>, prism_node: Option<&PrismNode>, source: Option<&str>) {
    if self.open_tag_depth > 0 {
      return;
    }

    let (open_tag, close_tag, content) = match (open_tag, close_tag, content) {
      (Some(open_tag), Some(close_tag), Some(content)) => (open_tag, close_tag, content),
      _ => return,
    };

    if trims_whitespace(&open_tag.value, &close_tag.value) {
      return;
    }

    let value = content.value.clone();

    if value.trim().is_empty() {
      return;
    }

    if contains_block_comment_delimiter(&value) {
      return;
    }

    if has_leading_line_comment(&value) {
      return;
    }

    if prism_node.is_some_and(|node| !node.comments.is_empty()) {
      return;
    }

    let leading_newline = leading_newline_index(&value);
    let trailing_newline = trailing_newline_index(&value);

    let body_start = leading_newline.map(|index| index + 1).unwrap_or(0);
    let body_end = trailing_newline.unwrap_or(value.len());
    let body = if body_start <= body_end { &value[body_start..body_end] } else { "" };

    let starts_on_own_line = leading_newline.is_some();
    let ends_on_own_line = trailing_newline.is_some();

    let ends_with_heredoc = match (prism_node, source) {
      (Some(node), Some(source)) => contains_heredoc(node, source),
      _ => false,
    };

    if !body.contains('\n') {
      if !starts_on_own_line && !ends_on_own_line {
        return;
      }

      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "Put the tag on one line as `{} ... {}`. It holds a single line of Ruby, so the newlines inside it make it read as a multi-line block.",
          open_tag.value, close_tag.value
        ),
        close_tag.location.required(),
      ));

      return;
    }

    if !starts_on_own_line && !ends_with_heredoc {
      if !ends_on_own_line {
        return;
      }

      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "Move `{}` up to the end of the last line of code. The opening `{}` shares its line with code, so a closing tag alone on a line adds a line that carries nothing.",
          close_tag.value, open_tag.value
        ),
        close_tag.location.required(),
      ));

      return;
    }

    let expected_indent = open_tag.location.required().start.column;

    let trailing_newline = match trailing_newline {
      Some(trailing_newline) => trailing_newline,
      None => {
        if ends_with_heredoc {
          return;
        }

        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "Move `{}` onto its own line, lined up with the opening `{}`. The opening tag stands on its own line, so a closing tag at the end of the code hides where the tag ends.",
            close_tag.value, open_tag.value
          ),
          close_tag.location.required(),
        ));

        return;
      }
    };

    let actual_indent = (value.len() - trailing_newline - 1) as u32;

    if actual_indent == expected_indent {
      return;
    }

    let unit = if expected_indent == 1 { "space" } else { "spaces" };

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      format!(
        "Indent `{}` to line up with the opening `{}`. Expected {expected_indent} {unit} but found {actual_indent}.",
        close_tag.value, open_tag.value
      ),
      close_tag.location.required(),
    ));
  }
}

macro_rules! erb_visit_plain {
  ($method:ident, $walk:ident, $node:ty) => {
    fn $method(&mut self, node: &$node) {
      let (open_tag, close_tag, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

      self.check_erb(open_tag.as_ref(), close_tag.as_ref(), content.as_ref(), None, None);

      self.$walk(node);
    }
  };
}

macro_rules! erb_visit {
  ($method:ident, $walk:ident, $node:ty) => {
    fn $method(&mut self, node: &$node) {
      let (open_tag, close_tag, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());
      let source = node.source.as_ref().map(|source| source.to_string());

      self.check_erb(open_tag.as_ref(), close_tag.as_ref(), content.as_ref(), node.prism(), source.as_deref());

      self.$walk(node);
    }
  };
}

impl Visitor for ClosingTagIndentVisitor {
  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    self.open_tag_depth += 1;
    self.walk_html_open_tag_node(node);
    self.open_tag_depth -= 1;
  }

  fn visit_html_conditional_open_tag_node(&mut self, node: &HTMLConditionalOpenTagNode) {
    self.open_tag_depth += 1;
    self.walk_html_conditional_open_tag_node(node);
    self.open_tag_depth -= 1;
  }

  erb_visit!(visit_erb_content_node, walk_erb_content_node, ERBContentNode);
  erb_visit!(visit_erb_if_node, walk_erb_if_node, ERBIfNode);
  erb_visit!(visit_erb_unless_node, walk_erb_unless_node, ERBUnlessNode);
  erb_visit_plain!(visit_erb_else_node, walk_erb_else_node, ERBElseNode);
  erb_visit_plain!(visit_erb_when_node, walk_erb_when_node, ERBWhenNode);
  erb_visit_plain!(visit_erb_in_node, walk_erb_in_node, ERBInNode);
  erb_visit!(visit_erb_case_node, walk_erb_case_node, ERBCaseNode);
  erb_visit!(visit_erb_case_match_node, walk_erb_case_match_node, ERBCaseMatchNode);
  erb_visit!(visit_erb_while_node, walk_erb_while_node, ERBWhileNode);
  erb_visit!(visit_erb_until_node, walk_erb_until_node, ERBUntilNode);
  erb_visit!(visit_erb_for_node, walk_erb_for_node, ERBForNode);
  erb_visit!(visit_erb_begin_node, walk_erb_begin_node, ERBBeginNode);
  erb_visit_plain!(visit_erb_rescue_node, walk_erb_rescue_node, ERBRescueNode);
  erb_visit_plain!(visit_erb_ensure_node, walk_erb_ensure_node, ERBEnsureNode);
  erb_visit!(visit_erb_block_node, walk_erb_block_node, ERBBlockNode);
  erb_visit!(visit_erb_iteration_block_node, walk_erb_iteration_block_node, ERBIterationBlockNode);
  erb_visit!(visit_erb_yield_node, walk_erb_yield_node, ERBYieldNode);
  erb_visit!(visit_erb_render_node, walk_erb_render_node, ERBRenderNode);
  erb_visit_plain!(visit_erb_end_node, walk_erb_end_node, ERBEndNode);
}

impl Rule for ERBClosingTagIndentRule {
  fn name(&self) -> &'static str {
    "erb-closing-tag-indent"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::PerMode {
      editor: Severity::Info,
      cli: Severity::Error,
    }
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBClosingTagIndentRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = ClosingTagIndentVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      open_tag_depth: 0,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
