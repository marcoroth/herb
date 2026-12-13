use crate::location::RequiredLocation;
use crate::offense::Offense;
use crate::rules::html_data::{SVG_CAMEL_CASE_ELEMENTS, SVG_LOWERCASE_TO_CAMELCASE};
use herb::nodes::DocumentNode;

use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::get_tag_local_name;

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::*;
use herb::ParseResult;
use herb::Token;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct SVGTagNameCapitalizationRule;

struct SVGTagNameCapitalizationVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  stack: ElementStack,
  scope: RenderedScope,
}

impl SVGTagNameCapitalizationVisitor {
  fn check_tag_name(&mut self, tag_name_token: Option<&Token>, tag_type: &str) {
    if self.scope.is_inside_element_across_callers(&self.stack, &["svg"]) != AncestorVerdict::Always {
      return;
    }

    let tag_name_token = match tag_name_token {
      Some(token) => token,
      None => return,
    };

    let tag_name = &tag_name_token.value;

    if SVG_CAMEL_CASE_ELEMENTS.contains(&tag_name.as_str()) {
      return;
    }

    let lowercase_tag_name = tag_name.to_lowercase();

    if let Some(correct_camel_case) = SVG_LOWERCASE_TO_CAMELCASE.get(&lowercase_tag_name) {
      if tag_name != *correct_camel_case {
        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "{} SVG tag name `{}` should use proper capitalization. Use `{}` instead.",
            tag_type, tag_name, correct_camel_case
          ),
          tag_name_token.location.required(),
        ));
      }
    }
  }
}

impl Visitor for SVGTagNameCapitalizationVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.stack.push_optional(get_tag_local_name(node));
    self.walk_html_element_node(node);
    self.stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    self.check_tag_name(node.tag_name.as_ref(), "Opening");

    self.walk_html_open_tag_node(node);
  }

  fn visit_html_close_tag_node(&mut self, node: &HTMLCloseTagNode) {
    self.check_tag_name(node.tag_name.as_ref(), "Closing");

    self.walk_html_close_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    self.check_tag_name(node.tag_name.as_ref(), "ERB opening");

    self.walk_erb_open_tag_node(node);
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

impl Rule for SVGTagNameCapitalizationRule {
  fn has_autofix(&self) -> bool {
    true
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn name(&self) -> &'static str {
    "svg-tag-name-capitalization"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.4.2")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for SVGTagNameCapitalizationRule {
  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, _context: &LintContext) -> bool {
    let mut fixed = false;

    crate::autofix::walk_nodes_mut(&mut document.children, &mut |node| {
      let tag_name = match node {
        AnyNode::HTMLOpenTagNode(node) => node.tag_name.as_mut(),
        AnyNode::HTMLCloseTagNode(node) => node.tag_name.as_mut(),
        AnyNode::ERBOpenTagNode(node) => node.tag_name.as_mut(),
        _ => None,
      };

      if let Some(token) = tag_name {
        if !crate::autofix::location_matches(token.location.required_ref(), offense) {
          return;
        }

        if let Some(correct) = SVG_LOWERCASE_TO_CAMELCASE.get(&token.value.to_lowercase()) {
          token.value = correct.to_string();
          fixed = true;
        }
      }
    });

    fixed
  }

  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = SVGTagNameCapitalizationVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
