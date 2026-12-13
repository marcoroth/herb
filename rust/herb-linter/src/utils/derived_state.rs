use std::collections::HashMap;

use crate::utils::state_kinds::classify_default;
use crate::utils::state_tables::{COMPARISON_OPERATORS, MIRRORED_COMPARISONS, STATE_PREDICATES, STATE_TRANSFORMS};

const LITERAL_STATE_KINDS: &[&str] = &["boolean", "integer", "string", "symbol", "nil"];
const UNKNOWN_STATE_KINDS: &[&str] = &["bare", "seeded"];

/// What a `herb:state` default turns out to be once read against the states
/// declared before it.
#[derive(Debug, PartialEq)]
pub enum DerivedDefault {
  /// Not a state-derived expression at all, so the default is a plain seed.
  Seed,
  /// Reads states but also other Ruby, which the engine cannot derive.
  Mixed,
  /// Derives from states only, resolving to this kind.
  Derived { kind: String },
}

fn is_identifier_char(character: char) -> bool {
  character.is_ascii_alphanumeric() || character == '_'
}

/// The bare state name an expression reads, with or without a `?` spelling.
pub fn bare_read_name(expression: &str) -> Option<String> {
  let source = expression.trim();
  let name = source.strip_suffix('?').unwrap_or(source);

  let mut characters = name.chars();

  let first = characters.next()?;

  if !(first.is_ascii_lowercase() || first == '_') {
    return None;
  }

  if !characters.all(is_identifier_char) {
    return None;
  }

  Some(name.to_string())
}

/// Splits `name.spelling` where the spelling ends in `?`, as a predicate read.
pub fn predicate_read_name(expression: &str) -> Option<(String, String)> {
  let (name, spelling) = split_receiver_and_message(expression)?;

  if !spelling.ends_with('?') || !STATE_PREDICATES.contains_key(spelling.as_str()) {
    return None;
  }

  Some((name, spelling))
}

/// Splits `name.spelling` where the spelling is a transform.
pub fn transform_read_name(expression: &str) -> Option<(String, String)> {
  let (name, spelling) = split_receiver_and_message(expression)?;

  if spelling.ends_with('?') || !STATE_TRANSFORMS.contains_key(spelling.as_str()) {
    return None;
  }

  Some((name, spelling))
}

fn split_receiver_and_message(expression: &str) -> Option<(String, String)> {
  let source = expression.trim();
  let dot = source.find('.')?;

  let receiver = &source[..dot];
  let message = &source[dot + 1..];

  let mut receiver_characters = receiver.chars();
  let first = receiver_characters.next()?;

  if !(first.is_ascii_lowercase() || first == '_') || !receiver_characters.all(is_identifier_char) {
    return None;
  }

  let body = message.strip_suffix('?').unwrap_or(message);

  if body.is_empty() || !body.chars().all(|character| character.is_ascii_lowercase() || character == '_') {
    return None;
  }

  Some((receiver.to_string(), message.to_string()))
}

/// Whether the predicate answers for the kind. An unknown kind answers for
/// everything, as the engine cannot rule it out.
pub fn predicate_answers(predicate: &str, kind: &str) -> bool {
  match STATE_PREDICATES.get(predicate) {
    Some(spec) => match spec.kinds {
      None => true,
      Some(_) if UNKNOWN_STATE_KINDS.contains(&kind) => true,
      Some(kinds) => kinds.contains(&kind),
    },

    None => false,
  }
}

pub fn transform_applies(transform: &str, kind: &str) -> bool {
  match STATE_TRANSFORMS.get(transform) {
    Some(spec) => match spec.kinds {
      None => true,
      Some(_) if UNKNOWN_STATE_KINDS.contains(&kind) => true,
      Some(kinds) => kinds.contains(&kind),
    },

    None => false,
  }
}

/// Whether the source reads any of the named states, matching
/// `/(?<![\w?])name\??(?![\w?!])/`.
pub fn mentions_any_state(source: &str, state_names: &[String]) -> bool {
  state_names.iter().any(|name| mentions_state(source, name))
}

