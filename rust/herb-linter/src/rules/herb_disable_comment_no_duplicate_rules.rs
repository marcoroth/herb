use std::collections::HashMap;

use crate::herb_disable_comment_utils::parse_herb_disable_content;
use crate::location::RequiredLocation;

use herb::nodes::HerbDirectiveNode;
use herb::Visitor;

rule_visitor!(NoDuplicateRulesVisitor);
define_parser_rule!(
  HerbDisableCommentNoDuplicateRulesRule,
  "herb-disable-comment-no-duplicate-rules",
  Warning,
  NoDuplicateRulesVisitor,
  parser_options: { herb_directives: true },
  introduced_in: "0.8.0"
);

impl Visitor for NoDuplicateRulesVisitor {
  fn visit_herb_directive_node(&mut self, node: &HerbDirectiveNode) {
    let content = match crate::rules::herb_disable_comment_base::herb_disable_comment_content(node) {
      Some(content) => content,
      None => return,
    };

    let herb_disable = match parse_herb_disable_content(content) {
      Some(hd) => hd,
      None => return,
    };

    let content_location = match &node.content {
      Some(token) => &token.location,
      None => return,
    };

    let mut seen: HashMap<String, usize> = HashMap::new();

    for (index, rule_detail) in herb_disable.rule_name_details.iter().enumerate() {
      if seen.contains_key(&rule_detail.name) {
        let location = rule_detail
          .location(content_location.required_ref())
          .unwrap_or_else(|| node.location.required());

        self.add_offense(
          format!("Duplicate rule `{}` in `herb:disable` comment. Remove the duplicate.", rule_detail.name),
          location,
        );
      } else {
        seen.insert(rule_detail.name.clone(), index);
      }
    }
  }
}
