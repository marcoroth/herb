use crate::herb_disable_comment_utils::parse_herb_disable_content;
use crate::location::RequiredLocation;

use herb::nodes::HerbDirectiveNode;
use herb::Visitor;

rule_visitor!(MissingRulesVisitor);
define_parser_rule!(
  HerbDisableCommentMissingRulesRule,
  "herb-disable-comment-missing-rules",
  Error,
  MissingRulesVisitor,
  parser_options: { herb_directives: true },
  introduced_in: "0.8.0"
);

impl Visitor for MissingRulesVisitor {
  fn visit_herb_directive_node(&mut self, node: &HerbDirectiveNode) {
    let content = match crate::rules::herb_disable_comment_base::herb_disable_comment_content(node) {
      Some(content) => content,
      None => return,
    };

    if parse_herb_disable_content(content).is_some() {
      return;
    }

    let trimmed = content.trim();

    if !trimmed.starts_with("herb:disable") {
      return;
    }

    let after_prefix = trimmed["herb:disable".len()..].trim();

    if !after_prefix.is_empty() {
      return;
    }

    self.add_offense(
      "`herb:disable` comment is missing rule names. Specify `all` or list specific rules to disable.",
      node.location.required(),
    );
  }
}
