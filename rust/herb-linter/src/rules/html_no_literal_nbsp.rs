use crate::location::RequiredLocation;
use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::RAW_TEXT_ELEMENTS;
use crate::utils::element_stack::ElementStack;
use crate::utils::source_slice::location_from_content_offset;
use crate::utils::tag_utils::get_tag_local_name;

use herb::nodes::{AnyNode, DocumentNode, HTMLAttributeValueNode, HTMLElementNode, HTMLTextNode};
use herb::{Location, ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

const NON_BREAKING_SPACE: char = '\u{00a0}';
const ENTITY: &str = "&nbsp;";

fn message() -> String {
  format!(
    "Use `{ENTITY}` instead of a literal non-breaking space (U+00A0). The literal character is invisible in an editor, so it reads as a regular space and is easily lost when the file is edited."
  )
}

fn non_breaking_space_offsets(value: &str) -> Vec<usize> {
  value
    .char_indices()
    .filter(|(_, character)| *character == NON_BREAKING_SPACE)
    .map(|(index, _)| index)
    .collect()
}

pub struct HTMLNoLiteralNBSPRule;

struct NoLiteralNBSPVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
}

impl NoLiteralNBSPVisitor {
  fn inside_raw_text_element(&self) -> bool {
    self.element_stack.inside_any(RAW_TEXT_ELEMENTS)
  }

  fn report_occurrences(&mut self, location: &Location, content: &str) {
    for offset in non_breaking_space_offsets(content) {
      let offense_location = location_from_content_offset(location.start.line, location.start.column, content, offset);

      self.offenses.push(UnboundOffense::new(self.rule_name, message(), offense_location));
    }
  }
}

impl Visitor for NoLiteralNBSPVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
  }

  fn visit_html_text_node(&mut self, node: &HTMLTextNode) {
    if !self.inside_raw_text_element() {
      let location = node.location.required();
      let content = node.content.clone();

      self.report_occurrences(&location, &content);
    }

    self.walk_html_text_node(node);
  }

  fn visit_html_attribute_value_node(&mut self, node: &HTMLAttributeValueNode) {
    for child in &node.children {
      if let AnyNode::LiteralNode(literal) = child {
        let location = literal.location.required();
        let content = literal.content.clone();

        self.report_occurrences(&location, &content);
      }
    }

    self.walk_html_attribute_value_node(node);
  }
}

impl Rule for HTMLNoLiteralNBSPRule {
  fn name(&self) -> &'static str {
    "html-no-literal-nbsp"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn has_autofix(&self) -> bool {
    true
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::PerMode {
      cli: Severity::Error,
      editor: Severity::Info,
    }
  }
}

impl ParserRule for HTMLNoLiteralNBSPRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoLiteralNBSPVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }

  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, _context: &LintContext) -> bool {
    let mut fixed = false;

    crate::autofix::walk_nodes_mut(&mut document.children, &mut |node| {
      if fixed {
        return;
      }

      let (location, content) = match node {
        AnyNode::HTMLTextNode(text) => (text.location.required(), &mut text.content),
        AnyNode::LiteralNode(literal) => (literal.location.required(), &mut literal.content),
        _ => return,
      };

      let owns_offense = non_breaking_space_offsets(content).into_iter().any(|offset| {
        crate::autofix::location_matches(
          &location_from_content_offset(location.start.line, location.start.column, content, offset),
          offense,
        )
      });

      if owns_offense {
        *content = content.replace(NON_BREAKING_SPACE, ENTITY);
        fixed = true;
      }
    });

    fixed
  }
}
