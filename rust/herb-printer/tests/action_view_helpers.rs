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

fn print(source: &str) -> String {
  IdentityPrinter::print_document(&parse(source).value)
}

fn print_indented(source: &str) -> String {
  IndentPrinter::print_document(&parse(source).value)
}

fn assert_unchanged(source: &str) {
  let result = parse(source);

  assert_eq!(result.recursive_errors().len(), 0, "{source}");
  assert_eq!(IdentityPrinter::print_document(&result.value), source);
}

#[test]
fn tag_with_inline_content() {
  assert_unchanged(r#"<%= tag.div "hello" %>"#);
  assert_unchanged(r#"<%= tag.div content %>"#);
  assert_unchanged(r#"<%= tag.div "hello", class: "a" %>"#);
  assert_unchanged(r#"<%= tag.div { "hello" } %>"#);
  assert_unchanged(r#"<div><%= tag.b "x" %> y</div>"#);
}

#[test]
fn tag_with_block() {
  assert_unchanged("<%= tag.div do %>hello<% end %>");
  assert_unchanged(r#"<%= tag.div class: "a" do %><p>hello</p><% end %>"#);
  assert_unchanged(r#"<%= tag.div do %><%= tag.p "x" %><% end %>"#);
}

#[test]
fn content_tag_with_inline_content() {
  assert_unchanged(r#"<%= content_tag :p, "hello" %>"#);
  assert_unchanged(r#"<%= content_tag :p, content %>"#);
  assert_unchanged(r#"<%= content_tag :p, "hello", class: "a" %>"#);
}

#[test]
fn content_tag_with_block() {
  assert_unchanged("<%= content_tag :p do %>hello<% end %>");
  assert_unchanged(r#"<%= content_tag :p, class: "a" do %>hello<% end %>"#);
}

#[test]
fn link_to_with_inline_content() {
  assert_unchanged(r#"<%= link_to "Home", "/" %>"#);
  assert_unchanged(r#"<%= link_to "/" %>"#);
  assert_unchanged(r#"<%= link_to name, root_path, class: "a" %>"#);
  assert_unchanged(r#"<%= link_to("/") { "Home" } %>"#);
}

#[test]
fn link_to_with_block() {
  assert_unchanged(r#"<%= link_to "/" do %>Home<% end %>"#);
  assert_unchanged(r#"<%= link_to root_path, class: "a" do %><b>Home</b><% end %>"#);
}

#[test]
fn javascript_tag_with_inline_content() {
  assert_unchanged(r#"<%= javascript_tag "alert(1)" %>"#);
}

#[test]
fn void_helper_without_content() {
  assert_unchanged("<%= tag.br %>");
  assert_unchanged(r#"<%= image_tag "a.png" %>"#);
}

#[test]
fn void_helper_with_inline_content() {
  assert_eq!(print(r#"<%= tag.br "x" %>"#), r#"<%= tag.br "x" %>"#);
}

#[test]
fn void_helper_with_block() {
  assert_eq!(print("<%= tag.br do %>x<% end %>"), "<%= tag.br do %>x");
}

#[test]
fn unclosed_block() {
  assert_eq!(print("<%= tag.div do %>x"), "<%= tag.div do %>x");
}

#[test]
fn indent_printer_with_inline_content() {
  assert_eq!(print_indented(r#"<%= tag.div "hello" %>"#), r#"<%= tag.div "hello" %>"#);
  assert_eq!(print_indented(r#"<%= content_tag :p, "hello" %>"#), r#"<%= content_tag :p, "hello" %>"#);
  assert_eq!(print_indented(r#"<%= link_to "Home", "/" %>"#), r#"<%= link_to "Home", "/" %>"#);
}

#[test]
fn indent_printer_with_block() {
  assert_eq!(
    print_indented("<%= tag.div do %>\n<p>x</p>\n<% end %>"),
    "<%= tag.div do %>\n  <p>x</p>\n<% end %>"
  );
  assert_eq!(
    print_indented("<%= content_tag :p do %>\nx\n<% end %>"),
    "<%= content_tag :p do %>\n  x\n<% end %>"
  );
  assert_eq!(
    print_indented("<%= link_to \"/\" do %>\nHome\n<% end %>"),
    "<%= link_to \"/\" do %>\n  Home\n<% end %>"
  );
}

#[test]
fn erb_to_ruby_string_printer_with_inline_content() {
  let result = parse(r#"a <%= tag.div "hello" %>"#);

  assert_eq!(ERBToRubyStringPrinter::print_document(&result.value), r#""a <%= tag.div "hello" %>""#);
}
