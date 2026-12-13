use crate::herb_disable_comment_utils::parse_herb_disable_content;
use crate::location::RequiredLocation;

use herb::nodes::HerbDirectiveNode;
use herb::Visitor;

rule_visitor!(NoRedundantAllVisitor);
define_parser_rule!(
  HerbDisableCommentNoRedundantAllRule,
  "herb-disable-comment-no-redundant-all",
  Warning,
  NoRedundantAllVisitor,
  parser_options: { herb_directives: true },
  introduced_in: "0.8.0"
);

impl Visitor for NoRedundantAllVisitor {
  fn visit_herb_directive_node(&mut self, node: &HerbDirectiveNode) {
    let content = match crate::rules::herb_disable_comment_base::herb_disable_comment_content(node) {
      Some(content) => content,
      None => return,
    };

    let herb_disable = match parse_herb_disable_content(content) {
      Some(hd) => hd,
      None => return,
    };

    if !herb_disable.rule_names.contains(&"all".to_string()) {
      return;
    }

    if herb_disable.rule_names.len() <= 1 {
      return;
    }

    let all_detail = match herb_disable.rule_name_details.iter().find(|d| d.name == "all") {
      Some(d) => d,
      None => return,
    };

    let content_location = match &node.content {
      Some(token) => &token.location,
      None => return,
    };

    let location = all_detail.location(content_location.required_ref()).unwrap_or_else(|| node.location.required());

    self.add_offense(
      "Using `all` with specific rules is redundant. Use `herb:disable all` by itself or list only specific rules.",
      location,
    );
  }
}
