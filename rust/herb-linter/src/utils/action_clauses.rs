/// The action-attribute clause grammar, ported from the client's
/// `grammar/parsing.ts` and `actions/events.ts`.
const MODIFIER_ALIASES: &[&str] = &["meta", "cmd", "ctrl", "alt", "shift"];
const KEY_EVENTS: &[&str] = &["keydown", "keyup", "keypress"];

pub struct Clause {
  /// The event before the arrow, absent when the clause has no arrow.
  pub event: Option<String>,
  pub rest: String,
}

pub fn clauses(value: &str) -> Vec<Clause> {
  split_outside_quotes(value.trim(), ' ')
    .into_iter()
    .filter(|part| !part.is_empty())
    .map(|part| match part.find("->") {
      Some(arrow) => Clause {
        event: Some(part[..arrow].to_string()),
        rest: part[arrow + 2..].to_string(),
      },

      None => Clause { event: None, rest: part },
    })
    .collect()
}

pub fn names(rest: &str) -> Vec<String> {
  let name = rest.trim();

  if name.is_empty() {
    Vec::new()
  } else {
    vec![name.to_string()]
  }
}

pub fn balanced_quotes(source: &str) -> bool {
  let characters: Vec<char> = source.chars().collect();
  let mut quoted = false;

  for (position, character) in characters.iter().enumerate() {
    if *character == '\'' && (position == 0 || characters[position - 1] != '\\') {
      quoted = !quoted;
    }
  }

  !quoted
}

pub fn split_outside_quotes(source: &str, separator: char) -> Vec<String> {
  let characters: Vec<char> = source.chars().collect();
  let mut parts = Vec::new();
  let mut current = String::new();
  let mut quoted = false;

  for (position, character) in characters.iter().enumerate() {
    if *character == '\'' && (position == 0 || characters[position - 1] != '\\') {
      quoted = !quoted;
      current.push(*character);

      continue;
    }

    if *character == separator && !quoted {
      parts.push(current);
      current = String::new();

      continue;
    }

    current.push(*character);
  }

  parts.push(current);

  parts
}

pub fn unquote(raw: &str) -> String {
  if raw.chars().count() >= 2 && raw.starts_with('\'') && raw.ends_with('\'') {
    let inner: String = raw[1..raw.len() - 1].to_string();

    return inner.replace("\\'", "'");
  }

  raw.to_string()
}

fn is_modifier(token: &str) -> bool {
  MODIFIER_ALIASES.contains(&token.to_lowercase().as_str())
}

/// What is wrong with an event spec, or `None` when it is valid.
pub fn event_spec_problem(event: &str) -> Option<String> {
  let (scoped, target) = match event.split_once('@') {
    Some((scoped, target)) => (scoped, Some(target)),
    None => (event, None),
  };

  if let Some(target) = target {
    if target != "window" && target != "document" && target != "outside" {
      return Some(format!(
        "names `@{target}` as its target. Use `@window`, `@document` or `@outside`, or drop the target to listen on the element."
      ));
    }
  }

  let (head, filter) = split_key_filter(scoped);

  let held: Vec<&str> = {
    let parts: Vec<&str> = head.split('+').collect();

    parts[..parts.len().saturating_sub(1)].to_vec()
  };

  if let Some(stray) = held.iter().find(|token| !is_modifier(token)) {
    return Some(format!(
      "prefixes the event with `{stray}+`, which is not a modifier. Use `ctrl`, `alt`, `shift`, `meta` or `cmd`."
    ));
  }

  if filter.iter().any(|token| token.is_empty()) {
    return Some("has an empty key filter. Name the key after the dot, like `keydown.esc`, or drop the dot.".to_string());
  }

  let keys: Vec<&String> = filter.iter().filter(|token| !is_modifier(token)).collect();

  if keys.len() > 1 {
    return Some(format!(
      "filters on {} keys. Name one key per clause, with modifiers joined by `+`, like `keydown.ctrl+k`.",
      keys.len()
    ));
  }

  if keys.first().is_some_and(|key| key.contains('.')) {
    return Some("joins its filter with `.`. Join modifiers and key with `+`, like `keydown.meta+k`.".to_string());
  }

  None
}

fn split_key_filter(scoped: &str) -> (String, Vec<String>) {
  let separator = match scoped.find('.') {
    Some(separator) => separator,
    None => return (scoped.to_string(), Vec::new()),
  };

  let head = &scoped[..separator];

  if !KEY_EVENTS.contains(&head) {
    return (scoped.to_string(), Vec::new());
  }

  (head.to_string(), scoped[separator + 1..].split('+').map(|part| part.to_string()).collect())
}
