use crate::autofix::{for_each_erb_mut, location_contains, location_matches, ErbTokensMut};
use crate::location::RequiredLocation;
use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, ParserRule, Rule};

use herb::errors::AnyError;
use herb::nodes::{AnyNode, DocumentNode, ERBCommentNode, ERBContentNode, ERBStrictLocalsNode};
use herb::Visitor;
use herb::{ParseResult, Token};
use herb_config::{Severity, SeverityConfig};

const LOCALS_PREFIX: &str = "locals:";

pub struct ERBStrictLocalsCommentSyntaxRule;

enum StrictLocalsFix {
  ErbCommentTag,
  PluralLocals,
  ColonAfterLocals,
  SpaceAfterColon,
  WrapParameters,
  CloseParameters,
  RemoveExtraCommas,
  KeywordArgument(String),
}

struct Parameters {
  open: usize,
  close: Option<usize>,
  commas: Vec<usize>,
}

struct Segment {
  start: usize,
  end: usize,
}

fn extract_erb_comment_content(content: &str) -> &str {
  content.trim()
}

pub(crate) fn extract_ruby_comment_content(content: &str) -> Option<&str> {
  let after_hash = content.trim_start().strip_prefix('#')?;
  let comment = after_hash.trim_start();

  if comment.contains('\n') {
    return None;
  }

  Some(comment.trim_end())
}

fn strip_locals_prefix(content: &str) -> Option<&str> {
  let rest = if let Some(rest) = content.strip_prefix("locals") {
    rest
  } else if let Some(rest) = content.strip_prefix("local") {
    rest
  } else {
    return None;
  };

  if rest.chars().next().is_some_and(|character| character.is_alphanumeric() || character == '_') {
    return None;
  }

  Some(rest)
}

fn has_locals_like_syntax(content: &str) -> bool {
  content.contains('(') || content.contains(':') || content.contains(')')
}

pub(crate) fn looks_like_locals_declaration(content: &str) -> bool {
  strip_locals_prefix(content).is_some() && has_locals_like_syntax(content)
}

fn content_location(content: Option<&Token>, fallback: &herb::Location, offset: usize, length: usize) -> herb::Location {
  let content = match content {
    Some(content) => content,
    None => return fallback.clone(),
  };

  let base = content.location.required().start.clone();

  let start = crate::utils::source_slice::location_from_content_offset(base.line, base.column, &content.value, offset).start;
  let end = crate::utils::source_slice::location_from_content_offset(base.line, base.column, &content.value, offset + length).start;

  herb::Location { start, end }
}

fn content_match_location(content: Option<&Token>, fallback: &herb::Location, text: &str) -> herb::Location {
  match content.and_then(|content| content.value.find(text)) {
    Some(offset) => content_location(content, fallback, offset, text.len()),
    None => fallback.clone(),
  }
}

fn detect_locals_without_colon(content: &str) -> bool {
  content.starts_with("locals(") || content.starts_with("local(")
}

fn detect_singular_local(content: &str) -> bool {
  content.starts_with("local:")
}

fn detect_missing_colon_before_parens(content: &str) -> bool {
  content.strip_prefix("locals").is_some_and(|rest| {
    let after_space = rest.trim_start();

    after_space.len() < rest.len() && after_space.starts_with('(')
  })
}

fn error_of_type(errors: &[AnyError], error_type: &str) -> Option<herb::Location> {
  errors
    .iter()
    .find(|error| error.error_type() == error_type)
    .map(|error| error.location().clone())
}

fn has_error(errors: &[AnyError], error_type: &str) -> bool {
  errors.iter().any(|error| error.error_type() == error_type)
}

fn skip_string_literal(bytes: &[u8], index: usize) -> usize {
  let quote = bytes[index];
  let mut cursor = index + 1;

  while cursor < bytes.len() {
    if bytes[cursor] == b'\\' {
      cursor += 2;

      continue;
    }

    if bytes[cursor] == quote {
      return cursor + 1;
    }

    cursor += 1;
  }

  cursor
}

