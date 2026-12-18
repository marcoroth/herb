use crate::autofix::{for_each_node_array_mut, literal_node, location_matches};
use crate::location::RequiredLocation;
use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, ParserRule, Rule};

use herb::nodes::{AnyNode, DocumentNode, ERBContentNode};
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig, TemplateEngine};

pub struct ERBCommentSyntaxRule;

/// The non-blank lines that follow the comment the tag opens with.
fn lines_after_comment(content: &str) -> Vec<&str> {
  let Some(newline_index) = content.find('\n') else {
    return Vec::new();
  };

  content[newline_index + 1..]
    .split('\n')
    .map(|line| line.trim())
    .filter(|line| !line.is_empty())
    .collect()
}

fn text_after_on_same_line(lines: &[&str], location: &herb::Location) -> String {
  lines
    .get(location.end.line as usize - 1)
    .map(|line| line.chars().skip(location.end.column as usize).collect())
    .unwrap_or_default()
}

/// The leading `  #` that makes the content a Ruby comment, if it is one.
fn comment_marker_length(content: &str) -> Option<usize> {
  let trimmed = content.trim_start_matches(' ');
  let spaces = content.len() - trimmed.len();

  if spaces > 0 && trimmed.starts_with('#') {
    Some(spaces + 1)
  } else {
    None
  }
}

fn is_block_comment_start(code: &str) -> bool {
  match code.strip_prefix("=begin") {
    Some(rest) => rest.is_empty() || rest.starts_with(char::is_whitespace),
    None => false,
  }
}

fn is_end_marker(code: &str) -> bool {
  match code.strip_prefix("__END__") {
    Some(rest) => {
      let rest = rest.strip_prefix('\r').unwrap_or(rest);

      rest.is_empty() || rest.starts_with('\n')
    }
    None => false,
  }
}

struct CommentSyntaxVisitor<'rule> {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  lines: Vec<&'rule str>,
  template_engine: Option<TemplateEngine>,
}

impl CommentSyntaxVisitor<'_> {
  /// Whether changing the tag to `<%#` would change what the template renders,
  /// which depends on the trimming the engine applies around the tag.
  fn may_change_output(&self, node: &ERBContentNode, content: &str, has_code: bool) -> bool {
    let is_output = node.tag_opening.as_ref().is_some_and(|token| token.value.starts_with("<%="));

    if self.template_engine == Some(TemplateEngine::Erb) {
      return has_code || !is_output;
    }

    if has_code {
      return false;
    }

    let location = node.location.required();
    let after = text_after_on_same_line(&self.lines, &location);
    let last_line = match content.rfind('\n') {
      Some(index) => &content[index + 1..],
      None => content,
    };
    let comment_reaches_closing_tag = !last_line.trim().is_empty();
    let is_followed_by_newline = (location.end.line as usize) < self.lines.len();

    if !after.trim().is_empty() {
      return comment_reaches_closing_tag;
    }

    if comment_reaches_closing_tag {
      return !after.is_empty() && !is_followed_by_newline;
    }

    is_followed_by_newline && is_output
  }
}

impl Visitor for CommentSyntaxVisitor<'_> {
  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    if node.tag_opening.as_ref().is_some_and(|token| token.value.starts_with("<%%")) {
      return;
    }

    let content = match &node.content {
      Some(token) => token.value.clone(),
      None => return,
    };

    if comment_marker_length(&content).is_none() {
      return;
    }

    // a strict locals declaration written this way is reported by
    // `erb-strict-locals-comment-syntax`, which explains the Rails behaviour
    if crate::rules::erb_strict_locals_comment_syntax::extract_ruby_comment_content(&content)
      .is_some_and(crate::rules::erb_strict_locals_comment_syntax::looks_like_locals_declaration)
    {
      return;
    }

    let opening_tag = node.tag_opening.as_ref().map(|token| token.value.as_str()).unwrap_or("<%");

    let has_code = lines_after_comment(&content).iter().any(|line| !line.starts_with('#'));
    let is_unsafe = self.may_change_output(node, &content, has_code);

    let message = if has_code {
      format!("Move the comment in `{opening_tag} #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")
    } else if content.contains("herb:disable") {
      format!("Use `<%#` instead of `{opening_tag} #` for `herb:disable` directives. Herb directives only work with ERB comment syntax (`<%# ... %>`).")
    } else {
      format!("Use `<%#` instead of `{opening_tag} #`. Ruby comments immediately after ERB tags can cause parsing issues.")
    };

    let offense = UnboundOffense::new(self.rule_name, message, node.location.required());

    self.offenses.push(if is_unsafe { offense.unsafe_fix() } else { offense });
  }
}

