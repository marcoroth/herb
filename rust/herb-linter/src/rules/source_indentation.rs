use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, Rule, SourceRule};

use herb::{Location, Position};

define_source_rule!(SourceIndentationRule, "source-indentation", Error, has_autofix: true, autocorrectable: true,
  introduced_in: "0.9.3"
);

/// Rewrites a line's leading whitespace in the configured indent style,
/// mirroring the printer's `convertIndentation`.
fn convert_indentation(line: &str, indent_width: usize, indents_with_tabs: bool) -> String {
  let leading_length = line
    .char_indices()
    .find(|(_, character)| *character != ' ' && *character != '\t')
    .map(|(index, _)| index)
    .unwrap_or(line.len());

  if leading_length == 0 {
    return line.to_string();
  }

  let leading = &line[..leading_length];
  let normalized = leading.replace('\t', &" ".repeat(indent_width));

  let replaced = if indents_with_tabs && indent_width > 0 {
    format!(
      "{}{}",
      "\t".repeat(normalized.len() / indent_width),
      " ".repeat(normalized.len() % indent_width)
    )
  } else {
    normalized
  };

  format!("{replaced}{}", &line[leading_length..])
}

/// Length of the line's leading whitespace when it contains the character the
/// configured indent style disallows.
fn disallowed_indentation_length(line: &str, disallowed: char) -> Option<usize> {
  let mut length = 0;
  let mut has_disallowed = false;

  for character in line.chars() {
    if character == '\n' || !character.is_whitespace() {
      break;
    }

    if character == disallowed {
      has_disallowed = true;
    }

    length += character.len_utf8();
  }

  if has_disallowed {
    Some(length)
  } else {
    None
  }
}

impl SourceRule for SourceIndentationRule {
  fn check(&self, source: &str, context: &LintContext) -> Vec<UnboundOffense> {
    let mut offenses = Vec::new();
    let mut line_number: u32 = 1;

    let indents_with_tabs = context.indent_style == Some(herb_config::IndentStyle::Tab);
    let disallowed = if indents_with_tabs { ' ' } else { '\t' };

    let message = if indents_with_tabs {
      "Indent with tabs instead of spaces."
    } else {
      "Indent with spaces instead of tabs."
    };

    for line in source.split('\n') {
      if let Some(length) = disallowed_indentation_length(line, disallowed) {
        offenses.push(UnboundOffense::new(
          <Self as Rule>::name(self),
          message,
          Location::new(Position::new(line_number, 0), Position::new(line_number, length as u32)),
        ));
      }

      line_number += 1;
    }

    offenses
  }
  fn autofix(&self, _offense: &Offense, source: &str, context: &LintContext) -> Option<String> {
    let indent_width = context.indent_width.unwrap_or(2);
    let indents_with_tabs = context.indent_style == Some(herb_config::IndentStyle::Tab);

    let fixed: Vec<String> = source
      .split('\n')
      .map(|line| convert_indentation(line, indent_width, indents_with_tabs))
      .collect();

    Some(fixed.join("\n"))
  }
}
