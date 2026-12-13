use crate::utils::tag_utils::{
  element_has_aria_hidden, element_tag_name_location, get_attribute_name, get_attributes, get_element_attribute, get_open_tag, get_static_attribute_value,
  get_tag_local_name, has_element_attribute,
};

use herb::nodes::{AnyNode, HTMLElementNode};
use herb::Visitor;

rule_visitor!(SvgHasAccessibleTextVisitor);
define_parser_rule!(
  A11ySVGHasAccessibleTextRule,
  "a11y-svg-has-accessible-text",
  Warning,
  SvgHasAccessibleTextVisitor,
  enabled: false,
  parser_options: { action_view_helpers: true },
  introduced_in: "0.10.2"
);

impl SvgHasAccessibleTextVisitor {
  /// An `<svg>` marked `role="presentation"` (or `none`) is decorative, so it
  /// needs no accessible text, unless something on the tag suggests it is still
  /// exposed to assistive technology.
  fn has_presentational_role(node: &HTMLElementNode) -> bool {
    if Self::has_erb_in_open_tag(node) {
      return false;
    }

    if has_element_attribute(node, "tabindex") {
      return false;
    }

    if Self::has_focusable_true(node) {
      return false;
    }

    if Self::has_aria_attribute(node) {
      return false;
    }

    let role = match get_element_attribute(node, "role").and_then(get_static_attribute_value) {
      Some(role) => role,
      None => return false,
    };

    let first_role = match role.split(['\t', '\n', '\u{c}', '\r', ' ']).find(|token| !token.is_empty()) {
      Some(first_role) => first_role.to_lowercase(),
      None => return false,
    };

    first_role == "presentation" || first_role == "none"
  }

  fn has_erb_in_open_tag(node: &HTMLElementNode) -> bool {
    match get_open_tag(node) {
      Some(open_tag) => open_tag.children.iter().any(|child| child.node_type().starts_with("AST_ERB_")),
      None => false,
    }
  }

  fn has_focusable_true(node: &HTMLElementNode) -> bool {
    let attribute = match get_element_attribute(node, "focusable") {
      Some(attribute) => attribute,
      None => return false,
    };

    match get_static_attribute_value(attribute) {
      Some(value) => value.to_lowercase() == "true",
      None => true,
    }
  }

  fn has_aria_attribute(node: &HTMLElementNode) -> bool {
    let open_tag = match get_open_tag(node) {
      Some(open_tag) => open_tag,
      None => return false,
    };

    get_attributes(open_tag).into_iter().any(|attribute| match get_attribute_name(attribute) {
      Some(name) => name.to_lowercase().starts_with("aria-"),
      None => true,
    })
  }

  fn has_direct_title_child(node: &HTMLElementNode) -> bool {
    node.body.iter().any(|child| match child {
      AnyNode::HTMLElementNode(element) => get_tag_local_name(element).as_deref() == Some("title"),
      _ => false,
    })
  }
}

impl Visitor for SvgHasAccessibleTextVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    if get_tag_local_name(node).as_deref() == Some("svg")
      && !element_has_aria_hidden(node)
      && !Self::has_presentational_role(node)
      && !has_element_attribute(node, "aria-label")
      && !has_element_attribute(node, "aria-labelledby")
      && !Self::has_direct_title_child(node)
    {
      self.add_offense(
        "`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden=\"true\"`.",
        element_tag_name_location(node),
      );
    }

    self.walk_html_element_node(node);
  }
}
