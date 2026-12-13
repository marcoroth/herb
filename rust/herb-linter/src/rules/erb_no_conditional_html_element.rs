use crate::location::RequiredLocation;
use herb::nodes::HTMLConditionalElementNode;
use herb::Visitor;

rule_visitor!(NoConditionalHTMLElementVisitor);
define_parser_rule!(
  ERBNoConditionalHTMLElementRule,
  "erb-no-conditional-html-element",
  Error,
  NoConditionalHTMLElementVisitor,
  introduced_in: "0.9.0"
);

impl Visitor for NoConditionalHTMLElementVisitor {
  fn visit_html_conditional_element_node(&mut self, node: &HTMLConditionalElementNode) {
    let tag_name = node.tag_name.as_ref().map(|token| token.value.as_str()).unwrap_or("element");

    let condition = if node.condition.is_empty() { "condition" } else { &node.condition };

    let suggestion = if self.framework == Some(herb_config::Framework::ActionView) {
      format!(
        "Consider using a `capture` block instead:\n\n\
<% content = capture do %>\n  \
... your content here ...\n\
<% end %>\n\n\
<%= {condition} ? content_tag(:{tag_name}, content) : content %>"
      )
    } else {
      "Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.".to_string()
    };

    let message = format!(
      "Avoid opening and closing `<{tag_name}>` tags in separate conditional blocks with the same condition. \
This pattern is difficult to read and maintain. {suggestion}"
    );

    self.add_offense(message, node.location.required());

    self.walk_html_conditional_element_node(node);
  }
}