fn mentions_state(source: &str, name: &str) -> bool {
  let bytes: Vec<char> = source.chars().collect();
  let needle: Vec<char> = name.chars().collect();

  if needle.is_empty() {
    return false;
  }

  for start in 0..bytes.len() {
    if start + needle.len() > bytes.len() || bytes[start..start + needle.len()] != needle[..] {
      continue;
    }

    let before_ok = start == 0 || !(is_identifier_char(bytes[start - 1]) || bytes[start - 1] == '?');

    let mut end = start + needle.len();

    if bytes.get(end) == Some(&'?') {
      end += 1;
    }

    let after_ok = match bytes.get(end) {
      Some(character) => !(is_identifier_char(*character) || *character == '?' || *character == '!'),
      None => true,
    };

    if before_ok && after_ok {
      return true;
    }
  }

  false
}

fn skip_string(characters: &[char], index: usize) -> usize {
  let quote = characters[index];
  let mut cursor = index + 1;

  while cursor < characters.len() {
    if characters[cursor] == '\\' {
      cursor += 2;

      continue;
    }

    if characters[cursor] == quote {
      return cursor + 1;
    }

    cursor += 1;
  }

  cursor
}

fn balanced(inner: &str) -> bool {
  let mut depth: i32 = 0;

  for character in inner.chars() {
    match character {
      '(' => depth += 1,
      ')' => {
        depth -= 1;

        if depth < 0 {
          return false;
        }
      }
      _ => {}
    }
  }

  depth == 0
}

fn unwrap_parentheses(source: &str) -> String {
  let mut current = source.to_string();

  while current.starts_with('(') && current.ends_with(')') && balanced(&current[1..current.len() - 1]) {
    current = current[1..current.len() - 1].trim().to_string();
  }

  current
}

fn split_top_level_operator(source: &str, operator: &str) -> Vec<String> {
  let characters: Vec<char> = source.chars().collect();
  let operator_characters: Vec<char> = operator.chars().collect();

  let mut parts: Vec<String> = Vec::new();
  let mut depth: i32 = 0;
  let mut start = 0;
  let mut index = 0;

  while index < characters.len() {
    let character = characters[index];

    if character == '"' || character == '\'' {
      index = skip_string(&characters, index);

      continue;
    }

    match character {
      '(' | '[' | '{' => depth += 1,
      ')' | ']' | '}' => depth -= 1,

      _ if depth == 0 && character == operator_characters[0] && characters.get(index + 1) == Some(&operator_characters[1]) => {
        parts.push(characters[start..index].iter().collect::<String>().trim().to_string());
        index += 1;
        start = index + 1;
      }

      _ => {}
    }

    index += 1;
  }

  parts.push(characters[start..].iter().collect::<String>().trim().to_string());

  parts
}

fn split_top_level_comparison(source: &str) -> Option<(String, String, String)> {
  let characters: Vec<char> = source.chars().collect();
  let mut depth: i32 = 0;
  let mut index = 0;

  while index < characters.len() {
    let character = characters[index];

    if character == '"' || character == '\'' {
      index = skip_string(&characters, index);

      continue;
    }

    match character {
      '(' | '[' | '{' => depth += 1,
      ')' | ']' | '}' => depth -= 1,

      _ if depth == 0 => {
        let rest: String = characters[index..].iter().collect();

        for operator in COMPARISON_OPERATORS {
          if !rest.starts_with(operator) {
            continue;
          }

          // `<<` and `>>` are shifts and heredocs, not comparisons
          if (*operator == "<" && characters.get(index + 1) == Some(&'<')) || (*operator == ">" && characters.get(index + 1) == Some(&'>')) {
            break;
          }

          return Some((
            characters[..index].iter().collect(),
            operator.to_string(),
            characters[index + operator.chars().count()..].iter().collect(),
          ));
        }
      }

      _ => {}
    }

    index += 1;
  }

  None
}

/// The state (and transform) one side of a comparison reads, if it reads one.
fn derived_state_side(side: &str, declared: &HashMap<String, String>) -> Option<(String, bool)> {
  let source = side.trim();

  if let Some(bare) = bare_read_name(source) {
    if declared.contains_key(&bare) {
      return Some((bare, false));
    }
  }

  let (name, transform) = transform_read_name(source)?;
  let kind = declared.get(&name)?;

  if !transform_applies(&transform, kind) {
    return None;
  }

  Some((name, true))
}

