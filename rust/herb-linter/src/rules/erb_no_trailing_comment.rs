use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};

use herb::nodes::*;
use herb::{Location, ParseResult, Token, Visitor};
use herb_config::{Severity, SeverityConfig, TemplateEngine};

const RUBY_OPENINGS: &[&str] = &["<%", "<%-", "<%=", "<%=="];
const STATEMENT_OPENINGS: &[&str] = &["<%", "<%-"];
const INLINE_COMMENT: u32 = 0;

const BREAKING_MESSAGE: &str = "A Ruby comment at the end of an ERB tag also comments out the code that the template engine appends after the tag. Move the comment into a separate `<%# %>` tag, or put the closing `%>` on its own line.";
const FRAGILE_MESSAGE: &str = "Avoid Ruby comments at the end of ERB tags. This tag still renders correctly, but the comment breaks the template as soon as anything else is added to this line or the template is rendered by an engine that doesn't trim it. Move the comment into a separate `<%# %>` tag, or put the closing `%>` on its own line.";
const BREAKING_DEBUG_DISABLE_MESSAGE: &str = "A `# herb:debug disable` comment inside an ERB tag is deprecated, and it also comments out the code that the template engine appends after the tag. Move it into its own `<%# herb:debug disable %>` tag right after this one.";
const DEBUG_DISABLE_MESSAGE: &str =
  "A `# herb:debug disable` comment inside an ERB tag is deprecated. Move it into its own `<%# herb:debug disable %>` tag right after this one.";

/// Mirrors `/^#[ \t]*herb:debug[ \t]+disable[ \t]*$/`.
fn is_debug_disable_comment(comment: &str) -> bool {
  let Some(rest) = comment.strip_prefix('#') else {
    return false;
  };

  let rest = rest.trim_start_matches([' ', '\t']);

  let Some(rest) = rest.strip_prefix("herb:debug") else {
    return false;
  };

  let trimmed = rest.trim_start_matches([' ', '\t']);

  if trimmed.len() == rest.len() {
    return false;
  }

  let Some(rest) = trimmed.strip_prefix("disable") else {
    return false;
  };

  rest.trim_end_matches([' ', '\t']).is_empty()
}

pub struct ERBNoTrailingCommentRule;

struct TrailingComment {
  start: usize,
  end: usize,
}

/// Whether the content starts with spaces and then a `#`, which makes the whole
/// tag a comment instead of a trailing one.
fn is_comment_only(content: &str) -> bool {
  let trimmed = content.trim_start_matches(' ');

  trimmed.len() < content.len() && trimmed.starts_with('#')
}

fn find_trailing_comment(content: &str) -> Option<TrailingComment> {
  let code = content.trim_end();
  let trailing = &content[code.len()..];

  if trailing.contains('\n') {
    return None;
  }

  let parse_result = herb::parse_ruby(code).ok()?;
  let root = herb::prism::deserialize(&parse_result.serialize(), code)?;

  for (comment_type, start, end) in &root.comments {
    if *comment_type != INLINE_COMMENT {
      continue;
    }

    if *end < code.len() {
      continue;
    }

    return Some(TrailingComment { start: *start, end: *end });
  }

  None
}

struct NoTrailingCommentVisitor<'rule> {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  lines: Vec<&'rule str>,
  template_engine: Option<TemplateEngine>,
}

