use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::location_from_content_offset;

use herb::nodes::ERBCommentNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbSlotsValidModeRule;

const MODES: &[&str] = &["client", "server"];

/// Splits a `herb:slots` directive's content into the leading trim marker and
/// whitespace, and everything after the keyword, matching
/// `/^(-?\s*)(herb:slots)\b(.*?)-?\s*$/s`.
fn split_slots_directive(content: &str) -> Option<(usize, String)> {
  let leading = {
    let without_marker = content.strip_prefix('-').map(|rest| (rest, 1)).unwrap_or((content, 0));
    let trimmed = without_marker.0.trim_start();

    without_marker.1 + (without_marker.0.len() - trimmed.len())
  };

  let rest = content[leading..].strip_prefix("herb:slots")?;

  if rest.chars().next().is_some_and(|character| character.is_alphanumeric() || character == '_') {
    return None;
  }

  let remainder = {
    let trimmed = rest.trim_end();

    trimmed.strip_suffix('-').unwrap_or(trimmed)
  };

  Some((leading + "herb:slots".len(), remainder.to_string()))
}

struct SlotsValidModeVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
}

impl SlotsValidModeVisitor {
  /// Spans the options the directive names, so the offense points at them and
  /// not the whole comment.
  fn option_location(node: &ERBCommentNode, remainder_offset: usize, remainder: &str, tokens: &[String]) -> herb::Location {
    let content = match node.content.as_ref() {
      Some(content) => content,
      None => return node.location.required(),
    };

    let first = remainder.find(tokens[0].as_str()).unwrap_or(0);
    let last_token = &tokens[tokens.len() - 1];
    let last = remainder.rfind(last_token.as_str()).unwrap_or(0) + last_token.len();

    let base = content.location.required().start.clone();

    let start = location_from_content_offset(base.line, base.column, &content.value, remainder_offset + first);
    let end = location_from_content_offset(base.line, base.column, &content.value, remainder_offset + last);

    herb::Location::from(start.start.line, start.start.column, end.start.line, end.start.column)
  }
}

impl Visitor for SlotsValidModeVisitor {
  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = node.content.as_ref().map(|token| token.value.clone()).unwrap_or_default();

    let (remainder_offset, remainder) = match split_slots_directive(&content) {
      Some(found) => found,
      None => return,
    };

    let tokens: Vec<String> = remainder
      .split_whitespace()
      .filter(|token| !token.is_empty() && *token != "-")
      .map(|token| token.to_string())
      .collect();

    if tokens.is_empty() || (tokens.len() == 1 && MODES.contains(&tokens[0].as_str())) {
      return;
    }

    let spelled = tokens.join(" ");

    let resolved = remainder
      .split(|character: char| !character.is_alphanumeric() && character != '_')
      .find(|word| MODES.contains(word))
      .unwrap_or("server");

    let location = Self::option_location(node, remainder_offset, &remainder, &tokens);

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      format!(
        "`herb:slots {spelled}` does not name a single mode, and the engine silently resolves it to `{resolved}`. Write `<%# herb:slots client %>` or `<%# herb:slots server %>`."
      ),
      location,
    ));
  }
}

impl Rule for HerbSlotsValidModeRule {
  fn name(&self) -> &'static str {
    "herb-slots-valid-mode"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }
}

impl ParserRule for HerbSlotsValidModeRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = SlotsValidModeVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