fn scan_parameters(content: &str, open: usize) -> Parameters {
  let bytes = content.as_bytes();
  let mut commas: Vec<usize> = Vec::new();

  let mut depth: i32 = 0;
  let mut cursor = open;

  while cursor < bytes.len() {
    let character = bytes[cursor];

    if character == b'"' || character == b'\'' {
      cursor = skip_string_literal(bytes, cursor);

      continue;
    }

    if character == b'(' || character == b'[' || character == b'{' {
      depth += 1;
    } else if character == b')' || character == b']' || character == b'}' {
      depth -= 1;

      if depth == 0 {
        return Parameters {
          open,
          close: Some(cursor),
          commas,
        };
      }
    } else if character == b',' && depth == 1 {
      commas.push(cursor);
    }

    cursor += 1;
  }

  Parameters { open, close: None, commas }
}

fn find_parameters(content: &str) -> Option<Parameters> {
  let open = content.find('(')?;

  Some(scan_parameters(content, open))
}

fn segments_of(parameters: &Parameters) -> Vec<Segment> {
  let close = match parameters.close {
    Some(close) => close,
    None => return Vec::new(),
  };

  let mut boundaries = vec![parameters.open];
  boundaries.extend(parameters.commas.iter().copied());
  boundaries.push(close);

  boundaries
    .windows(2)
    .map(|pair| Segment {
      start: pair[0] + 1,
      end: pair[1],
    })
    .collect()
}

fn is_bare_identifier(text: &str) -> bool {
  let mut characters = text.chars();

  match characters.next() {
    Some(first) if first.is_ascii_lowercase() || first == '_' => {}
    _ => return false,
  }

  characters.all(|character| character.is_ascii_alphanumeric() || character == '_')
}

fn keywordize_parameters(content: &str, parameters: &Parameters, name: Option<&str>) -> Option<String> {
  let mut result = content.to_string();
  let mut changed = false;

  for segment in segments_of(parameters).into_iter().rev() {
    let text = &content[segment.start..segment.end];

    if !is_bare_identifier(text.trim()) {
      continue;
    }

    if let Some(name) = name {
      if text.trim() != name {
        continue;
      }
    }

    let insert_at = segment.start + text.trim_end().len();

    result.insert(insert_at, ':');
    changed = true;

    if name.is_some() {
      break;
    }
  }

  if changed {
    Some(result)
  } else {
    None
  }
}

fn suggested_parameters(inner: &str) -> String {
  let parameters = format!("({inner})");
  let scanned = scan_parameters(&parameters, 0);

  keywordize_parameters(&parameters, &scanned, None).unwrap_or(parameters)
}

fn extra_comma_ranges(content: &str, parameters: &Parameters) -> Option<Vec<Segment>> {
  let close = parameters.close?;
  let bytes = content.as_bytes();
  let mut ranges: Vec<Segment> = Vec::new();

  for &comma in &parameters.commas {
    let mut before = comma - 1;
    let mut after = comma + 1;

    while before > parameters.open && (bytes[before] as char).is_whitespace() {
      before -= 1;
    }

    while after < close && (bytes[after] as char).is_whitespace() {
      after += 1;
    }

    if before == parameters.open {
      ranges.push(Segment { start: comma, end: after });
    } else if after == close || bytes[before] == b',' {
      ranges.push(Segment {
        start: before + 1,
        end: comma + 1,
      });
    }
  }

  Some(ranges)
}

fn remove_extra_commas(content: &str, parameters: &Parameters) -> Option<String> {
  let ranges = extra_comma_ranges(content, parameters)?;

  if ranges.is_empty() {
    return None;
  }

  let mut result = content.to_string();

  for range in ranges.into_iter().rev() {
    result.replace_range(range.start..range.end, "");
  }

  Some(result)
}

