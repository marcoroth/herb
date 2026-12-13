use crate::location::RequiredLocation;
use herb::nodes::{ERBCommentNode, ERBContentNode};
use herb::Visitor;

rule_visitor!(NoEmptyTagsVisitor);
define_parser_rule!(ERBNoEmptyTagsRule, "erb-no-empty-tags", { cli: Error, editor: Info }, NoEmptyTagsVisitor,
  introduced_in: "0.4.0"
);

impl NoEmptyTagsVisitor {
  fn check_tag(&mut self, content: Option<&herb::Token>, tag_closing: Option<&herb::Token>, location: &herb::Location) {
    let content = match content {
      Some(token) => &token.value,
      None => return,
    };

    if tag_closing.is_some_and(|token| token.value.is_empty()) {
      return;
    }

    if content.trim().is_empty() {
      self.offenses.push(crate::offense::UnboundOffense::with_tags(
        self.rule_name,
        "ERB tag should not be empty. Remove empty ERB tags or add content.".to_string(),
        location.clone(),
        vec!["unnecessary".to_string()],
      ));
    }
  }
}

impl Visitor for NoEmptyTagsVisitor {
  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let (content, tag_closing, location) = (node.content.clone(), node.tag_closing.clone(), node.location.clone());

    self.check_tag(content.as_ref(), tag_closing.as_ref(), location.required_ref());
    self.walk_erb_content_node(node);
  }

  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let (content, tag_closing, location) = (node.content.clone(), node.tag_closing.clone(), node.location.clone());

    self.check_tag(content.as_ref(), tag_closing.as_ref(), location.required_ref());
    self.walk_erb_comment_node(node);
  }
}
