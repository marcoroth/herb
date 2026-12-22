/// Splits a `role` value into its tokens on ASCII whitespace, keeping their case.
///
/// <https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#space-separated-tokens>
pub fn get_role_tokens(value: &str) -> Vec<&str> {
  value.split(['\t', '\n', '\u{c}', '\r', ' ']).filter(|token| !token.is_empty()).collect()
}

/// Lowercases ASCII letters only, the way browsers match `role` tokens.
///
/// <https://infra.spec.whatwg.org/#ascii-lowercase>
pub fn ascii_lowercase(value: &str) -> String {
  value.to_ascii_lowercase()
}
