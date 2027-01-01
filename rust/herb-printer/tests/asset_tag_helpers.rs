use herb::ParseResult;
use herb_printer::{ERBToRubyStringPrinter, IdentityPrinter, IndentPrinter};

fn parse(source: &str) -> ParseResult {
  let options = herb::ParserOptions {
    track_whitespace: true,
    action_view_helpers: true,
    ..Default::default()
  };

  herb::parse_with_options(source, &options).unwrap()
}

fn assert_unchanged(source: &str) {
  let result = parse(source);

  assert_eq!(result.recursive_errors().len(), 0, "{source}");
  assert_eq!(IdentityPrinter::print_document(&result.value), source);
}

fn assert_indented(source: &str, expected: &str) {
  assert_eq!(IndentPrinter::print_document(&parse(source).value), expected);
}

#[test]
fn javascript_include_tag_with_one_source() {
  assert_unchanged(r#"<%= javascript_include_tag "a" %>"#);
}

#[test]
fn javascript_include_tag_with_two_sources() {
  assert_eq!(parse(r#"<%= javascript_include_tag "a","b" %>"#).value.children.len(), 3);

  assert_unchanged(r#"<%= javascript_include_tag "a","b" %>"#);
  assert_unchanged(r#"<%= javascript_include_tag "a", "b", defer: true %>"#);
}

#[test]
fn javascript_include_tag_with_three_sources() {
  assert_eq!(parse(r#"<%= javascript_include_tag "a", "b", "c" %>"#).value.children.len(), 5);

  assert_unchanged(r#"<%= javascript_include_tag "a", "b", "c" %>"#);
}

#[test]
fn stylesheet_link_tag_with_one_source() {
  assert_unchanged(r#"<%= stylesheet_link_tag "a" %>"#);
}

#[test]
fn stylesheet_link_tag_with_two_sources() {
  assert_eq!(parse(r#"<%= stylesheet_link_tag "a","b" %>"#).value.children.len(), 3);

  assert_unchanged(r#"<%= stylesheet_link_tag "a","b" %>"#);
  assert_unchanged(r#"<%= stylesheet_link_tag "a", "b", media: "print" %>"#);
}

#[test]
fn stylesheet_link_tag_with_three_sources() {
  assert_eq!(parse(r#"<%= stylesheet_link_tag "a", "b", "c" %>"#).value.children.len(), 5);

  assert_unchanged(r#"<%= stylesheet_link_tag "a", "b", "c" %>"#);
}

#[test]
fn surrounding_content() {
  assert_unchanged("a\n<%= javascript_include_tag \"a\", \"b\" %>\nb");
  assert_unchanged("<head>\n  <%= javascript_include_tag \"a\", \"b\" %>\n  <%= stylesheet_link_tag \"c\", \"d\" %>\n</head>\n");
  assert_unchanged(r#"<% if x %><%= javascript_include_tag "a", "b" %><% else %><%= stylesheet_link_tag "c", "d" %><% end %>"#);
  assert_unchanged(r#"<div data-x="<%= javascript_include_tag "a", "b" %>"></div>"#);
}

#[test]
fn repeated_calls() {
  assert_unchanged(r#"<%= stylesheet_link_tag "a", "b" %><%= stylesheet_link_tag "a", "b" %>"#);
  assert_unchanged("<%= stylesheet_link_tag \"a\", \"b\" %>\n<%= stylesheet_link_tag \"a\", \"b\" %>\n");
}

#[test]
fn indent_printer() {
  assert_indented(r#"<%= javascript_include_tag "a", "b" %>"#, r#"<%= javascript_include_tag "a", "b" %>"#);
  assert_indented(
    "<head>\n<%= stylesheet_link_tag \"a\", \"b\", \"c\" %>\n</head>",
    "<head>\n  <%= stylesheet_link_tag \"a\", \"b\", \"c\" %>\n</head>",
  );
}

#[test]
fn erb_to_ruby_string_printer() {
  let result = parse(r#"a <%= javascript_include_tag "a", "b" %>"#);

  assert_eq!(
    ERBToRubyStringPrinter::print_document(&result.value),
    r#""a <%= javascript_include_tag "a", "b" %>""#
  );
}
