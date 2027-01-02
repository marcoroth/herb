use unicode_width::UnicodeWidthStr;

/// The number of terminal cells `text` takes up. An emoji made of several characters counts as one,
/// and a tab counts as one cell. The text must not contain ANSI codes.
pub fn display_width(text: &str) -> usize {
  text.width()
}

/// The terminal cell where the character at `index` of `text` starts. Every index past the end of
/// the text counts as one more cell.
pub fn display_column(text: &str, index: usize) -> usize {
  let end = text.char_indices().nth(index).map_or(text.len(), |(offset, _)| offset);

  display_width(&text[..end]) + index.saturating_sub(text.chars().count())
}