/// Classifies a `herb:state` default against the states declared before it,
/// mirroring `classifyDerivedDefault`.
pub fn classify_derived_default(source: &str, declared: &HashMap<String, String>) -> DerivedDefault {
  match parse_derived_condition(source.trim(), declared) {
    Some(derived) => derived,

    None => {
      let names: Vec<String> = declared.keys().cloned().collect();

      if mentions_any_state(source, &names) {
        DerivedDefault::Mixed
      } else {
        DerivedDefault::Seed
      }
    }
  }
}

fn parse_derived_condition(source: &str, declared: &HashMap<String, String>) -> Option<DerivedDefault> {
  let trimmed = unwrap_parentheses(source.trim());

  for operator in ["||", "&&"] {
    let parts = split_top_level_operator(&trimmed, operator);

    if parts.len() > 1 {
      for part in &parts {
        match parse_derived_condition(part, declared)? {
          DerivedDefault::Mixed => return Some(DerivedDefault::Mixed),
          _ => continue,
        }
      }

      return Some(DerivedDefault::Derived { kind: "boolean".to_string() });
    }
  }

  if let Some(rest) = trimmed.strip_prefix('!') {
    return parse_derived_condition(&unwrap_parentheses(rest.trim()), declared);
  }

  if let Some((left, operator, right)) = split_top_level_comparison(&trimmed) {
    let left_state = derived_state_side(&left, declared);
    let right_state = derived_state_side(&right, declared);

    if left_state.is_some() && right_state.is_some() {
      return Some(DerivedDefault::Derived { kind: "boolean".to_string() });
    }

    let side = left_state.as_ref().or(right_state.as_ref())?;
    let literal = if left_state.is_some() { right.trim() } else { left.trim() };

    if !LITERAL_STATE_KINDS.contains(&classify_default(literal)) {
      return None;
    }

    let _ = (side, MIRRORED_COMPARISONS.get(operator.as_str()));

    return Some(DerivedDefault::Derived { kind: "boolean".to_string() });
  }

  if let Some((name, transform)) = transform_read_name(&trimmed) {
    let kind = declared.get(&name)?;

    if !transform_applies(&transform, kind) {
      return Some(DerivedDefault::Mixed);
    }

    let returns = STATE_TRANSFORMS.get(transform.as_str())?.returns;

    return Some(DerivedDefault::Derived { kind: returns.to_string() });
  }

  if let Some((name, predicate)) = predicate_read_name(&trimmed) {
    let kind = declared.get(&name)?;

    return Some(if predicate_answers(&predicate, kind) {
      DerivedDefault::Derived { kind: "boolean".to_string() }
    } else {
      DerivedDefault::Mixed
    });
  }

  let bare = bare_read_name(&trimmed)?;
  let kind = declared.get(&bare)?;

  if trimmed.ends_with('?') {
    return Some(DerivedDefault::Derived { kind: "boolean".to_string() });
  }

  let resolved = if LITERAL_STATE_KINDS.contains(&kind.as_str()) {
    kind.clone()
  } else {
    "seeded".to_string()
  };

  Some(DerivedDefault::Derived { kind: resolved })
}

/// How a `herb:state` signature failed to parse, matching the `malformed`
/// values the client's signature parser reports.
#[derive(Debug, PartialEq)]
pub enum SignatureProblem {
  Unparseable,
  NotKeywords,
}

/// One declaration read straight out of the signature text, so the reading
/// matches the client's parser rather than what Ruby accepts.
pub struct SignatureDeclaration {
  pub name: String,
  pub default_source: String,
  /// Character offset of the name inside the signature text.
  pub name_offset: usize,
  /// Character offset of the default source inside the signature text.
  pub default_offset: usize,
  /// The kind the default literal classifies as, before derivation.
  pub kind: String,
  pub derived: DerivedState,
}

impl SignatureDeclaration {
  /// Whether the default derives from other states, matching the client's
  /// `isDerived`.
  pub fn is_derived(&self) -> bool {
    matches!(self.derived, DerivedState::Derived { .. })
  }

