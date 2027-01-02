use herb::{parse_with_options, AnyWarning, ParserOptions};

#[test]
fn test_required_closing_tag_is_a_warning_without_strict_mode() {
  let options = ParserOptions {
    strict: false,
    ..Default::default()
  };
  let result = parse_with_options("<dl><dt>Term</dl>", &options).unwrap();

  assert!(result.success());
  assert!(matches!(&result.warnings()[..], [AnyWarning::MissingRequiredClosingTagWarning(warning)] if warning.tag_name == "dt"));
}

#[test]
fn test_required_closing_tag_is_an_error_in_strict_mode() {
  let result = parse_with_options("<dl><dt>Term</dl>", &ParserOptions::default()).unwrap();

  assert!(result.failed());
  assert!(result.warnings().is_empty());
}
