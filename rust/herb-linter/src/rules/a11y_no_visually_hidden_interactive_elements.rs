use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{element_tag_name_location, get_element_static_attribute_value, get_tag_local_name, is_keyboard_focusable_element};

use herb::nodes::{ERBBlockNode, HTMLElementNode};
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

// TODO: make these classes configurable once https://github.com/marcoroth/herb/issues/1204 lands
const VISUALLY_HIDDEN_CLASSES: &[&str] = &["sr-only"];

pub struct A11yNoVisuallyHiddenInteractiveElementsRule;

/// Matches `/(?:^|:)(?:group-)?focus(?:-visible|-within)?:not-sr-only$/`, the
/// variants that reveal the element again once it takes focus.
fn is_visually_shown_on_focus(class_name: &str) -> bool {
  let prefix = match class_name.strip_suffix(":not-sr-only") {
    Some(prefix) => prefix,
    None => return false,
  };

  let variant = match prefix.rfind(':') {
    Some(index) => &prefix[index + 1..],
    None => prefix,
  };

  let variant = variant.strip_prefix("group-").unwrap_or(variant);

  matches!(variant, "focus" | "focus-visible" | "focus-within")
}

fn is_undo_class(class_name: &str) -> bool {
  class_name == "not-sr-only" || is_visually_shown_on_focus(class_name)
}

struct NoVisuallyHiddenInteractiveElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl Visitor for NoVisuallyHiddenInteractiveElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if tag_name.as_deref() != Some("input") && is_keyboard_focusable_element(node) {
      if let Some(class_value) = get_element_static_attribute_value(node, "class") {
        let classes: Vec<&str> = class_value.split_whitespace().collect();

        let is_hidden = VISUALLY_HIDDEN_CLASSES.iter().any(|hidden| classes.contains(hidden));

        if is_hidden && !classes.iter().any(|class_name| is_undo_class(class_name)) {
          let tag_name = tag_name.as_deref().unwrap_or_default();
          let chain = self.scope.first_chain(&self.element_stack);

          self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!(
                "The keyboard-focusable `<{tag_name}>` element uses `sr-only` without a focus reveal class, so sighted keyboard users may think focus was lost. Remove `sr-only` or add a class such as `focus:not-sr-only` to reveal the element when it receives focus."
              ),
              element_tag_name_location(node),
            )
            .with_chain(chain),
          );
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

impl Rule for A11yNoVisuallyHiddenInteractiveElementsRule {
  fn name(&self) -> &'static str {
    "a11y-no-visually-hidden-interactive-elements"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("unreleased")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }

  fn default_enabled(&self) -> bool {
    false
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for A11yNoVisuallyHiddenInteractiveElementsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoVisuallyHiddenInteractiveElementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
