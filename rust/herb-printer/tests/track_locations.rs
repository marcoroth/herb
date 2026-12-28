use herb::{parse_with_options, AnyNode, ParserOptions};
use herb_printer::{IdentityPrinter, PrintInput, PrintOptions, Printer};

const SOURCE: &str = r#"<div class="card">Hello</div>"#;
const MESSAGE: &str = "Cannot print the node (AST_DOCUMENT_NODE) since it was parsed with `track_locations: false`. The printer needs source locations, so re-parse the source with `track_locations: true`.";

fn parse(track_locations: bool) -> herb::ParseResult {
  let options = ParserOptions {
    track_whitespace: true,
    track_locations,
    ..ParserOptions::default()
  };

  parse_with_options(SOURCE, &options).expect("parse")
}

#[test]
fn errors_when_printing_a_document_parsed_without_locations() {
  let result = parse(false);
  let error = IdentityPrinter::new()
    .print(PrintInput::Document(&result.value), &PrintOptions::default())
    .unwrap_err();

  assert_eq!(error.message, MESSAGE);
}

#[test]
fn errors_when_printing_a_parse_result_produced_without_locations() {
  let result = parse(false);
  let error = IdentityPrinter::new()
    .print(PrintInput::ParseResult(&result), &PrintOptions::default())
    .unwrap_err();

  assert_eq!(error.message, MESSAGE);
}

#[test]
fn errors_when_printing_a_node_parsed_without_locations() {
  let result = parse(false);
  let node: &AnyNode = result.value.children.first().expect("child");
  let error = IdentityPrinter::new().print(PrintInput::Node(node), &PrintOptions::default()).unwrap_err();

  assert_eq!(
    error.message,
    "Cannot print the node (AST_HTML_ELEMENT_NODE) since it was parsed with `track_locations: false`. The printer needs source locations, so re-parse the source with `track_locations: true`."
  );
}

#[test]
fn prints_normally_when_locations_are_tracked() {
  let result = parse(true);

  assert_eq!(
    IdentityPrinter::new()
      .print(PrintInput::Document(&result.value), &PrintOptions::default())
      .unwrap(),
    SOURCE
  );
  assert_eq!(
    IdentityPrinter::new()
      .print(PrintInput::ParseResult(&result), &PrintOptions::default())
      .unwrap(),
    SOURCE
  );
}
