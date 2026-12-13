use crate::location::RequiredLocation;
use crate::utils::tag_utils::{get_attribute_name, get_static_attribute_value};

use herb::nodes::HTMLAttributeNode;
use herb::Visitor;

rule_visitor!(NoPositiveTabIndexVisitor);
define_parser_rule!(HTMLNoPositiveTabIndexRule, "html-no-positive-tab-index", Warning, NoPositiveTabIndexVisitor,
  parser_options: { action_view_helpers: true },
  introduced_in: "0.6.0"
);

impl Visitor for NoPositiveTabIndexVisitor {
  fn visit_html_attribute_node(&mut self, node: &HTMLAttributeNode) {
    if get_attribute_name(node).map(|name| name.to_lowercase()) == Some("tabindex".to_string()) {
      let tabindex_attribute = node;

      if let Some(value) = get_static_attribute_value(tabindex_attribute) {
        if let Ok(tab_index) = value.trim().parse::<i32>() {
          if tab_index > 0 {
            self.add_offense(
              "Do not use positive `tabindex` values as they are error prone and can severely disrupt navigation experience for keyboard users. Use `tabindex=\"0\"` to make an element focusable or `tabindex=\"-1\"` to remove it from the tab sequence.".to_string(),
              tabindex_attribute.location.required(),
            );
          }
        }
      }
    }

    self.walk_html_attribute_node(node);
  }
}