impl Rule for ERBCommentSyntaxRule {
  fn name(&self) -> &'static str {
    "erb-comment-syntax"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.7.5")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn has_autofix(&self) -> bool {
    true
  }
}

impl ParserRule for ERBCommentSyntaxRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = CommentSyntaxVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      lines: context.source.split('\n').collect(),
      template_engine: context.template_engine,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }

  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, context: &LintContext) -> bool {
    let lines: Vec<&str> = context.source.split('\n').collect();
    let mut fixed = false;

    for_each_node_array_mut(document, &mut |array| {
      if fixed {
        return;
      }

      let Some(index) = array.iter().position(|node| match node {
        AnyNode::ERBContentNode(erb) => erb.location.as_ref().is_some_and(|location| location_matches(location, offense)),
        _ => false,
      }) else {
        return;
      };

      let AnyNode::ERBContentNode(node) = &mut array[index] else {
        return;
      };

      if node.tag_opening.is_none() || node.content.is_none() {
        return;
      }

      let content = node.content.as_ref().unwrap().value.clone();

      let Some(marker) = comment_marker_length(&content) else {
        return;
      };

      let rest_lines = lines_after_comment(&content);

      if rest_lines.iter().all(|line| line.starts_with('#')) {
        node.tag_opening.as_mut().unwrap().value = "<%#".to_string();
        node.content.as_mut().unwrap().value = content[marker..].to_string();
        fixed = true;

        return;
      }

      if rest_lines.iter().any(|line| line.starts_with('#')) {
        return;
      }

      if content.contains("herb:disable") {
        return;
      }

      let opening = node.tag_opening.as_ref().unwrap().value.clone();
      let closing = node.tag_closing.as_ref().map(|token| token.value.clone());

      if opening == "<%-" || closing.as_deref() != Some("%>") {
        return;
      }

      let Some(indentation) = line_indentation(&lines, &node.location.required()) else {
        return;
      };

      let newline_index = content.find('\n').unwrap();
      let rest = &content[newline_index + 1..];
      let first_line = &content[marker..newline_index];
      let line_break = if first_line.ends_with('\r') { "\r\n" } else { "\n" };
      let comment = first_line.trim_end();
      let code = rest.trim_start_matches([' ', '\t']);

      if is_block_comment_start(code) || is_end_marker(code) {
        return;
      }

      let separator = if code.starts_with('\n') || code.starts_with("\r\n") { "" } else { " " };
      let closing = closing.unwrap();

      array[index] = AnyNode::LiteralNode(Box::new(literal_node(&format!(
        "<%#{comment} %>{line_break}{indentation}{opening}{separator}{code}{closing}"
      ))));

      fixed = true;
    });

    fixed
  }
}

/// The whitespace a tag starts its line with, when the tag is alone on it.
fn line_indentation(lines: &[&str], location: &herb::Location) -> Option<String> {
  let before: String = lines
    .get(location.start.line as usize - 1)
    .map(|line| line.chars().take(location.start.column as usize).collect())
    .unwrap_or_default();

  if !before.chars().all(|character| character == ' ' || character == '\t') {
    return None;
  }

  let after = text_after_on_same_line(lines, location);
  let after = after.strip_suffix('\r').unwrap_or(&after);

  if !after.chars().all(|character| character == ' ' || character == '\t') {
    return None;
  }

  Some(before)
}
