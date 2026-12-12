use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_printer::{IdentityPrinter, PrintInput, PrintOptions, Printer};
use herb_rewriter::{ASTRewriter, HTMLToActionViewTagHelperRewriter, RewriteContext};

fn transform(input: &str) -> String {
  transform_with_context(input, &RewriteContext::new("."))
}

fn transform_shallow(input: &str) -> String {
  transform_with_context(input, &RewriteContext::new(".").with("shallow", true))
}

fn transform_with_context(input: &str, context: &RewriteContext) -> String {
  let options = ParserOptions {
    track_whitespace: true,
    ..Default::default()
  };

  let parse_result = herb::parse_with_options(input, &options).unwrap();

  assert!(
    parse_result.recursive_errors().is_empty(),
    "Parser errors:\n{}",
    parse_result
      .recursive_errors()
      .iter()
      .map(|error| format!("  - {}", error.message()))
      .collect::<Vec<String>>()
      .join("\n")
  );

  let mut node = AnyNode::DocumentNode(Box::new(parse_result.value));
  let mut rewriter = HTMLToActionViewTagHelperRewriter::new();

  rewriter.rewrite(&mut node, context).unwrap();

  IdentityPrinter::default()
    .print(PrintInput::Node(&node), &PrintOptions { ignore_errors: true })
    .unwrap()
}

#[test]
fn name_and_description() {
  let rewriter = HTMLToActionViewTagHelperRewriter::new();

  assert_eq!(rewriter.name(), "html-to-action-view-tag-helper");
  assert!(rewriter.description().contains("ActionView"));
}

#[test]
fn div_with_body() {
  assert_eq!(transform("<div>\n  Content\n</div>"), "<%= tag.div do %>\n  Content\n<% end %>");
}

#[test]
fn div_with_class_attribute() {
  assert_eq!(
    transform("<div class=\"content\">\n  Content\n</div>"),
    "<%= tag.div class: \"content\" do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_multiple_attributes() {
  assert_eq!(
    transform("<div class=\"content\" id=\"main\">\n  Content\n</div>"),
    "<%= tag.div class: \"content\", id: \"main\" do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_data_attributes_grouped_into_hash() {
  assert_eq!(
    transform("<div data-controller=\"content\">\n  Content\n</div>"),
    "<%= tag.div data: { controller: \"content\" } do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_multiple_data_attributes_grouped_into_hash() {
  assert_eq!(
    transform("<div data-controller=\"content\" data-user-id=\"123\">\n  Content\n</div>"),
    "<%= tag.div data: { controller: \"content\", user_id: \"123\" } do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_mixed_regular_and_data_attributes() {
  assert_eq!(
    transform("<div class=\"content\" data-controller=\"hello\">\n  Content\n</div>"),
    "<%= tag.div class: \"content\", data: { controller: \"hello\" } do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_aria_attributes_grouped_into_hash() {
  assert_eq!(
    transform("<div aria-label=\"Close\" aria-hidden=\"true\">\n  Content\n</div>"),
    "<%= tag.div aria: { label: \"Close\", hidden: \"true\" } do %>\n  Content\n<% end %>"
  );
}

#[test]
fn div_with_text_content_only() {
  assert_eq!(transform("<div>Content</div>"), "<%= tag.div \"Content\" %>");
}

#[test]
fn div_with_text_content_and_attributes() {
  assert_eq!(transform("<div class=\"content\">Hello</div>"), "<%= tag.div \"Hello\", class: \"content\" %>");
}

#[test]
fn span_with_text_content() {
  assert_eq!(transform("<span>text</span>"), "<%= tag.span \"text\" %>");
}

#[test]
fn void_br() {
  assert_eq!(transform("<br>"), "<%= tag.br %>");
}

#[test]
fn void_br_self_closing() {
  assert_eq!(transform("<br />"), "<%= tag.br %>");
}

#[test]
fn void_hr_with_attributes() {
  assert_eq!(transform("<hr class=\"divider\">"), "<%= tag.hr class: \"divider\" %>");
}

#[test]
fn void_img_with_attributes() {
  assert_eq!(
    transform("<img src=\"image.png\" alt=\"Photo\">"),
    "<%= image_tag \"image.png\", alt: \"Photo\" %>"
  );
}

#[test]
fn nested_elements_are_also_converted() {
  assert_eq!(
    transform("<div class=\"outer\">\n  <span>Inner</span>\n</div>"),
    "<%= tag.div class: \"outer\" do %>\n  <%= tag.span \"Inner\" %>\n<% end %>"
  );
}

#[test]
fn simple_link_with_text_and_href() {
  assert_eq!(transform("<a href=\"/path\">Click me</a>"), "<%= link_to \"Click me\", \"/path\" %>");
}

#[test]
fn link_with_href_and_class() {
  assert_eq!(
    transform("<a href=\"/path\" class=\"btn\">Click</a>"),
    "<%= link_to \"Click\", \"/path\", class: \"btn\" %>"
  );
}

#[test]
fn link_with_data_attributes() {
  assert_eq!(
    transform("<a href=\"/path\" data-turbo-method=\"delete\">Delete</a>"),
    "<%= link_to \"Delete\", \"/path\", data: { turbo_method: \"delete\" } %>"
  );
}

#[test]
fn link_with_block_content() {
  assert_eq!(
    transform("<a href=\"/path\" class=\"btn\">\n  <span>Icon</span> Click\n</a>"),
    "<%= link_to \"/path\", class: \"btn\" do %>\n  <%= tag.span \"Icon\" %> Click\n<% end %>"
  );
}

#[test]
fn link_without_href() {
  assert_eq!(transform("<a class=\"btn\">Click</a>"), "<%= link_to \"Click\", class: \"btn\" %>");
}

#[test]
fn link_with_erb_href() {
  assert_eq!(
    transform("<a href=\"<%= user_path(@user) %>\">Profile</a>"),
    "<%= link_to \"Profile\", user_path(@user) %>"
  );
}

#[test]
fn turbo_frame_with_id_and_body() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\">\n  Content\n</turbo-frame>"),
    "<%= turbo_frame_tag \"tray\" do %>\n  Content\n<% end %>"
  );
}

#[test]
fn turbo_frame_with_id_only() {
  assert_eq!(transform("<turbo-frame id=\"tray\"></turbo-frame>"), "<%= turbo_frame_tag \"tray\" %>");
}

#[test]
fn turbo_frame_with_id_and_src() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\" src=\"/trays/1\"></turbo-frame>"),
    "<%= turbo_frame_tag \"tray\", src: \"/trays/1\" %>"
  );
}

