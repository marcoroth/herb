use std::collections::HashSet;

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};

use herb::nodes::*;
use herb::{ParseResult, Token, Visitor};
use herb_config::{Severity, SeverityConfig};

const DEBUG_DIRECTIVE_KEY: &str = "debug";
const DISABLE_ARGUMENT: &str = "disable";
const BLANK: [char; 6] = [' ', '\t', '\r', '\n', '\u{c}', '\u{b}'];
const BLANK_ON_SAME_LINE: [char; 2] = [' ', '\t'];

const MISPLACED_MESSAGE: &str = "`herb:debug disable` has no effect here. Move it right after the output tag it should apply to, on the same line, or to the top of a `do` block or of the file.";
const MISSING_ARGUMENT_MESSAGE: &str = "`herb:debug` has no effect without an argument. Use `<%# herb:debug disable %>` to turn off debug markup.";

pub struct HerbDebugValidDirectiveRule;

fn whitespace_value(node: &AnyNode) -> Option<String> {
  match node {
    AnyNode::HTMLTextNode(text) => Some(text.content.clone()),
    AnyNode::WhitespaceNode(whitespace) => Some(whitespace.value.as_ref().map(|token| token.value.clone()).unwrap_or_default()),
    _ => None,
  }
}

fn is_blank(node: &AnyNode, allowed: &[char]) -> bool {
  whitespace_value(node).is_some_and(|value| value.chars().all(|character| allowed.contains(&character)))
}

fn is_comment(node: &AnyNode) -> bool {
  matches!(
    node,
    AnyNode::ERBCommentNode(_) | AnyNode::ERBStrictLocalsNode(_) | AnyNode::HerbDirectiveNode(_) | AnyNode::HerbStateDirectiveNode(_)
  )
}

fn is_output_opening(tag_opening: Option<&Token>) -> bool {
  tag_opening.is_some_and(|token| token.value == "<%=" || token.value == "<%==")
}

fn is_output_tag(node: &AnyNode) -> bool {
  match node {
    AnyNode::ERBContentNode(content) => is_output_opening(content.tag_opening.as_ref()),
    AnyNode::ERBYieldNode(yield_node) => is_output_opening(yield_node.tag_opening.as_ref()),
    _ => false,
  }
}

struct DebugValidDirectiveVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  leading_directives: HashSet<*const AnyNode>,
}

impl DebugValidDirectiveVisitor {
  /// The directives a template opens with apply to everything that follows, so
  /// they are in the right place wherever the block or the file begins.
  fn collect_leading_directives(&mut self, nodes: &[AnyNode]) {
    for node in nodes {
      if !is_blank(node, &BLANK) && !is_comment(node) {
        return;
      }

      self.leading_directives.insert(std::ptr::from_ref(node));
    }
  }

  fn check_siblings(&mut self, siblings: &[AnyNode]) {
    for (index, sibling) in siblings.iter().enumerate() {
      let AnyNode::HerbDirectiveNode(directive) = sibling else {
        continue;
      };

      if directive.key.as_ref().map(|key| key.value.as_str()) != Some(DEBUG_DIRECTIVE_KEY) {
        continue;
      }

      if !self.check_argument(directive) {
        continue;
      }

      if self.leading_directives.contains(&std::ptr::from_ref(sibling)) {
        continue;
      }

      if Self::follows_output_tag(siblings, index) {
        continue;
      }

      self.offenses.push(UnboundOffense::with_tags(
        self.rule_name,
        MISPLACED_MESSAGE,
        directive.location.required(),
        vec!["unnecessary".to_string()],
      ));
    }
  }

  fn check_argument(&mut self, directive: &HerbDirectiveNode) -> bool {
    let argument = directive
      .arguments
      .as_ref()
      .map(|arguments| arguments.value.trim_matches(BLANK.as_slice()).to_string())
      .unwrap_or_default();

    if argument == DISABLE_ARGUMENT {
      return true;
    }

    let message = if argument.is_empty() {
      MISSING_ARGUMENT_MESSAGE.to_string()
    } else {
      format!("`herb:debug {argument}` has no effect, because `herb:debug` only supports `disable`. Use `<%# herb:debug disable %>` to turn off debug markup.")
    };

    let location = directive
      .arguments
      .as_ref()
      .and_then(|arguments| arguments.location)
      .unwrap_or_else(|| directive.location.required());

    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));

    false
  }

  fn follows_output_tag(siblings: &[AnyNode], index: usize) -> bool {
    siblings[..index]
      .iter()
      .rev()
      .find(|sibling| !is_blank(sibling, &BLANK_ON_SAME_LINE))
      .is_some_and(is_output_tag)
  }
}

