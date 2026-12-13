fn strip_sign(source: &str) -> &str {
  source.strip_prefix('-').unwrap_or(source)
}

fn consume_run(source: &str, first: impl Fn(char) -> bool, rest: impl Fn(char) -> bool) -> Option<&str> {
  let mut chars = source.char_indices();
  let (_, head) = chars.next()?;

  if !first(head) {
    return None;
  }

  let mut end = head.len_utf8();

  for (index, character) in chars {
    if rest(character) {
      end = index + character.len_utf8();
    } else {
      break;
    }
  }

  Some(&source[end..])
}

fn is_decimal_run(source: &str) -> Option<&str> {
  consume_run(source, |c| c.is_ascii_digit(), |c| c.is_ascii_digit() || c == '_')
}

fn is_exponent(source: &str) -> bool {
  let mut rest = match source.strip_prefix('e').or_else(|| source.strip_prefix('E')) {
    Some(rest) => rest,
    None => return false,
  };

  if let Some(stripped) = rest.strip_prefix('-').or_else(|| rest.strip_prefix('+')) {
    rest = stripped;
  }

  is_decimal_run(rest).is_some_and(str::is_empty)
}

fn is_float_literal(source: &str) -> bool {
  let body = strip_sign(source);

  let rest = match is_decimal_run(body) {
    Some(rest) => rest,
    None => return false,
  };

  if let Some(fraction) = rest.strip_prefix('.') {
    return match is_decimal_run(fraction) {
      Some(tail) => tail.is_empty() || is_exponent(tail),
      None => false,
    };
  }

  is_exponent(rest)
}

fn is_integer_literal(source: &str) -> bool {
  let body = strip_sign(source);
  let mut chars = body.chars();

  let first = match chars.next() {
    Some(first) => first,
    None => return false,
  };

  if first == '0' {
    if let Some(marker) = chars.next() {
      let tail: String = chars.collect();

      let matchers: Option<(fn(char) -> bool, fn(char) -> bool)> = match marker {
        'x' | 'X' => Some((|c: char| c.is_ascii_hexdigit(), |c: char| c.is_ascii_hexdigit() || c == '_')),
        'o' | 'O' => Some((|c: char| c.is_digit(8), |c: char| c.is_digit(8) || c == '_')),
        'b' | 'B' => Some((|c: char| c == '0' || c == '1', |c: char| c == '0' || c == '1' || c == '_')),
        'd' | 'D' => Some((|c: char| c.is_ascii_digit(), |c: char| c.is_ascii_digit() || c == '_')),
        _ => None,
      };

      if let Some((first_matcher, rest_matcher)) = matchers {
        return consume_run(&tail, first_matcher, rest_matcher).is_some_and(str::is_empty);
      }
    }
  }

  is_decimal_run(body).is_some_and(str::is_empty)
}

fn is_quoted_string(source: &str, quote: char, interpolates: bool) -> bool {
  let body = match source.strip_prefix(quote).and_then(|rest| rest.strip_suffix(quote)) {
    Some(body) if source.chars().count() >= 2 => body,
    _ => return false,
  };

  let mut chars = body.chars().peekable();

  while let Some(character) = chars.next() {
    match character {
      '\\' => {
        if chars.next().is_none() {
          return false;
        }
      }

      '#' if interpolates => {
        if chars.peek() == Some(&'{') {
          return false;
        }
      }

      _ if character == quote => return false,

      _ => {}
    }
  }

  true
}

fn is_character_literal(source: &str) -> bool {
  let body = match source.strip_prefix('?') {
    Some(body) => body,
    None => return false,
  };

  let characters: Vec<char> = body.chars().collect();

  match characters.as_slice() {
    ['\\', character] => character.is_ascii_alphanumeric() || *character == '\\',
    [character] => !character.is_whitespace() && *character != '\\',
    _ => false,
  }
}

fn is_symbol_literal(source: &str) -> bool {
  let body = match source.strip_prefix(':') {
    Some(body) => body,
    None => return false,
  };

  for quote in ['"', '\''] {
    if let Some(inner) = body.strip_prefix(quote).and_then(|rest| rest.strip_suffix(quote)) {
      if body.chars().count() >= 2 {
        return !inner.contains(quote);
      }
    }
  }

  let mut chars = body.chars();

  let first = match chars.next() {
    Some(first) => first,
    None => return false,
  };

  if !(first.is_ascii_alphabetic() || first == '_') {
    return false;
  }

  let rest: Vec<char> = chars.collect();

  let core = match rest.split_last() {
    Some((last, head)) if matches!(last, '?' | '!' | '=') => head,
    _ => rest.as_slice(),
  };

  core.iter().all(|character| character.is_ascii_alphanumeric() || *character == '_')
}

fn is_bare_identifier(source: &str) -> bool {
  let mut chars = source.chars();

  let first = match chars.next() {
    Some(first) => first,
    None => return false,
  };

  if !(first.is_ascii_lowercase() || first == '_') {
    return false;
  }

  chars.all(|character| character.is_ascii_alphanumeric() || character == '_')
}

pub fn classify_default(source: &str) -> &'static str {
  if source.is_empty() {
    return "missing";
  }

  if source == "true" || source == "false" {
    return "boolean";
  }

  if source == "nil" {
    return "nil";
  }

  if is_float_literal(source) {
    return "float";
  }

  if is_integer_literal(source) {
    return "integer";
  }

  if is_quoted_string(source, '"', true) || is_quoted_string(source, '\'', false) || is_character_literal(source) {
    return "string";
  }

  if is_symbol_literal(source) {
    return "symbol";
  }

  if source.starts_with('[') {
    return "array";
  }

  if source.starts_with('{') {
    return "hash";
  }

  if is_bare_identifier(source) {
    return "bare";
  }

  "seeded"
}

pub fn state_kind_article(kind: &str) -> String {
  let known = match kind {
    "boolean" => Some("a Boolean"),
    "integer" => Some("an Integer"),
    "float" => Some("a Float"),
    "string" => Some("a String"),
    "symbol" => Some("a Symbol"),
    "nil" => Some("a Nil"),
    "array" => Some("an Array"),
    "hash" => Some("a Hash"),
    "bare" | "seeded" | "missing" => Some("a value"),
    _ => None,
  };

  if let Some(known) = known {
    return known.to_string();
  }

  let mut characters = kind.chars();

  let spelled = match characters.next() {
    Some(first) => first.to_uppercase().collect::<String>() + characters.as_str(),
    None => return "a value".to_string(),
  };

  if spelled.starts_with(['A', 'E', 'I', 'O', 'U']) {
    format!("an {spelled}")
  } else {
    format!("a {spelled}")
  }
}
