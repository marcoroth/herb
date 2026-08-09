use crate::utils::tag_utils::{has_aria_hidden_true, is_keyboard_focusable_open_tag, tag_name_location};

use herb::nodes::HTMLOpenTagNode;
use herb::Visitor;

rule_visitor!(NoAriaHiddenOnFocusableVisitor);
define_parser_rule!(
  HTMLNoAriaHiddenOnFocusableRule,
  "html-no-aria-hidden-on-focusable",
  Warning,
  NoAriaHiddenOnFocusableVisitor,
  introduced_in: "0.6.0"
);

impl Visitor for NoAriaHiddenOnFocusableVisitor {
  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    if has_aria_hidden_true(node) && is_keyboard_focusable_open_tag(node) {
      self.add_offense(
        "Elements that are focusable should not have `aria-hidden=\"true\"` because it will cause confusion for assistive technology users.".to_string(),
        tag_name_location(node),
      );
    }

    self.walk_html_open_tag_node(node);
  }
}
