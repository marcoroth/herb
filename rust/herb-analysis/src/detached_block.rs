const DETACHED_BLOCK_HELPERS: [&str; 3] = ["content_for", "javascript_tag", "provide"];
const CAPTURE_HELPER: &str = "capture";
const OPERATORS: [char; 6] = ['-', '+', '*', '/', '|', '&'];

/// Whether the contents of a block render somewhere other than where the block
/// is written, such as `content_for` or an assigned `capture`. The markup around
/// the block says nothing about where its contents end up.
pub fn is_detached_block(content: &str, output: bool) -> bool {
  let Some(helper) = helper_called_by(content.trim()) else {
    return false;
  };

  if helper == CAPTURE_HELPER {
    return !output;
  }

  DETACHED_BLOCK_HELPERS.contains(&helper)
}

fn helper_called_by(content: &str) -> Option<&str> {
  let (helper, rest) = leading_identifier(assigned_value(content))?;

  if rest.trim_start().trim_start_matches(OPERATORS).starts_with('=') {
    return None;
  }

  match rest.chars().next() {
    None => Some(helper),
    Some(next) if next.is_whitespace() || next == '(' || next == '{' => Some(helper),
    Some(_) => None,
  }
}

fn assigned_value(content: &str) -> &str {
  let target = content.trim_start_matches('@');

  if content.len() - target.len() > 2 {
    return content;
  }

  let Some((_, rest)) = leading_identifier(target) else {
    return content;
  };

  let rest = rest.trim_start();
  let value = rest.strip_prefix("||=").or_else(|| rest.strip_prefix('='));

  value.map(str::trim_start).unwrap_or(content)
}

fn leading_identifier(content: &str) -> Option<(&str, &str)> {
  if !content.starts_with(|character: char| character.is_ascii_lowercase() || character == '_') {
    return None;
  }

  let end = content
    .find(|character: char| !character.is_ascii_alphanumeric() && character != '_')
    .unwrap_or(content.len());

  Some(content.split_at(end))
}
