mod common;

use herb::errors::AnyError;
use herb::nodes::{AnyNode, HTMLElementNode, Node};
use herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode;
use herb::{lex, parse, parse_with_options, ParseResult, ParserOptions};

const SOURCE: &str = "<div class=\"hello\"><%= greeting %></div>\n";

fn parse_without_locations(source: &str) -> ParseResult {
  let options = ParserOptions {
    track_locations: false,
    ..ParserOptions::default()
  };

  parse_with_options(source, &options).expect("parse")
}

fn first_element(result: &ParseResult) -> &HTMLElementNode {
  match result.value.children.first() {
    Some(AnyNode::HTMLElementNode(element)) => element,
    other => panic!("expected an HTMLElementNode, got {other:?}"),
  }
}

fn open_tag_name(element: &HTMLElementNode) -> &herb::Token {
  match element.open_tag.as_ref() {
    Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag)) => open_tag.tag_name.as_ref().expect("tag name"),
    other => panic!("expected an HTMLOpenTagNode, got {other:?}"),
  }
}

fn collect_errors<'a>(node: &'a dyn Node, found: &mut Vec<&'a AnyError>) {
  found.extend(node.errors());

  for child in node.child_nodes() {
    collect_errors(child, found);
  }
}

fn errors(result: &ParseResult) -> Vec<&AnyError> {
  let mut found = Vec::new();
  collect_errors(&result.value, &mut found);
  found
}

#[test]
fn locations_are_tracked_by_default() {
  let result = parse(SOURCE).expect("parse");
  let element = first_element(&result);
  let tag_name = open_tag_name(element);

  assert!(result.value.location.is_some());
  assert!(element.location.is_some());
  assert!(tag_name.location.is_some());
  assert!(tag_name.range.is_some());
  assert!(result.options.track_locations);
}

#[test]
fn track_locations_false_leaves_node_and_token_locations_none() {
  common::no_color();

  let result = parse_without_locations(SOURCE);
  let element = first_element(&result);
  let tag_name = open_tag_name(element);

  assert_eq!(result.value.location, None);
  assert_eq!(element.location, None);
  assert_eq!(tag_name.location, None);
  assert_eq!(tag_name.range, None);
  assert!(!result.options.track_locations);

  insta::assert_snapshot!(result.inspect());
}

#[test]
fn track_locations_false_keeps_the_tree_shape_intact() {
  let with_locations = parse(SOURCE).expect("parse");
  let without_locations = parse_without_locations(SOURCE);

  let node_types = |result: &ParseResult| result.value.children.iter().map(|child| child.node_type().to_string()).collect::<Vec<_>>();

  assert_eq!(with_locations.value.node_type, without_locations.value.node_type);
  assert_eq!(node_types(&with_locations), node_types(&without_locations));
  assert_eq!(errors(&with_locations).len(), errors(&without_locations).len());
}

#[test]
fn track_locations_does_not_affect_lexing() {
  let result = lex(SOURCE).expect("lex");
  let token = result.tokens().first().expect("token");

  assert!(token.location.is_some());
  assert!(token.range.is_some());
}

#[test]
fn errors_keep_their_locations_when_track_locations_is_false() {
  let with_locations = parse("<div>").expect("parse");
  let without_locations = parse_without_locations("<div>");

  let with_errors = errors(&with_locations);
  let without_errors = errors(&without_locations);

  assert!(!without_errors.is_empty());
  assert_eq!(with_errors[0].location(), without_errors[0].location());
}

#[test]
fn unclosed_tag_errors_keep_their_locations_when_track_locations_is_false() {
  common::no_color();

  let source = "<div><span>hello</div>\n";
  let result = parse_without_locations(source);

  let error = errors(&result)
    .into_iter()
    .find_map(|error| match error {
      AnyError::MissingClosingTagError(error) => Some(error),
      _ => None,
    })
    .expect("a MissingClosingTagError");

  assert!(error.opening_tag.as_ref().expect("opening tag").location.is_some());

  insta::assert_snapshot!(result.inspect());
}

#[test]
fn mismatched_tag_errors_keep_their_locations_when_track_locations_is_false() {
  common::no_color();

  insta::assert_snapshot!(parse_without_locations("<div>hello</span>\n").inspect());
}

#[test]
fn error_locations_are_identical_whether_or_not_track_locations_is_enabled() {
  let source = "<div><span>hello</div>\n";

  let with_locations = parse(source).expect("parse");
  let without_locations = parse_without_locations(source);

  let summarize = |result: &ParseResult| {
    errors(result)
      .into_iter()
      .map(|error| (error.error_type().to_string(), *error.location(), error.message().to_string()))
      .collect::<Vec<_>>()
  };

  assert_eq!(summarize(&with_locations), summarize(&without_locations));
}
