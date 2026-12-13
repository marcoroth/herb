use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::{DOCUMENT_ONLY_TAG_NAMES, HEAD_AND_BODY_TAG_NAMES, HEAD_ONLY_TAG_NAMES, HTML_ONLY_TAG_NAMES};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::get_tag_local_name;

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, HTMLElementNode};
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct HTMLBodyOnlyElementsRule;

fn is_body_only_tag(tag_name: &str) -> bool {
  let tag = tag_name.to_lowercase();

  !DOCUMENT_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HTML_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HEAD_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HEAD_AND_BODY_TAG_NAMES.contains(tag.as_str())
}

fn in_the_head_not_the_body(ancestors: &[String]) -> bool {
  ancestors.iter().any(|ancestor| ancestor == "head") && !ancestors.iter().any(|ancestor| ancestor == "body")
}

struct BodyOnlyElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl Visitor for BodyOnlyElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if let Some(ref tag) = tag_name {
      if is_body_only_tag(tag) {
        let (verdict, chain) = self.scope.placement_across_callers(&self.element_stack, in_the_head_not_the_body);

        match verdict {
          AncestorVerdict::Always => self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!("Element `<{}>` must be placed inside the `<body>` tag.", tag),
              node.location.required(),
            )
            .with_chain(chain),
          ),
          AncestorVerdict::Mixed => self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!(
                "Element `<{}>` must be placed inside the `<body>` tag. At least one call site renders this file inside the `<head>`.",
                tag
              ),
              node.location.required(),
            )
            .with_chain(chain),
          ),
          AncestorVerdict::Never | AncestorVerdict::Unknown => {}
        }
      }
    }

    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

impl Rule for HTMLBodyOnlyElementsRule {
  fn name(&self) -> &'static str {
    "html-body-only-elements"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.8.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn default_exclude(&self) -> &[&str] {
    &["**/*.xml", "**/*.xml.erb"]
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HTMLBodyOnlyElementsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = BodyOnlyElementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