fn fix_for_message(message: &str) -> Option<StrictLocalsFix> {
  if message.starts_with("Use `<%#` instead of") {
    return Some(StrictLocalsFix::ErbCommentTag);
  }

  if message == "Use `locals:` (plural), not `local:`." {
    return Some(StrictLocalsFix::PluralLocals);
  }

  if message.starts_with("Use `locals:` with a colon") {
    return Some(StrictLocalsFix::ColonAfterLocals);
  }

  if message.starts_with("Missing space after `locals:`") {
    return Some(StrictLocalsFix::SpaceAfterColon);
  }

  if message.starts_with("Strict locals declarations always need parentheses") || message.starts_with("Strict locals parameters must be wrapped in parentheses")
  {
    return Some(StrictLocalsFix::WrapParameters);
  }

  if message.starts_with("Unbalanced parentheses in the strict locals declaration") {
    return Some(StrictLocalsFix::CloseParameters);
  }

  if message == "Remove the extra comma from the strict locals parameters." {
    return Some(StrictLocalsFix::RemoveExtraCommas);
  }

  if let Some(rest) = message.strip_prefix("Strict locals only support keyword arguments. Use `") {
    let name = rest.split(":`").next()?;

    return Some(StrictLocalsFix::KeywordArgument(name.to_string()));
  }

  None
}

fn replace_colon_after_locals(content: &str) -> Option<String> {
  for (start, _) in content.char_indices() {
    if let Some(rest) = content[start..].strip_prefix("local") {
      let rest = rest.strip_prefix('s').unwrap_or(rest);
      let after_whitespace = rest.trim_start();

      if after_whitespace.starts_with('(') {
        let open = content.len() - after_whitespace.len();

        return Some(format!("{}locals: ({}", &content[..start], &content[open + 1..]));
      }
    }
  }

  None
}

fn insert_space_after_colon(content: &str) -> Option<String> {
  let mut index = 0;

  while let Some(position) = content[index..].find(LOCALS_PREFIX) {
    let start = index + position;
    let after = start + LOCALS_PREFIX.len();

    match content[after..].chars().next() {
      Some(character) if !character.is_whitespace() => {
        return Some(format!("{}locals: {}", &content[..start], &content[after..]));
      }
      _ => index = start + 1,
    }
  }

  None
}

fn apply_fix(tokens: &mut ErbTokensMut<'_>, fix: &StrictLocalsFix) -> bool {
  let tag_opening = match tokens.tag_opening.as_mut() {
    Some(token) => token,
    None => return false,
  };

  let content_token = match tokens.content.as_mut() {
    Some(token) => token,
    None => return false,
  };

  let content = content_token.value.clone();

  match fix {
    StrictLocalsFix::ErbCommentTag => {
      let after_whitespace = content.trim_start();

      if !after_whitespace.starts_with('#') {
        return false;
      }

      let matched = content.len() - after_whitespace.len() + 1;

      tag_opening.value = "<%#".to_string();
      content_token.value = content[matched..].to_string();

      true
    }

    StrictLocalsFix::PluralLocals => {
      if !content.contains("local:") {
        return false;
      }

      content_token.value = content.replacen("local:", "locals:", 1);

      true
    }

    StrictLocalsFix::ColonAfterLocals => match replace_colon_after_locals(&content) {
      Some(fixed) => {
        content_token.value = fixed;

        true
      }
      None => false,
    },

    StrictLocalsFix::SpaceAfterColon => match insert_space_after_colon(&content) {
      Some(fixed) => {
        content_token.value = fixed;

        true
      }
      None => false,
    },

    StrictLocalsFix::WrapParameters => {
      let index = match content.find(LOCALS_PREFIX) {
        Some(index) => index,
        None => return false,
      };

      let head = &content[..index + LOCALS_PREFIX.len()];
      let rest = &content[index + LOCALS_PREFIX.len()..];
      let trailing = &rest[rest.trim_end().len()..];

      content_token.value = format!("{} {}{}", head, suggested_parameters(rest.trim()), trailing);

      true
    }

    StrictLocalsFix::CloseParameters => {
      match find_parameters(&content) {
        Some(parameters) if parameters.close.is_none() => {}
        _ => return false,
      }

      let head = content.trim_end();

      content_token.value = format!("{}){}", head, &content[head.len()..]);

      true
    }

    StrictLocalsFix::RemoveExtraCommas => {
      let parameters = match find_parameters(&content) {
        Some(parameters) => parameters,
        None => return false,
      };

      match remove_extra_commas(&content, &parameters) {
        Some(fixed) => {
          content_token.value = fixed;

          true
        }
        None => false,
      }
    }

    StrictLocalsFix::KeywordArgument(name) => {
      let parameters = match find_parameters(&content) {
        Some(parameters) => parameters,
        None => return false,
      };

      match keywordize_parameters(&content, &parameters, Some(name)) {
        Some(fixed) => {
          content_token.value = fixed;

          true
        }
        None => false,
      }
    }
  }
}

