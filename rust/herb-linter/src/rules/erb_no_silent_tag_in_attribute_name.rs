use crate::location::RequiredLocation;
use herb::nodes::{AnyNode, HTMLAttributeNameNode};
use herb::Visitor;

const SILENT_TAGS: &[&str] = &["<%", "<%-", "<%#"];

rule_visitor!(NoSilentTagInAttributeNameVisitor);
define_parser_rule!(
  ERBNoSilentTagInAttributeNameRule,
  "erb-no-silent-tag-in-attribute-name",
  Error,
  NoSilentTagInAttributeNameVisitor,
  introduced_in: "0.6.0"
);

impl Visitor for NoSilentTagInAttributeNameVisitor {
  fn visit_html_attribute_name_node(&mut self, node: &HTMLAttributeNameNode) {
    for child in &node.children {
      let erb = match child {
        AnyNode::ERBContentNode(erb) => Some((erb.tag_opening.clone(), erb.location.clone())),
        AnyNode::ERBCommentNode(erb) => Some((erb.tag_opening.clone(), erb.location.clone())),
        _ => None,
      };

      if let Some((tag_opening, erb_location)) = erb {
        if let Some(tag_opening) = tag_opening {
          if SILENT_TAGS.contains(&tag_opening.value.as_str()) {
            self.add_offense(
              format!(
                "Remove silent ERB tag from HTML attribute name. Silent ERB tags (`{}`) do not output content and should not be used in attribute names.",
                tag_opening.value
              ),
              erb_location.required(),
            );
          }
        }
      }
    }

    self.walk_html_attribute_name_node(node);
  }
}