  /// The kind the state resolves to, which is the derived kind when the
  /// default derives from other states.
  pub fn resolved_kind(&self) -> String {
    match &self.derived {
      DerivedState::Derived { kind } => kind.clone(),
      _ => self.kind.clone(),
    }
  }
}

/// How a declaration's default relates to other states, mirroring the four
/// values the client stores on `derived`.
#[derive(Debug, Clone, PartialEq)]
pub enum DerivedState {
  NotDerived,
  /// Reads a state declared later in the same signature.
  Forward,
  /// Reads states but also other Ruby.
  Mixed,
  Derived {
    kind: String,
  },
}

/// Parses the `(...)` of a `herb:state` directive the way the client does.
pub fn parse_state_signature(signature: &str) -> Result<Vec<SignatureDeclaration>, SignatureProblem> {
  let characters: Vec<char> = signature.chars().collect();

  if characters.len() < 2 || characters[0] != '(' {
    return Err(SignatureProblem::Unparseable);
  }

  let inner: String = characters[1..characters.len() - 1].iter().collect();

  if !signature.ends_with(')') || !fully_balanced(&inner) {
    return Err(SignatureProblem::Unparseable);
  }

  if inner.trim().is_empty() {
    return Err(SignatureProblem::NotKeywords);
  }

  let mut declarations = Vec::new();

  for (segment, segment_start) in top_level_segments(&inner) {
    match keyword_segment(&segment) {
      Some((name, default_source, leading, raw_default)) => {
        let default_offset = if raw_default.is_empty() {
          segment.chars().count()
        } else {
          segment.chars().count() - raw_default.chars().count() + raw_default.find(default_source.as_str()).unwrap_or(0)
        };

        let kind = crate::utils::state_kinds::classify_default(&default_source).to_string();

        declarations.push(SignatureDeclaration {
          name,
          default_source,
          name_offset: 1 + segment_start + leading,
          default_offset: 1 + segment_start + default_offset,
          kind,
          derived: DerivedState::NotDerived,
        });
      }

      None => return Err(SignatureProblem::NotKeywords),
    }
  }

  resolve_derived(&mut declarations);

  Ok(declarations)
}

fn resolve_derived(declarations: &mut [SignatureDeclaration]) {
  let entries: Vec<(String, String, String)> = declarations
    .iter()
    .map(|declaration| (declaration.name.clone(), declaration.default_source.clone(), declaration.kind.clone()))
    .collect();

  for (declaration, derived) in declarations.iter_mut().zip(resolve_derived_states(&entries)) {
    declaration.derived = derived;
  }
}

/// Walks declarations in order, classifying each default against the kinds
/// resolved so far, the way the client's parser does. Entries are
/// `(name, default_source, kind)`.
pub fn resolve_derived_states(entries: &[(String, String, String)]) -> Vec<DerivedState> {
  let names: Vec<String> = entries.iter().map(|(name, _, _)| name.clone()).collect();
  let mut resolved: HashMap<String, String> = HashMap::new();
  let mut states = Vec::with_capacity(entries.len());

  for (index, (name, default_source, kind)) in entries.iter().enumerate() {
    let derived = if kind == "bare" || kind == "seeded" {
      match classify_derived_default(default_source, &resolved) {
        DerivedDefault::Derived { kind } => DerivedState::Derived { kind },
        DerivedDefault::Mixed => DerivedState::Mixed,

        DerivedDefault::Seed => {
          if mentions_any_state(default_source, &names[index + 1..]) {
            DerivedState::Forward
          } else {
            DerivedState::NotDerived
          }
        }
      }
    } else {
      DerivedState::NotDerived
    };

    let effective = match &derived {
      DerivedState::Derived { kind } => kind.clone(),
      _ => kind.clone(),
    };

    resolved.insert(name.clone(), effective);
    states.push(derived);
  }

  states
}

/// Whether every bracket pair in the text closes, ignoring string literals.
fn fully_balanced(inner: &str) -> bool {
  let characters: Vec<char> = inner.chars().collect();
  let mut depth: i32 = 0;
  let mut index = 0;

  while index < characters.len() {
    let character = characters[index];

    if character == '"' || character == '\'' {
      index = skip_string(&characters, index);

      continue;
    }

    match character {
      '(' | '[' | '{' => depth += 1,
      ')' | ']' | '}' => {
        depth -= 1;

        if depth < 0 {
          return false;
        }
      }
      _ => {}
    }

    index += 1;
  }

  depth == 0
}

