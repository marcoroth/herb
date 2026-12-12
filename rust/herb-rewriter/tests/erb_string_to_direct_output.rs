use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_printer::{IdentityPrinter, PrintInput, PrintOptions, Printer};
use herb_rewriter::{ASTRewriter, ERBStringToDirectOutputRewriter, RewriteContext};

fn transform(input: &str) -> String {
  let options = ParserOptions {
    track_whitespace: true,
    prism_nodes: true,
    ..Default::default()
  };

  let parse_result = herb::parse_with_options(input, &options).unwrap();

  assert!(parse_result.recursive_errors().is_empty(), "expected {input} to parse without errors");

  let mut node = AnyNode::DocumentNode(Box::new(parse_result.value));
  let mut rewriter = ERBStringToDirectOutputRewriter::new();

  rewriter.rewrite(&mut node, &RewriteContext::new(".")).unwrap();

  IdentityPrinter::default()
    .print(PrintInput::Node(&node), &PrintOptions { ignore_errors: true })
    .unwrap()
}

#[test]
fn name_and_description() {
  let rewriter = ERBStringToDirectOutputRewriter::new();

  assert_eq!(rewriter.name(), "erb-string-to-direct-output");
  assert!(rewriter.description().contains("ERB string output"));
}

#[test]
fn string_output_becomes_text() {
  assert_eq!(transform(r#"<%= "hello" %>"#), "hello");
}

#[test]
fn empty_string_output_becomes_nothing() {
  assert_eq!(transform(r#"<%= "" %>"#), "");
}

#[test]
fn raw_output_tag_becomes_text() {
  assert_eq!(transform(r#"<%== "raw" %>"#), "raw");
}

#[test]
fn interpolated_string_splits_into_text_and_expressions() {
  assert_eq!(transform(r##"<%= "hello #{name}" %>"##), "hello <%= name %>");
}

#[test]
fn interpolated_string_with_multiple_expressions() {
  assert_eq!(transform(r##"<%= "a #{b} c #{d} e" %>"##), "a <%= b %> c <%= d %> e");
}

#[test]
fn string_output_inside_an_element() {
  assert_eq!(transform(r#"<div><%= "text" %></div>"#), "<div>text</div>");
}

#[test]
fn string_output_inside_an_attribute_value() {
  assert_eq!(transform(r#"<div class="<%= "x" %>"></div>"#), r#"<div class="x"></div>"#);
}

#[test]
fn non_string_output_is_not_modified() {
  assert_eq!(transform("<%= name %>"), "<%= name %>");
}

#[test]
fn silent_erb_tags_are_not_modified() {
  assert_eq!(transform(r#"<% "silent" %>"#), r#"<% "silent" %>"#);
}

#[test]
fn method_call_on_a_string_is_not_modified() {
  assert_eq!(transform(r#"<%= "hello".upcase %>"#), r#"<%= "hello".upcase %>"#);
}

#[test]
fn unquoted_attribute_values_are_not_modified() {
  let template = r##"<div id=<%= "#{a}_#{b}" %>>y</div>"##;

  assert_eq!(transform(template), template);
}

#[test]
fn unquoted_attribute_values_with_a_leading_literal_are_not_modified() {
  let template = r###"<button data-target=<%= "##{t}" %>>y</button>"###;

  assert_eq!(transform(template), template);
}

#[test]
fn quoted_attribute_values_are_still_modified() {
  assert_eq!(transform(r##"<div id="<%= "#{a}_#{b}" %>">y</div>"##), r#"<div id="<%= a %>_<%= b %>">y</div>"#);
}

#[test]
fn text_containing_a_left_angle_bracket_is_not_inlined() {
  let template = r##"<p><%= "#{a} <request body> -- #{b}" %></p>"##;

  assert_eq!(transform(template), template);
}

#[test]
fn text_containing_an_ampersand_is_not_inlined() {
  let template = r#"<p><%= "a & b" %></p>"#;

  assert_eq!(transform(template), template);
}

#[test]
fn text_without_html_significant_characters_is_still_inlined() {
  assert_eq!(transform(r##"<p><%= "plain #{x} text" %></p>"##), "<p>plain <%= x %> text</p>");
}