pub(crate) fn is_partial_file_opt(file_name: Option<&str>) -> Option<bool> {
  Some(crate::rules::file_utils::is_partial_file(file_name?))
}

struct StrictLocalsCommentSyntaxVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
}

impl StrictLocalsCommentSyntaxVisitor {
  fn report_extra_commas(&mut self, node: &ERBStrictLocalsNode, content: &str) -> bool {
    let parameters = match find_parameters(content) {
      Some(parameters) => parameters,
      None => return false,
    };

    let ranges = match extra_comma_ranges(content, &parameters) {
      Some(ranges) if !ranges.is_empty() => ranges,
      _ => return false,
    };

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      "Remove the extra comma from the strict locals parameters.",
      content_location(node.content.as_ref(), node.location.required_ref(), ranges[0].start, 1),
    ));

    true
  }

  fn report_syntax_errors(&mut self, node: &ERBStrictLocalsNode, content: &str) -> bool {
    let syntax_errors: Vec<&AnyError> = node.errors.iter().filter(|error| error.error_type() == "RUBY_PARSE_ERROR").collect();

    if syntax_errors.is_empty() {
      return false;
    }

    let parameters = find_parameters(content);

    if let Some(ref parameters) = parameters {
      if parameters.close.is_none() {
        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          "Unbalanced parentheses in the strict locals declaration. Add the missing closing `)`.",
          content_location(node.content.as_ref(), node.location.required_ref(), parameters.open, 1),
        ));

        return true;
      }
    }

    let error_message = match syntax_errors[0] {
      AnyError::RubyParseError(error) => error.error_message.as_str(),
      error => error.message(),
    };

    self.offenses.push(
      UnboundOffense::new(
        self.rule_name,
        format!("Invalid Ruby syntax in the strict locals declaration: {}.", error_message),
        syntax_errors[0].location().clone(),
      )
      .not_autofixable(),
    );

    true
  }

  fn report_argument_errors(&mut self, node: &ERBStrictLocalsNode) {
    for local in &node.locals {
      let local = match local {
        AnyNode::RubyParameterNode(local) => local,
        _ => continue,
      };

      let name = local.name.as_ref().map(|token| token.value.as_str()).unwrap_or("");

      for error in &local.errors {
        match error.error_type() {
          "STRICT_LOCALS_POSITIONAL_ARGUMENT_ERROR" => self.offenses.push(UnboundOffense::new(
            self.rule_name,
            format!("Strict locals only support keyword arguments. Use `{name}:` instead of the positional argument `{name}`."),
            local.location.required(),
          )),
          "STRICT_LOCALS_SPLAT_ARGUMENT_ERROR" => self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!(
                "Strict locals only support keyword arguments. The splat argument `*{name}` is not supported. Use `**{name}` to accept arbitrary keyword arguments."
              ),
              local.location.required(),
            )
            .not_autofixable(),
          ),
          "STRICT_LOCALS_BLOCK_ARGUMENT_ERROR" => self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              format!("Strict locals only support keyword arguments. The block argument `&{name}` is not supported."),
              local.location.required(),
            )
            .not_autofixable(),
          ),
          _ => {}
        }
      }
    }
  }
}

impl Visitor for StrictLocalsCommentSyntaxVisitor {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    if has_error(&node.errors, "STRICT_LOCALS_DUPLICATE_DECLARATION_ERROR") {
      self.offenses.push(
        UnboundOffense::new(
          self.rule_name,
          "Duplicate strict locals declaration. Rails only uses the first `<%# locals: (...) %>` declaration in a partial.",
          content_match_location(node.content.as_ref(), node.location.required_ref(), LOCALS_PREFIX),
        )
        .not_autofixable(),
      );
    }

    let content = node.content.as_ref().map(|token| token.value.as_str()).unwrap_or("");
    let after_locals = content.trim().get(LOCALS_PREFIX.len()..).unwrap_or("");