/// Each top-level comma-separated segment with its character offset inside the
/// inner text.
fn top_level_segments(inner: &str) -> Vec<(String, usize)> {
  let characters: Vec<char> = inner.chars().collect();
  let mut segments = Vec::new();
  let mut depth: i32 = 0;
  let mut start = 0;
  let mut index = 0;

  while index < characters.len() {
    let character = characters[index];

    if character == '"' || character == '\'' {
      index = skip_string(&characters, index);

      continue;
    }

    match character {
      '(' | '[' | '{' => depth += 1,
      ')' | ']' | '}' => depth -= 1,

      ',' if depth == 0 => {
        segments.push((characters[start..index].iter().collect(), start));
        start = index + 1;
      }

      _ => {}
    }

    index += 1;
  }

  segments.push((characters[start..].iter().collect(), start));

  segments
}

/// Matches `/^(\s*)([a-z_][a-zA-Z0-9_]*):(.*)$/s`, returning the name, the
/// default source and the leading whitespace width.
fn keyword_segment(segment: &str) -> Option<(String, String, usize, String)> {
  let trimmed = segment.trim_start();
  let leading = segment.chars().count() - trimmed.chars().count();
  let colon = trimmed.find(':')?;

  let name = &trimmed[..colon];
  let mut characters = name.chars();

  let first = characters.next()?;

  if !(first.is_ascii_lowercase() || first == '_') || !characters.all(is_identifier_char) {
    return None;
  }

  let raw_default = trimmed[colon + 1..].to_string();

  Some((name.to_string(), raw_default.trim().to_string(), leading, raw_default))
}

/// Whether an ERB comment's content opens a `herb:state` directive, matching
/// `/^\s*herb:state\b/`.
pub fn is_state_directive_content(content: &str) -> bool {
  let trimmed = content.trim_start();

  match trimmed.strip_prefix("herb:state") {
    Some(rest) => !rest.chars().next().is_some_and(is_identifier_char),
    None => false,
  }
}

/// The mode a `herb:slots` directive opts into, matching
/// `/^\s*herb:slots\b(.*)$/s` and then `/\b(server|client)\b/`.
pub fn slots_directive_mode_of(content: &str) -> Option<&'static str> {
  let trimmed = content.trim_start();
  let rest = trimmed.strip_prefix("herb:slots")?;

  if rest.chars().next().is_some_and(is_identifier_char) {
    return None;
  }

  Some(if mentions_word(rest, "client") { "client" } else { "server" })
}

fn mentions_word(source: &str, word: &str) -> bool {
  let characters: Vec<char> = source.chars().collect();
  let needle: Vec<char> = word.chars().collect();

  for start in 0..characters.len() {
    if start + needle.len() > characters.len() || characters[start..start + needle.len()] != needle[..] {
      continue;
    }

    let before_ok = start == 0 || !is_identifier_char(characters[start - 1]);
    let after_ok = characters.get(start + needle.len()).is_none_or(|character| !is_identifier_char(*character));

    if before_ok && after_ok {
      return true;
    }
  }

  false
}

/// The `(...)` of a `herb:state` directive and its byte offset in the comment
/// content, matching `/^\s*herb:state\s*(\(.*\))\s*$/s`.
pub fn state_signature_of_content(content: &str) -> Option<(String, usize)> {
  let after_keyword = {
    let leading = content.len() - content.trim_start().len();
    let rest = content.trim_start().strip_prefix("herb:state")?;

    if rest.chars().next().is_some_and(is_identifier_char) {
      return None;
    }

    leading + "herb:state".len()
  };

  let rest = &content[after_keyword..];
  let open = after_keyword + (rest.len() - rest.trim_start().len());

  if !content[open..].starts_with('(') {
    return None;
  }

  let close = content.rfind(')')?;

  if close < open || !content[close + 1..].trim().is_empty() {
    return None;
  }

  Some((content[open..=close].to_string(), open))
}
