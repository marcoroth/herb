use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::get_tag_local_name;

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, ERBOpenTagNode, HTMLElementNode, HTMLOpenTagNode};
use herb::ParseResult;
use herb::Token;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub const DEPRECATED_SVG_ELEMENTS: &[&str] = &[
  "altGlyph",
  "altGlyphDef",
  "altGlyphItem",
  "cursor",
  "font",
  "font-face",
  "font-face-format",
  "font-face-name",
  "font-face-src",
  "font-face-uri",
  "glyph",
  "glyphRef",
  "hkern",
  "missing-glyph",
  "tref",
  "vkern",
];

pub struct SVGNoDeprecatedTagsRule;

impl Rule for SVGNoDeprecatedTagsRule {
  fn name(&self) -> &'static str {
    "svg-no-deprecated-tags"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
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

struct SVGNoDeprecatedTagsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  stack: ElementStack,
  scope: RenderedScope,
}

impl SVGNoDeprecatedTagsVisitor {
  fn check_tag_name(&mut self, tag_name_token: Option<&Token>) {
    if self.scope.is_inside_element_across_callers(&self.stack, &["svg"]) != AncestorVerdict::Always {
      return;
    }

    let token = match tag_name_token {
      Some(token) => token,
      None => return,
    };

    let tag_name = &token.value;

    if !DEPRECATED_SVG_ELEMENTS.iter().any(|deprecated| deprecated.eq_ignore_ascii_case(tag_name)) {
      return;
    }

    self.offenses.push(UnboundOffense::with_tags(
      self.rule_name,
      format!("SVG element `<{tag_name}>` is deprecated and no longer supported in modern browsers."),
      token.location.required(),
      vec!["deprecated".to_string()],
    ));
  }
}

impl Visitor for SVGNoDeprecatedTagsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.stack.push_optional(get_tag_local_name(node));
    self.walk_html_element_node(node);
    self.stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    self.check_tag_name(node.tag_name.as_ref());

    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    self.check_tag_name(node.tag_name.as_ref());

    self.walk_erb_open_tag_node(node);
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

impl ParserRule for SVGNoDeprecatedTagsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = SVGNoDeprecatedTagsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