impl NoTrailingCommentVisitor<'_> {
  fn is_on_trimmed_line(&self, opening: Option<&Token>, closing: Option<&Token>) -> bool {
    let (opening, closing) = match (opening, closing) {
      (Some(opening), Some(closing)) => (opening.location.required_ref(), closing.location.required_ref()),
      _ => return false,
    };

    let start_line = match self.lines.get(opening.start.line as usize - 1) {
      Some(line) => *line,
      None => "",
    };

    let end_line = match self.lines.get(closing.end.line as usize - 1) {
      Some(line) => *line,
      None => "",
    };

    let before: String = start_line.chars().take(opening.start.column as usize).collect();
    let after: String = end_line.chars().skip(closing.end.column as usize).collect();

    let blank_before = before.chars().all(|character| character == ' ' || character == '\t');
    let blank_after = after.chars().all(|character| character == ' ' || character == '\t' || character == '\r');

    blank_before && blank_after
  }

  fn comment_location(content_start: &herb::Position, content: &str, comment: &TrailingComment) -> Location {
    let prefix = &content[..comment.start];
    let lines: Vec<&str> = prefix.split('\n').collect();

    let line = content_start.line + lines.len() as u32 - 1;

    let column = if lines.len() == 1 {
      content_start.column + lines[0].encode_utf16().count() as u32
    } else {
      lines[lines.len() - 1].encode_utf16().count() as u32
    };

    let length = content[comment.start..comment.end].encode_utf16().count() as u32;

    Location::from(line, column, line, column + length)
  }

  fn check_erb(&mut self, opening: Option<&Token>, closing: Option<&Token>, content_token: Option<&Token>) {
    let opening_value = match opening {
      Some(opening) if RUBY_OPENINGS.contains(&opening.value.as_str()) => opening.value.clone(),
      _ => return,
    };

    let content_token = match content_token {
      Some(content_token) if content_token.value.contains('#') => content_token,
      _ => return,
    };

    let content = content_token.value.clone();

    if is_comment_only(&content) {
      return;
    }

    let comment = match find_trailing_comment(&content) {
      Some(comment) => comment,
      None => return,
    };

    let trimmed = STATEMENT_OPENINGS.contains(&opening_value.as_str()) && self.is_on_trimmed_line(opening, closing);
    let breaks = self.template_engine != Some(TemplateEngine::Herb) && !trimmed;

    let location = Self::comment_location(&content_token.location.required().start, &content, &comment);

    let is_debug_disable = is_debug_disable_comment(&content[comment.start..comment.end]);

    let message = match (breaks, is_debug_disable) {
      (true, true) => BREAKING_DEBUG_DISABLE_MESSAGE,
      (false, true) => DEBUG_DISABLE_MESSAGE,
      (true, false) => BREAKING_MESSAGE,
      (false, false) => FRAGILE_MESSAGE,
    };

    let tags = if is_debug_disable { vec!["deprecated".to_string()] } else { Vec::new() };

    let offense = if breaks {
      UnboundOffense::with_tags(self.rule_name, message, location, tags)
    } else {
      UnboundOffense {
        severity: Some(Severity::Warning),
        ..UnboundOffense::with_tags(self.rule_name, message, location, tags)
      }
    };

    self.offenses.push(offense.not_autofixable());
  }
}

macro_rules! erb_visit {
  ($method:ident, $walk:ident, $node:ty) => {
    fn $method(&mut self, node: &$node) {
      let (opening, closing, content) = (node.tag_opening.clone(), node.tag_closing.clone(), node.content.clone());

      self.check_erb(opening.as_ref(), closing.as_ref(), content.as_ref());
      self.$walk(node);
    }
  };
}

impl Visitor for NoTrailingCommentVisitor<'_> {
  erb_visit!(visit_erb_content_node, walk_erb_content_node, ERBContentNode);
  erb_visit!(visit_erb_if_node, walk_erb_if_node, ERBIfNode);
  erb_visit!(visit_erb_unless_node, walk_erb_unless_node, ERBUnlessNode);
  erb_visit!(visit_erb_else_node, walk_erb_else_node, ERBElseNode);
  erb_visit!(visit_erb_when_node, walk_erb_when_node, ERBWhenNode);
  erb_visit!(visit_erb_in_node, walk_erb_in_node, ERBInNode);
  erb_visit!(visit_erb_case_node, walk_erb_case_node, ERBCaseNode);
  erb_visit!(visit_erb_case_match_node, walk_erb_case_match_node, ERBCaseMatchNode);
  erb_visit!(visit_erb_while_node, walk_erb_while_node, ERBWhileNode);
  erb_visit!(visit_erb_until_node, walk_erb_until_node, ERBUntilNode);
  erb_visit!(visit_erb_for_node, walk_erb_for_node, ERBForNode);
  erb_visit!(visit_erb_begin_node, walk_erb_begin_node, ERBBeginNode);
  erb_visit!(visit_erb_rescue_node, walk_erb_rescue_node, ERBRescueNode);
  erb_visit!(visit_erb_ensure_node, walk_erb_ensure_node, ERBEnsureNode);
  erb_visit!(visit_erb_block_node, walk_erb_block_node, ERBBlockNode);
  erb_visit!(visit_erb_iteration_block_node, walk_erb_iteration_block_node, ERBIterationBlockNode);
  erb_visit!(visit_erb_yield_node, walk_erb_yield_node, ERBYieldNode);
  erb_visit!(visit_erb_render_node, walk_erb_render_node, ERBRenderNode);
  erb_visit!(visit_erb_end_node, walk_erb_end_node, ERBEndNode);
}

impl Rule for ERBNoTrailingCommentRule {
  fn name(&self) -> &'static str {
    "erb-no-trailing-comment"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.2")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.2")
  }

  fn consumes_parser_errors(&self) -> bool {
    true
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }
}

impl ParserRule for ERBNoTrailingCommentRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = result.value.source.as_ref().map(|source| source.to_string()).unwrap_or_default();
    let lines: Vec<&str> = source.split('\n').collect();

    let mut visitor = NoTrailingCommentVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      lines,
      template_engine: context.template_engine,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