    if !after_locals.is_empty() && !after_locals.starts_with(|character: char| character.is_whitespace()) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "Missing space after `locals:`. Rails Strict Locals require a space after the colon: `<%# locals: (...) %>`.",
        content_location(
          node.content.as_ref(),
          node.location.required_ref(),
          content.find(LOCALS_PREFIX).map(|offset| offset + LOCALS_PREFIX.len()).unwrap_or(0),
          1,
        ),
      ));
    }

    if let Some(missing_parenthesis) = error_of_type(&node.errors, "STRICT_LOCALS_MISSING_PARENTHESIS_ERROR") {
      let parameters = after_locals.trim();

      let message = if parameters.is_empty() {
        "Strict locals declarations always need parentheses. Use `<%# locals: () %>` for a partial without locals.".to_string()
      } else {
        format!(
          "Strict locals parameters must be wrapped in parentheses. Use `<%# locals: {} %>`.",
          suggested_parameters(parameters)
        )
      };

      self.offenses.push(UnboundOffense::new(self.rule_name, message, missing_parenthesis.clone()));

      return;
    }

    if self.report_extra_commas(node, content) {
      return;
    }

    if self.report_syntax_errors(node, content) {
      return;
    }

    self.report_argument_errors(node);
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let opening_tag = node.tag_opening.as_ref().map(|token| token.value.as_str()).unwrap_or("");

    let content = match node.content.as_ref() {
      Some(token) if !token.value.is_empty() => token.value.as_str(),
      _ => return,
    };

    if opening_tag != "<%" && opening_tag != "<%-" {
      return;
    }

    if let Some(ruby_comment) = extract_ruby_comment_content(content) {
      if !ruby_comment.is_empty() && looks_like_locals_declaration(ruby_comment) {
        let location = node
          .tag_opening
          .as_ref()
          .map(|token| token.location.clone())
          .unwrap_or_else(|| node.location.clone());

        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!("Use `<%#` instead of `{opening_tag} #` for strict locals comments. Only ERB comment syntax is recognized."),
          location.required(),
        ));
      }
    }
  }

  fn visit_erb_comment_node(&mut self, node: &ERBCommentNode) {
    let content = match node.content.as_ref() {
      Some(token) if !token.value.is_empty() => token.value.as_str(),
      _ => return,
    };

    let comment_content = extract_erb_comment_content(content);

    let remainder = match strip_locals_prefix(comment_content) {
      Some(remainder) => remainder,
      None => return,
    };

    if !has_locals_like_syntax(remainder) {
      return;
    }

    let content_token = node.content.as_ref();

    if detect_singular_local(comment_content) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "Use `locals:` (plural), not `local:`.",
        content_match_location(content_token, node.location.required_ref(), "local:"),
      ));

      return;
    }

    if detect_locals_without_colon(comment_content) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "Use `locals:` with a colon, not `locals()`. Correct format: `<%# locals: (...) %>`.",
        content_match_location(content_token, node.location.required_ref(), "locals"),
      ));

      return;
    }

    if detect_missing_colon_before_parens(comment_content) {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "Use `locals:` with a colon before the parentheses, not `locals (`.",
        content_match_location(content_token, node.location.required_ref(), "locals"),
      ));
    }
  }
}

impl Rule for ERBStrictLocalsCommentSyntaxRule {
  fn name(&self) -> &'static str {
    "erb-strict-locals-comment-syntax"
  }

  fn frameworks(&self) -> Option<&'static [herb_config::Framework]> {
    Some(&[herb_config::Framework::ActionView])
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.8.8")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn has_autofix(&self) -> bool {
    true
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn consumes_parser_errors(&self) -> bool {
    true
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBStrictLocalsCommentSyntaxRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = StrictLocalsCommentSyntaxVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }

  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, _context: &LintContext) -> bool {
    let fix = match fix_for_message(&offense.message) {
      Some(fix) => fix,
      None => return false,
    };

    let contained = matches!(fix, StrictLocalsFix::KeywordArgument(_));
    let mut fixed = false;

    for_each_erb_mut(document, &mut |mut tokens| {
      if fixed {
        return;
      }

      let matches = if contained {
        location_contains(tokens.location, offense)
      } else {
        location_matches(tokens.location, offense)
      };

      if !matches {
        return;
      }

      fixed = apply_fix(&mut tokens, &fix);
    });

    fixed
  }
}
