use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::{DOCUMENT_ONLY_TAG_NAMES, HEAD_AND_BODY_TAG_NAMES, HEAD_ONLY_TAG_NAMES, HTML_ONLY_TAG_NAMES};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{get_tag_local_name, has_element_attribute};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, HTMLElementNode};
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct HTMLHeadOnlyElementsRule;

/// A body-only tag is anything that is not confined to the document, `<html>`
/// or `<head>`, and is not valid in both head and body.
fn is_body_only_tag(tag_name: &str) -> bool {
  let tag = tag_name.to_lowercase();

  !DOCUMENT_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HTML_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HEAD_ONLY_TAG_NAMES.contains(tag.as_str())
    && !HEAD_AND_BODY_TAG_NAMES.contains(tag.as_str())
}

fn open_tag_or_element_location(node: &HTMLElementNode) -> herb::Location {
  crate::utils::tag_utils::get_open_tag(node)
    .map(|open_tag| open_tag.location.required())
    .unwrap_or_else(|| node.location.required())
}

fn in_the_body_not_the_head(ancestors: &[String]) -> bool {
  ancestors.iter().any(|ancestor| ancestor == "body") && !ancestors.iter().any(|ancestor| ancestor == "head")
}

struct UndecidedElement {
  tag_name: String,
  location: herb::Location,
}

struct HeadOnlyElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
  undecided: Vec<UndecidedElement>,
  body_only_tag_name: Option<String>,
  conditional_depth: usize,
}

impl HeadOnlyElementsVisitor {
  /// Whether the element is rendered unconditionally at the top level of the
  /// template, which is what makes a head/body contradiction meaningful.
  fn always_renders(&self) -> bool {
    if self.conditional_depth > 0 || self.scope.is_inside_detached_block() {
      return false;
    }

    if self.element_stack.inside("template") {
      return false;
    }

    !self.element_stack.inside_any(&["html", "head", "body"])
  }

  fn within_conditional<F: FnOnce(&mut Self)>(&mut self, visit: F) {
    self.conditional_depth += 1;
    visit(self);
    self.conditional_depth -= 1;
  }

  /// Head-only elements whose placement could not be decided are reported only
  /// when the same template also always renders a body-only element.
  fn report_contradictions(&mut self) {
    let body_only_tag_name = match self.body_only_tag_name.clone() {
      Some(body_only_tag_name) => body_only_tag_name,
      None => return,
    };

    for undecided in std::mem::take(&mut self.undecided) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "Element `<{}>` must be placed inside the `<head>` tag. This template also renders the body-only element `<{body_only_tag_name}>`, so one of the two is misplaced.",
          undecided.tag_name
        ),
        undecided.location,
      ));
    }
  }
}

impl Visitor for HeadOnlyElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if let Some(ref tag) = tag_name {
      if HEAD_ONLY_TAG_NAMES.contains(tag.as_str()) {
        let is_allowed_in_svg = (tag == "title" || tag == "style") && self.element_stack.inside("svg");
        let is_microdata_property = (tag == "meta" || tag == "link") && has_element_attribute(node, "itemprop");
        let is_scoped_style = tag == "style" && (has_element_attribute(node, "scoped") || has_element_attribute(node, "data-herb-style-scoped"));

        if !is_allowed_in_svg && !is_microdata_property && !is_scoped_style {
          let (verdict, chain) = self.scope.placement_across_callers(&self.element_stack, in_the_body_not_the_head);
          let message = format!("Element `<{}>` must be placed inside the `<head>` tag.", tag);

          match verdict {
            AncestorVerdict::Always => self
              .offenses
              .push(UnboundOffense::new(self.rule_name, message, open_tag_or_element_location(node)).with_chain(chain)),
            AncestorVerdict::Mixed => self.offenses.push(
              UnboundOffense::new(
                self.rule_name,
                format!("{} At least one call site renders this file inside the `<body>`.", message),
                open_tag_or_element_location(node),
              )
              .with_chain(chain),
            ),
            AncestorVerdict::Unknown if self.always_renders() => self.undecided.push(UndecidedElement {
              tag_name: tag.clone(),
              location: open_tag_or_element_location(node),
            }),

            AncestorVerdict::Never | AncestorVerdict::Unknown => {}
          }
        }
      } else if is_body_only_tag(tag) && self.always_renders() && self.body_only_tag_name.is_none() {
        self.body_only_tag_name = Some(tag.clone());
      }
    }

    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
  }

  fn visit_erb_if_node(&mut self, node: &herb::nodes::ERBIfNode) {
    self.within_conditional(|visitor| visitor.walk_erb_if_node(node));
  }

  fn visit_erb_unless_node(&mut self, node: &herb::nodes::ERBUnlessNode) {
    self.within_conditional(|visitor| visitor.walk_erb_unless_node(node));
  }

  fn visit_erb_case_node(&mut self, node: &herb::nodes::ERBCaseNode) {
    self.within_conditional(|visitor| visitor.walk_erb_case_node(node));
  }

  fn visit_erb_case_match_node(&mut self, node: &herb::nodes::ERBCaseMatchNode) {
    self.within_conditional(|visitor| visitor.walk_erb_case_match_node(node));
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
      undecided: Vec::new(),
      body_only_tag_name: None,
      conditional_depth: 0,
    };

    visitor.visit_document_node(&result.value);
    visitor.report_contradictions();

    visitor.offenses
  }
}