#[test]
fn turbo_frame_with_id_src_and_target() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\" src=\"/trays/1\" target=\"_top\"></turbo-frame>"),
    "<%= turbo_frame_tag \"tray\", src: \"/trays/1\", target: \"_top\" %>"
  );
}

#[test]
fn turbo_frame_with_id_and_class() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\" class=\"frame\">\n  Content\n</turbo-frame>"),
    "<%= turbo_frame_tag \"tray\", class: \"frame\" do %>\n  Content\n<% end %>"
  );
}

#[test]
fn turbo_frame_with_id_and_data_attributes() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\" data-controller=\"frame\"></turbo-frame>"),
    "<%= turbo_frame_tag \"tray\", data: { controller: \"frame\" } %>"
  );
}

#[test]
fn turbo_frame_with_erb_id() {
  assert_eq!(
    transform("<turbo-frame id=\"<%= dom_id(post) %>\">\n  Content\n</turbo-frame>"),
    "<%= turbo_frame_tag dom_id(post) do %>\n  Content\n<% end %>"
  );
}

#[test]
fn turbo_frame_with_loading_lazy() {
  assert_eq!(
    transform("<turbo-frame id=\"tray\" src=\"/trays/1\" loading=\"lazy\"></turbo-frame>"),
    "<%= turbo_frame_tag \"tray\", src: \"/trays/1\", loading: \"lazy\" %>"
  );
}

#[test]
fn turbo_frame_without_id() {
  assert_eq!(
    transform("<turbo-frame>\n  Content\n</turbo-frame>"),
    "<%= turbo_frame_tag do %>\n  Content\n<% end %>"
  );
}

#[test]
fn trix_editor_converts_dashes_to_underscores_in_method_name() {
  assert_eq!(
    transform("<trix-editor input=\"content\"></trix-editor>"),
    "<%= tag.trix_editor input: \"content\" do %><% end %>"
  );
}

