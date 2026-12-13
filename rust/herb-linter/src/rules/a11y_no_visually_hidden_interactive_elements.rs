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

/// Matches `/(?:^|:)(?:group-)?focus-within:not-sr-only$/`, the variants that
/// reveal the element when a descendant takes focus.
fn is_descendant_undo_class(class_name: &str) -> bool {
  if class_name == "not-sr-only" {
    return true;
  }

  let prefix = match class_name.strip_suffix(":not-sr-only") {
    Some(prefix) => prefix,
    None => return false,
  };

  let variant = match prefix.rfind(':') {
    Some(index) => &prefix[index + 1..],
    None => prefix,
  };

  variant.strip_prefix("group-").unwrap_or(variant) == "focus-within"
}

/// The innermost ancestor that hides its contents without revealing them on
/// descendant focus.
fn hidden_ancestor_index(class_attributes: &[Option<String>]) -> Option<usize> {
  class_attributes.iter().enumerate().rev().find_map(|(index, class_value)| {
    let classes: Vec<&str> = class_value.as_deref().unwrap_or("").split_whitespace().collect();

    let hidden = classes.contains(&"sr-only") && !classes.iter().any(|class_name| is_descendant_undo_class(class_name));

    hidden.then_some(index)
  })
}

struct NoVisuallyHiddenInteractiveElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
  ancestor_class_attributes: Vec<Option<String>>,
  ancestor_tag_names: Vec<String>,
}

impl Visitor for NoVisuallyHiddenInteractiveElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    let mut reported = false;

    if tag_name.as_deref() != Some("input") && is_keyboard_focusable_element(node) {
      if let Some(class_value) = get_element_static_attribute_value(node, "class") {
        let classes: Vec<&str> = class_value.split_whitespace().collect();

        let is_hidden = VISUALLY_HIDDEN_CLASSES.iter().any(|hidden| classes.contains(hidden));

        let reveals_on_focus = classes.iter().any(|class_name| is_undo_class(class_name));

        if is_hidden && !reveals_on_focus {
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

          reported = true;
        }
      }

      if !reported {
        if let Some(index) = hidden_ancestor_index(&self.ancestor_class_attributes) {
          let tag_name = tag_name.as_deref().unwrap_or_default();
          let ancestor_tag_name = self.ancestor_tag_names.get(index).cloned().unwrap_or_default();
          let chain = self.scope.first_chain(&self.element_stack);

          self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!(
                "The keyboard-focusable `<{tag_name}>` element is inside a `<{ancestor_tag_name}>` hidden by `sr-only`, so sighted keyboard users may think focus was lost. Remove `sr-only` from the ancestor or add `focus-within:not-sr-only` to reveal its contents when they receive focus."
              ),
              element_tag_name_location(node),
            )
            .with_chain(chain),
          );
        }
      }
    }

    self.ancestor_class_attributes.push(get_element_static_attribute_value(node, "class"));
    self.ancestor_tag_names.push(tag_name.clone().unwrap_or_default());
    self.element_stack.push_optional(tag_name);

    self.walk_html_element_node(node);

    self.element_stack.pop();
    self.ancestor_tag_names.pop();
    self.ancestor_class_attributes.pop();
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
    Some("0.11.0")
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
      ancestor_class_attributes: Vec::new(),
      ancestor_tag_names: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
