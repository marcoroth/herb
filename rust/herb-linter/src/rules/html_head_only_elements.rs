use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::HEAD_ONLY_TAG_NAMES;
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{get_tag_local_name, has_element_attribute};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, HTMLElementNode};
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct HTMLHeadOnlyElementsRule;

fn in_the_body_not_the_head(ancestors: &[String]) -> bool {
  ancestors.iter().any(|ancestor| ancestor == "body") && !ancestors.iter().any(|ancestor| ancestor == "head")
}

struct HeadOnlyElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl Visitor for HeadOnlyElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if let Some(ref tag) = tag_name {
      if HEAD_ONLY_TAG_NAMES.contains(tag.as_str()) {
        let is_allowed_in_svg = (tag == "title" || tag == "style") && self.element_stack.inside("svg");
        let is_meta_with_itemprop = tag == "meta" && has_element_attribute(node, "itemprop");

        if !is_allowed_in_svg && !is_meta_with_itemprop {
          let (verdict, chain) = self.scope.placement_across_callers(&self.element_stack, in_the_body_not_the_head);
          let message = format!("Element `<{}>` must be placed inside the `<head>` tag.", tag);

          match verdict {
            AncestorVerdict::Always => self
              .offenses
              .push(UnboundOffense::new(self.rule_name, message, node.location.clone()).with_chain(chain)),
            AncestorVerdict::Mixed => self.offenses.push(
              UnboundOffense::new(
                self.rule_name,
                format!("{} At least one call site renders this file inside the `<body>`.", message),
                node.location.clone(),
              )
              .with_chain(chain),
            ),
            AncestorVerdict::Never | AncestorVerdict::Unknown => {}
          }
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

impl Rule for HTMLHeadOnlyElementsRule {
  fn name(&self) -> &'static str {
    "html-head-only-elements"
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

impl ParserRule for HTMLHeadOnlyElementsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = HeadOnlyElementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