#[test]
fn my_custom_element_converts_dashes_to_underscores_in_method_name() {
  assert_eq!(
    transform("<my-custom-element data-controller=\"example\">\n  Content\n</my-custom-element>"),
    "<%= tag.my_custom_element data: { controller: \"example\" } do %>\n  Content\n<% end %>"
  );
}

#[test]
fn script_with_inline_content() {
  assert_eq!(transform("<script>alert('Hello')</script>"), "<%= javascript_tag \"alert('Hello')\" %>");
}

#[test]
fn script_with_block_content() {
  assert_eq!(
    transform("<script>\n  alert('Hello')\n</script>"),
    "<%= javascript_tag do %>\n  alert('Hello')\n<% end %>"
  );
}

#[test]
fn script_with_type_attribute_and_content() {
  assert_eq!(
    transform("<script type=\"application/javascript\">alert('Hello')</script>"),
    "<%= javascript_tag \"alert('Hello')\", type: \"application/javascript\" %>"
  );
}

#[test]
fn script_with_src_attribute() {
  assert_eq!(
    transform("<script src=\"application.js\"></script>"),
    "<%= javascript_include_tag \"application.js\" %>"
  );
}

#[test]
fn script_with_src_and_defer() {
  assert_eq!(
    transform("<script src=\"application.js\" defer=\"defer\"></script>"),
    "<%= javascript_include_tag \"application.js\", defer: \"defer\" %>"
  );
}

#[test]
fn script_with_src_and_type() {
  assert_eq!(
    transform("<script src=\"app.js\" type=\"module\"></script>"),
    "<%= javascript_include_tag \"app.js\", type: \"module\" %>"
  );
}

#[test]
fn img_with_src_attribute() {
  assert_eq!(transform("<img src=\"icon.png\">"), "<%= image_tag \"icon.png\" %>");
}

#[test]
fn img_with_src_and_alt() {
  assert_eq!(transform("<img src=\"icon.png\" alt=\"Icon\">"), "<%= image_tag \"icon.png\", alt: \"Icon\" %>");
}

#[test]
fn img_with_src_alt_and_class() {
  assert_eq!(
    transform("<img src=\"photo.jpg\" alt=\"Photo\" class=\"avatar\">"),
    "<%= image_tag \"photo.jpg\", alt: \"Photo\", class: \"avatar\" %>"
  );
}

#[test]
fn img_with_src_and_data_attributes() {
  assert_eq!(
    transform("<img src=\"icon.png\" data-controller=\"image\">"),
    "<%= image_tag \"icon.png\", data: { controller: \"image\" } %>"
  );
}

#[test]
fn img_self_closing() {
  assert_eq!(transform("<img src=\"icon.png\" />"), "<%= image_tag \"icon.png\" %>");
}

#[test]
fn img_without_src() {
  assert_eq!(transform("<img alt=\"Photo\">"), "<%= image_tag alt: \"Photo\" %>");
}

#[test]
fn script_body_with_a_tag_open_sequence_uses_the_string_form() {
  assert_eq!(
    transform("<script>\n  for (var i=0;i<n;i++){}\n</script>"),
    "<%= javascript_tag \"\n  for (var i=0;i<n;i++){}\n\" %>"
  );
}

#[test]
fn script_body_without_a_tag_open_sequence_keeps_the_block_form() {
  assert_eq!(
    transform("<script>\n  for (var i = 0; i < n; i++) {}\n</script>"),
    "<%= javascript_tag do %>\n  for (var i = 0; i < n; i++) {}\n<% end %>"
  );
}

#[test]
fn script_body_with_a_tag_open_sequence_and_attributes_uses_the_string_form() {
  assert_eq!(
    transform("<script type=\"module\">\n  if (a<b) {}\n</script>"),
    "<%= javascript_tag \"\n  if (a<b) {}\n\", type: \"module\" %>"
  );
}

#[test]
fn style_body_with_a_tag_open_sequence_uses_the_string_form() {
  assert_eq!(
    transform("<style>\n  /* a <style> comment */\n  .a { color: red }\n</style>"),
    "<%= tag.style \"\n  /* a <style> comment */\n  .a { color: red }\n\" %>"
  );
}