macro_rules! check_siblings_in {
  ($method:ident, $walk:ident, $node:ty, $field:ident) => {
    fn $method(&mut self, node: &$node) {
      self.check_siblings(&node.$field);
      self.$walk(node);
    }
  };
}

macro_rules! leading_and_check_siblings_in {
  ($method:ident, $walk:ident, $node:ty, $field:ident) => {
    fn $method(&mut self, node: &$node) {
      self.collect_leading_directives(&node.$field);
      self.check_siblings(&node.$field);
      self.$walk(node);
    }
  };
}

impl Visitor for DebugValidDirectiveVisitor {
  leading_and_check_siblings_in!(visit_document_node, walk_document_node, DocumentNode, children);
  leading_and_check_siblings_in!(visit_erb_block_node, walk_erb_block_node, ERBBlockNode, body);
  leading_and_check_siblings_in!(visit_erb_iteration_block_node, walk_erb_iteration_block_node, ERBIterationBlockNode, body);

  check_siblings_in!(visit_html_open_tag_node, walk_html_open_tag_node, HTMLOpenTagNode, children);
  check_siblings_in!(visit_html_close_tag_node, walk_html_close_tag_node, HTMLCloseTagNode, children);
  check_siblings_in!(visit_html_element_node, walk_html_element_node, HTMLElementNode, body);
  check_siblings_in!(
    visit_html_conditional_element_node,
    walk_html_conditional_element_node,
    HTMLConditionalElementNode,
    body
  );
  check_siblings_in!(
    visit_html_attribute_value_node,
    walk_html_attribute_value_node,
    HTMLAttributeValueNode,
    children
  );
  check_siblings_in!(visit_html_attribute_name_node, walk_html_attribute_name_node, HTMLAttributeNameNode, children);
  check_siblings_in!(visit_erb_open_tag_node, walk_erb_open_tag_node, ERBOpenTagNode, children);
  check_siblings_in!(visit_html_comment_node, walk_html_comment_node, HTMLCommentNode, children);
  check_siblings_in!(visit_html_doctype_node, walk_html_doctype_node, HTMLDoctypeNode, children);
  check_siblings_in!(visit_xml_declaration_node, walk_xml_declaration_node, XMLDeclarationNode, children);
  check_siblings_in!(
    visit_xml_processing_instruction_node,
    walk_xml_processing_instruction_node,
    XMLProcessingInstructionNode,
    children
  );
  check_siblings_in!(visit_cdata_node, walk_cdata_node, CDATANode, children);
  check_siblings_in!(visit_erb_else_node, walk_erb_else_node, ERBElseNode, statements);
  check_siblings_in!(visit_erb_if_node, walk_erb_if_node, ERBIfNode, statements);
  check_siblings_in!(visit_erb_when_node, walk_erb_when_node, ERBWhenNode, statements);
  check_siblings_in!(visit_erb_case_node, walk_erb_case_node, ERBCaseNode, children);
  check_siblings_in!(visit_erb_case_match_node, walk_erb_case_match_node, ERBCaseMatchNode, children);
  check_siblings_in!(visit_erb_while_node, walk_erb_while_node, ERBWhileNode, statements);
  check_siblings_in!(visit_erb_until_node, walk_erb_until_node, ERBUntilNode, statements);
  check_siblings_in!(visit_erb_for_node, walk_erb_for_node, ERBForNode, statements);
  check_siblings_in!(visit_erb_rescue_node, walk_erb_rescue_node, ERBRescueNode, statements);
  check_siblings_in!(visit_erb_ensure_node, walk_erb_ensure_node, ERBEnsureNode, statements);
  check_siblings_in!(visit_erb_begin_node, walk_erb_begin_node, ERBBeginNode, statements);
  check_siblings_in!(visit_erb_unless_node, walk_erb_unless_node, ERBUnlessNode, statements);
  check_siblings_in!(visit_erb_render_node, walk_erb_render_node, ERBRenderNode, body);
  check_siblings_in!(visit_erb_in_node, walk_erb_in_node, ERBInNode, statements);
}

impl Rule for HerbDebugValidDirectiveRule {
  fn name(&self) -> &'static str {
    "herb-debug-valid-directive"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbDebugValidDirectiveRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = DebugValidDirectiveVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      leading_directives: HashSet::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
