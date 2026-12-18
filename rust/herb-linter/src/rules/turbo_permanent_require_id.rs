use crate::location::RequiredLocation;
use crate::utils::tag_utils::{filter_html_attribute_nodes, get_attribute_in, get_attribute_name, is_nil_attribute_value};

use herb::nodes::{AnyNode, ERBOpenTagNode, HTMLAttributeNode, HTMLOpenTagNode};
use herb::Visitor;

rule_visitor!(TurboPermanentRequireIdVisitor);
define_parser_rule!(TurboPermanentRequireIdRule, "turbo-permanent-require-id", Error, TurboPermanentRequireIdVisitor,
  parser_options: { action_view_helpers: true },
  introduced_in: "0.9.0"
);

impl TurboPermanentRequireIdVisitor {
  fn is_omitted_by_action_view(attribute: &HTMLAttributeNode) -> bool {
    is_nil_attribute_value(attribute) && attribute.value.as_ref().is_none_or(|value| value.open_quote.is_none())
  }

  fn check_children(&mut self, children: &[AnyNode]) {
    let turbo_permanent_attribute = filter_html_attribute_nodes(children)
      .into_iter()
      .find(|attribute| get_attribute_name(attribute).as_deref() == Some("data-turbo-permanent") && !Self::is_omitted_by_action_view(attribute));

    if let Some(turbo_permanent_attribute) = turbo_permanent_attribute {
      let id_attribute = get_attribute_in(children, "id");

      if !id_attribute.is_some_and(|attribute| !is_nil_attribute_value(attribute)) {
        self.add_offense(
          "Elements with `data-turbo-permanent` must have an `id` attribute. Without an `id`, Turbo can't track the element across page changes and the permanent behavior won't work as expected.",
          turbo_permanent_attribute.location.required(),
        );
      }
    }
  }
}

impl Visitor for TurboPermanentRequireIdVisitor {
  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    self.check_children(&node.children);
    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    self.check_children(&node.children);
    self.walk_erb_open_tag_node(node);
  }
}
