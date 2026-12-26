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
  assert_eq!(IdentityPrinter::print_document(&parse(source).value), source);
}

fn assert_indented(source: &str, expected: &str) {
  assert_eq!(IndentPrinter::print_document(&parse(source).value), expected);
}

#[test]
fn block() {
  assert_unchanged("<%= javascript_tag do %>alert(1)<% end %>");
  assert_unchanged("<%= javascript_tag do %>\n  alert(1)\n<% end %>\n");
  assert_unchanged(r#"<%= javascript_tag defer: true do %>alert(1)<% end %>"#);
}

#[test]
fn empty_block() {
  assert_unchanged("<%= javascript_tag do %><% end %>");
}

#[test]
fn block_with_erb() {
  assert_unchanged("<%= javascript_tag do %>\n  let a = <%= b.to_json %>;\n<% end %>");
}

#[test]
fn cdata_written_in_the_template() {
  assert_unchanged("<%= javascript_tag do %>\n//<![CDATA[\nalert(1)\n//]]>\n<% end %>");
  assert_unchanged("<%= javascript_tag do %>a<![CDATA[x]]><% end %>");
  assert_unchanged("<%= javascript_tag do %><![CDATA[x]]><% end %>");
  assert_unchanged("<%= tag.div do %><![CDATA[x]]><% end %>");
}

#[test]
fn surrounding_content() {
  assert_unchanged("<div>\n  <%= javascript_tag do %>alert(1)<% end %>\n</div>\n<p>a</p>\n");
}

#[test]
fn indent_printer() {
  assert_indented("<%= javascript_tag do %>alert(1)<% end %>", "<%= javascript_tag do %>alert(1)<% end %>");
  assert_indented(
    "<%= javascript_tag do %>\nalert(1)\n<% end %>",
    "<%= javascript_tag do %>\n  alert(1)\n<% end %>",
  );
}

#[test]
fn erb_to_ruby_string_printer() {
  let result = parse("a <%= javascript_tag do %>alert(1)<% end %>");

  assert_eq!(
    ERBToRubyStringPrinter::print_document(&result.value),
    r#""a <%= javascript_tag do %>alert(1)<% end %>""#
  );
}
