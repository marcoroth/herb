use herb_highlighter::{display_column, display_width};

#[test]
fn measures_terminal_cells() {
  let cases = [
    ("empty text", "", 0),
    ("ASCII", "<div>", 5),
    ("a tab", "\t<div>", 6),
    ("an accented letter", "\u{00e9}", 1),
    ("a letter with a combining accent", "e\u{0301}", 1),
    ("Chinese", "\u{4e2d}\u{6587}", 4),
    ("Japanese", "\u{3072}\u{30ab}", 4),
    ("Korean", "\u{d55c}\u{ae00}", 4),
    ("a Korean syllable made of several characters", "\u{1112}\u{1161}\u{11ab}", 2),
    ("a Korean vowel after a filler", "\u{115f}\u{1161}", 2),
    ("a Kannada letter with a vowel sign that takes no cell", "\u{c95}\u{cc0}", 1),
    ("a Hindi letter with a vowel sign", "\u{0915}\u{093e}", 2),
    ("a Tamil letter with a vowel sign", "\u{0b9a}\u{0bbf}", 2),
    ("a fullwidth letter", "\u{ff21}", 2),
    ("a halfwidth katakana letter", "\u{ff76}", 1),
    ("a halfwidth katakana letter with a voiced mark", "\u{ff76}\u{ff9e}", 2),
    ("a halfwidth katakana letter with a semi-voiced mark", "\u{ff8a}\u{ff9f}", 2),
    ("a halfwidth voiced mark", "\u{ff9e}", 1),
    ("a Thai word with the vowel am", "\u{0e19}\u{0e49}\u{0e33}", 2),
    ("a Lao word with the vowel am", "\u{0e99}\u{0ecd}\u{0eb3}", 2),
    ("a Deseret letter", "\u{10400}", 1),
    ("a mathematical letter", "\u{1d400}", 1),
    ("an emoji", "\u{1f600}", 2),
    ("an emoji with a skin tone", "\u{1f44b}\u{1f3fd}", 2),
    ("an emoji made of several emoji", "\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}", 2),
    ("a text symbol with a skin tone", "\u{261d}\u{1f3fd}", 2),
    ("a keycap emoji", "1\u{fe0f}\u{20e3}", 2),
    ("a flag", "\u{1f1e8}\u{1f1ed}", 2),
    ("a heart as text", "\u{2764}", 1),
    ("a heart as an emoji", "\u{2764}\u{fe0f}", 2),
    ("a zero width space", "\u{200b}", 0),
  ];

  for (name, text, width) in cases {
    assert_eq!(display_width(text), width, "{name}");
  }
}

#[test]
fn counts_the_cells_before_an_index() {
  assert_eq!(display_column("\u{4e2d}\u{6587}<div>", 2), 4);
}

#[test]
fn adds_one_cell_for_every_index_past_the_end_of_the_text() {
  assert_eq!(display_column("\u{4e2d}", 3), 4);
}
