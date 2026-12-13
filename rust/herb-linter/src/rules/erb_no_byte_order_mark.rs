use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, Rule, SourceRule};
use crate::utils::source_slice::position_from_offset;

use herb::Location;

/// U+FEFF, the encoding signature some editors write ahead of the template.
pub const BYTE_ORDER_MARK: &str = "\u{feff}";

define_source_rule!(ERBNoByteOrderMarkRule, "erb-no-byte-order-mark", { cli: Error, editor: Info }, has_autofix: true, autocorrectable: true,
  introduced_in: "0.11.0", default_enabled_in: "0.11.0"
);

impl SourceRule for ERBNoByteOrderMarkRule {
  fn check(&self, source: &str, _context: &LintContext) -> Vec<UnboundOffense> {
    if !source.starts_with(BYTE_ORDER_MARK) {
      return Vec::new();
    }

    let start = position_from_offset(source, 0);
    let end = position_from_offset(source, BYTE_ORDER_MARK.len());

    vec![UnboundOffense::new(
      self.name(),
      "Remove the byte order mark from the start of the file. It is an encoding signature, not template content, so it renders as an invisible character ahead of everything else and can push browsers into quirks mode. Save the file as UTF-8 without a BOM.",
      Location::new(start, end),
    )]
  }

  fn autofix(&self, _offense: &Offense, source: &str, _context: &LintContext) -> Option<String> {
    source.strip_prefix(BYTE_ORDER_MARK).map(String::from)
  }
}