#[test]
fn script_with_mixed_literal_and_erb_content_uses_the_block_form() {
  assert_eq!(
    transform("<script>foo(\"<%= x %>\")</script>"),
    "<%= javascript_tag do %>foo(\"<%= x %>\")<% end %>"
  );
}

#[test]
fn script_with_a_trailing_literal_after_erb_uses_the_block_form() {
  assert_eq!(
    transform("<script>var a = <%= b %>;</script>"),
    "<%= javascript_tag do %>var a = <%= b %>;<% end %>"
  );
}

#[test]
fn script_with_mixed_content_and_attributes_uses_the_block_form() {
  assert_eq!(
    transform("<script type=\"module\">foo(\"<%= x %>\")</script>"),
    "<%= javascript_tag type: \"module\" do %>foo(\"<%= x %>\")<% end %>"
  );
}

#[test]
fn namespaced_tag_name_uses_content_tag() {
  assert_eq!(
    transform("<d:response><d:href>/x</d:href></d:response>"),
    "<%= content_tag \"d:response\" do %><%= content_tag \"d:href\", \"/x\" %><% end %>"
  );
}

#[test]
fn namespaced_tag_name_with_inline_content_and_attributes() {
  assert_eq!(
    transform("<d:response class=\"a\">y</d:response>"),
    "<%= content_tag \"d:response\", \"y\", class: \"a\" %>"
  );
}

#[test]
fn namespaced_tag_name_with_block_body_and_attributes() {
  assert_eq!(
    transform("<d:response class=\"a\">\n  <p>y</p>\n</d:response>"),
    "<%= content_tag \"d:response\", class: \"a\" do %>\n  <%= tag.p \"y\" %>\n<% end %>"
  );
}

#[test]
fn hyphenated_tag_name_still_uses_the_tag_builder() {
  assert_eq!(transform("<my-custom-element>y</my-custom-element>"), "<%= tag.my_custom_element \"y\" %>");
}

#[test]
fn quotes_in_script_content_are_escaped() {
  assert_eq!(
    transform("<script>var t = \"iframe\"; alert(\"hi\")</script>"),
    "<%= javascript_tag \"var t = \\\"iframe\\\"; alert(\\\"hi\\\")\" %>"
  );
}

#[test]
fn quotes_in_an_attribute_value_are_escaped() {
  assert_eq!(transform("<div title='say \"hi\"'>x</div>"), "<%= tag.div \"x\", title: \"say \\\"hi\\\"\" %>");
}

#[test]
fn quotes_in_text_content_are_escaped() {
  assert_eq!(transform("<div>Say \"hi\"</div>"), "<%= tag.div \"Say \\\"hi\\\"\" %>");
}

