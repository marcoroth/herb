use crate::location::RequiredLocation;
use herb::nodes::{ERBCommentNode, ERBContentNode};
use herb::Visitor;

rule_visitor!(CommentedOutOutputTagsVisitor);
define_parser_rule!(
  ERBNoCommentedOutOutputTagsRule,
  "erb-no-commented-out-output-tags",
  Info,
  CommentedOutOutputTagsVisitor,
  introduced_in: "0.10.3"
);

fn commented_out_output_tag(value: &str) -> Option<(String, String)> {
  let trimmed = value.trim_start_matches([' ', '\t']);
  let leading = &value[..value.len() - trimmed.len()];

  let equals: String = trimmed.chars().take_while(|character| *character == '=').collect();

  if equals.is_empty() || equals.len() > 2 {
    return None;
  }

  if trimmed[equals.len()..].starts_with('=') {
    return None;
  }

  Some((format!("{leading}{equals}"), equals))
}

impl CommentedOutOutputTagsVisitor {
  fn check_comment(&mut self, tag_opening: Option<&herb::Token>, content: Option<&herb::Token>, location: &herb::Location) {
    let opening = match tag_opening {
      Some(token) => &token.value,
      None => return,
    };

    if opening != "<%#" {
      return;
    }

    let value = match content {
      Some(token) => &token.value,
      None => return,
    };

    let (matched, equals) = match commented_out_output_tag(value) {
      Some(parts) => parts,
      None => return,
    };

    self.offenses.push(crate::offense::UnboundOffense::with_tags(
      self.rule_name,
      format!("`<%#{matched}` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%{equals}` if it's still needed."),
      location.clone(),
      vec!["unnecessary".to_string()],
    ));
  }
}

impl Visitor for CommentedOutOutputTagsVisitor {
  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let (tag_opening, content, location) = (node.tag_opening.clone(), node.content.clone(), node.location.clone());

    self.check_comment(tag_opening.as_ref(), content.as_ref(), location.required_ref());
    self.walk_erb_comment_node(node);
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let (tag_opening, content, location) = (node.tag_opening.clone(), node.content.clone(), node.location.clone());

    self.check_comment(tag_opening.as_ref(), content.as_ref(), location.required_ref());
    self.walk_erb_content_node(node);
  }
}