#[test]
fn backslashes_in_an_attribute_value_are_escaped() {
  assert_eq!(transform(r#"<div title="back\slash">x</div>"#), r#"<%= tag.div "x", title: "back\\slash" %>"#);
}

#[test]
fn literal_interpolation_syntax_in_content_is_escaped() {
  assert_eq!(transform("<div title=\"a #{b} c\">x</div>"), "<%= tag.div \"x\", title: \"a \\#{b} c\" %>");
}

#[test]
fn a_bare_hash_is_left_unescaped() {
  assert_eq!(transform(r##"<a href="#">Top</a>"##), r##"<%= link_to "Top", "#" %>"##);
}

#[test]
fn erb_in_an_attribute_value_stays_a_live_interpolation() {
  assert_eq!(
    transform("<div class=\"a <%= b %> c\">Say \"hi\"</div>"),
    "<%= tag.div \"Say \\\"hi\\\"\", class: \"a #{b} c\" %>"
  );
}

#[test]
fn quotes_in_link_text_are_escaped() {
  assert_eq!(transform("<a href=\"/x\">Say \"hi\"</a>"), "<%= link_to \"Say \\\"hi\\\"\", \"/x\" %>");
}

#[test]
fn unparenthesized_call_in_an_attribute_value_is_parenthesized() {
  assert_eq!(
    transform("<div id=\"<%= dom_id post %>\" class=\"x\">y</div>"),
    "<%= tag.div \"y\", id: (dom_id post), class: \"x\" %>"
  );
}

#[test]
fn unparenthesized_call_with_a_symbol_argument_is_parenthesized() {
  assert_eq!(
    transform("<div id=\"<%= yield_content! :modal_id %>\" data-a=\"1\">y</div>"),
    "<%= tag.div \"y\", id: (yield_content! :modal_id), data: { a: \"1\" } %>"
  );
}

#[test]
fn parenthesized_call_in_an_attribute_value_stays_bare() {
  assert_eq!(
    transform("<div id=\"<%= dom_id(post) %>\" class=\"x\">y</div>"),
    "<%= tag.div \"y\", id: dom_id(post), class: \"x\" %>"
  );
}

#[test]
fn method_chain_in_an_attribute_value_stays_bare() {
  assert_eq!(
    transform("<div id=\"<%= @user.name %>\" class=\"x\">y</div>"),
    "<%= tag.div \"y\", id: @user.name, class: \"x\" %>"
  );
}

#[test]
fn ternary_in_an_attribute_value_is_parenthesized() {
  assert_eq!(
    transform("<div id=\"<%= a ? b : c %>\" class=\"x\">y</div>"),
    "<%= tag.div \"y\", id: (a ? b : c), class: \"x\" %>"
  );
}

#[test]
fn unparenthesized_call_extracted_as_a_positional_argument_is_parenthesized() {
  assert_eq!(
    transform("<a href=\"<%= user_path @user %>\" class=\"b\">Go</a>"),
    "<%= link_to \"Go\", (user_path @user), class: \"b\" %>"
  );
}

#[test]
fn leaves_an_element_with_a_hyphenated_attribute_name_alone() {
  assert_eq!(transform("<svg stroke-width=\"1\"></svg>"), "<svg stroke-width=\"1\"></svg>");
}

#[test]
fn leaves_a_void_element_with_a_hyphenated_attribute_name_alone() {
  assert_eq!(
    transform("<meta http-equiv=\"refresh\" content=\"5\">"),
    "<meta http-equiv=\"refresh\" content=\"5\">"
  );
}

#[test]
fn leaves_an_element_with_a_namespaced_attribute_name_alone() {
  assert_eq!(transform("<div xml:lang=\"en\">y</div>"), "<div xml:lang=\"en\">y</div>");
}

#[test]
fn leaves_an_element_with_invalid_data_and_aria_keys_alone() {
  assert_eq!(
    transform("<div data-a.b=\"1\" aria-x:y=\"2\">y</div>"),
    "<div data-a.b=\"1\" aria-x:y=\"2\">y</div>"
  );
}

#[test]
fn valid_label_attribute_names_stay_unquoted() {
  assert_eq!(
    transform("<div class=\"a\" data-user-id=\"1\">Hi</div>"),
    "<%= tag.div \"Hi\", class: \"a\", data: { user_id: \"1\" } %>"
  );
}

#[test]
fn single_erb_expression_becomes_ruby_variable() {
  assert_eq!(
    transform("<div class=\"<%= class_name %>\">Content</div>"),
    "<%= tag.div \"Content\", class: class_name %>"
  );
}

#[test]
fn stylesheet_link() {
  assert_eq!(
    transform("<link rel=\"stylesheet\" href=\"application.css\">"),
    "<%= stylesheet_link_tag \"application.css\" %>"
  );
}

#[test]
fn stylesheet_link_self_closing() {
  assert_eq!(
    transform("<link rel=\"stylesheet\" href=\"application.css\" />"),
    "<%= stylesheet_link_tag \"application.css\" %>"
  );
}

#[test]
fn stylesheet_link_with_media() {
  assert_eq!(
    transform("<link rel=\"stylesheet\" href=\"application.css\" media=\"all\">"),
    "<%= stylesheet_link_tag \"application.css\", media: \"all\" %>"
  );
}

#[test]
fn stylesheet_link_with_data_attributes() {
  assert_eq!(
    transform("<link rel=\"stylesheet\" href=\"application.css\" data-turbo-track=\"reload\">"),
    "<%= stylesheet_link_tag \"application.css\", data: { turbo_track: \"reload\" } %>"
  );
}

#[test]
fn stylesheet_link_with_erb_href() {
  assert_eq!(
    transform("<link rel=\"stylesheet\" href=\"<%= stylesheet_path(\"application\") %>\">"),
    "<%= stylesheet_link_tag stylesheet_path(\"application\") %>"
  );
}

#[test]
fn stylesheet_link_with_attribute_order_preserved() {
  assert_eq!(
    transform("<link href=\"application.css\" media=\"print\" rel=\"stylesheet\">"),
    "<%= stylesheet_link_tag \"application.css\", media: \"print\" %>"
  );
}

#[test]
fn non_stylesheet_link() {
  assert_eq!(
    transform("<link rel=\"icon\" href=\"favicon.ico\">"),
    "<%= tag.link rel: \"icon\", href: \"favicon.ico\" %>"
  );
}

#[test]
fn preload_link() {
  assert_eq!(
    transform("<link rel=\"preload\" href=\"font.woff2\" as=\"font\">"),
    "<%= tag.link rel: \"preload\", href: \"font.woff2\", as: \"font\" %>"
  );
}

#[test]
fn link_element_without_rel() {
  assert_eq!(transform("<link href=\"application.css\">"), "<%= tag.link href: \"application.css\" %>");
}

#[test]
fn stylesheet_link_without_href() {
  assert_eq!(transform("<link rel=\"stylesheet\">"), "<%= tag.link rel: \"stylesheet\" %>");
}

#[test]
fn link_with_dynamic_rel() {
  assert_eq!(
    transform("<link rel=\"<%= rel %>\" href=\"application.css\">"),
    "<%= tag.link rel: rel, href: \"application.css\" %>"
  );
}

#[test]
fn converts_a_valueless_attribute_rails_treats_as_boolean() {
  assert_eq!(
    transform("<input type=\"checkbox\" checked>"),
    "<%= tag.input type: \"checkbox\", checked: true %>"
  );
}

#[test]
fn leaves_an_element_with_an_entity_reference_alone() {
  assert_eq!(transform("<div title=\"a &amp; b\">Content</div>"), "<div title=\"a &amp; b\">Content</div>");
}

#[test]
fn leaves_an_element_with_a_valueless_non_boolean_attribute_alone() {
  assert_eq!(
    transform("<a href=\"/files/report.pdf\" download>Report</a>"),
    "<a href=\"/files/report.pdf\" download>Report</a>"
  );
}

#[test]
fn leaves_an_element_with_a_name_that_is_not_a_ruby_key_alone() {
  assert_eq!(transform("<div @click=\"go()\">Content</div>"), "<div @click=\"go()\">Content</div>");
}

#[test]
fn leaves_an_element_with_a_dynamic_attribute_name_alone() {
  assert_eq!(
    transform("<div data-<%= key %>=\"value\">Content</div>"),
    "<div data-<%= key %>=\"value\">Content</div>"
  );
}

#[test]
fn leaves_an_element_with_a_repeated_attribute_alone() {
  assert_eq!(
    transform("<div title=\"first\" title=\"second\">Content</div>"),
    "<div title=\"first\" title=\"second\">Content</div>"
  );
}

#[test]
fn shallow_rewrites_preserve_nested_elements() {
  assert_eq!(
    transform_shallow("<div class=\"outer\">\n  <span>Inner</span>\n</div>"),
    "<%= tag.div class: \"outer\" do %>\n  <span>Inner</span>\n<% end %>"
  );
}

#[test]
fn a_call_with_parentheses_is_used_as_written() {
  assert_eq!(
    transform("<div class=\"<%= merge(\"a\", \"b\") %>\">Content</div>"),
    "<%= tag.div \"Content\", class: merge(\"a\", \"b\") %>"
  );
}

#[test]
fn an_index_is_used_as_written() {
  assert_eq!(
    transform("<div class=\"<%= styles[:card] %>\">Content</div>"),
    "<%= tag.div \"Content\", class: styles[:card] %>"
  );
}

#[test]
fn a_call_without_parentheses_is_parenthesized_so_it_cannot_swallow_the_next_option() {
  assert_eq!(
    transform("<div class=\"<%= merge \"a\", b: 1 %>\" id=\"card\">Content</div>"),
    "<%= tag.div \"Content\", class: (merge \"a\", b: 1), id: \"card\" %>"
  );
}
