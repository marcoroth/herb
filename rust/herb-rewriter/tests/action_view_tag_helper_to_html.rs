use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_printer::{IdentityPrinter, PrintInput, PrintOptions, Printer};
use herb_rewriter::{ASTRewriter, ActionViewTagHelperToHTMLRewriter, RewriteContext};

fn parser_options() -> ParserOptions {
  ParserOptions {
    track_whitespace: true,
    action_view_helpers: true,
    ..Default::default()
  }
}

fn transform(input: &str) -> String {
  let parse_result = herb::parse_with_options(input, &parser_options()).unwrap();

  assert!(parse_result.recursive_errors().is_empty(), "Parser errors:\n{}", parse_errors(input).join("\n"));

  let mut node = AnyNode::DocumentNode(Box::new(parse_result.value));
  let mut rewriter = ActionViewTagHelperToHTMLRewriter::new();

  rewriter.rewrite(&mut node, &RewriteContext::new(".")).unwrap();

  IdentityPrinter::default()
    .print(PrintInput::Node(&node), &PrintOptions { ignore_errors: true })
    .unwrap()
}

fn parse_errors(input: &str) -> Vec<String> {
  let parse_result = herb::parse_with_options(input, &parser_options()).unwrap();

  parse_result.recursive_errors().iter().map(|error| error.message().to_string()).collect()
}

#[test]
fn name_and_description() {
  let rewriter = ActionViewTagHelperToHTMLRewriter::new();

  assert_eq!(rewriter.name(), "action-view-tag-helper-to-html");
  assert!(rewriter.description().contains("ActionView"));
}

#[test]
fn tag_div_with_block() {
  assert_eq!(transform("<%= tag.div do %>\n  Content\n<% end %>"), "<div>\n  Content\n</div>");
}

#[test]
fn tag_div_with_content_as_argument() {
  assert_eq!(transform(r#"<%= tag.div "Content" %>"#), "<div>Content</div>");
}

#[test]
fn tag_div_with_attributes() {
  assert_eq!(
    transform("<%= tag.div class: \"content\" do %>\n  Content\n<% end %>"),
    "<div class=\"content\">\n  Content\n</div>"
  );
}

#[test]
fn tag_div_with_content_as_argument_and_attributes() {
  assert_eq!(
    transform(r#"<%= tag.div "Content", class: "content" %>"#),
    r#"<div class="content">Content</div>"#
  );
}

#[test]
fn tag_div_with_multiple_attributes() {
  assert_eq!(
    transform("<%= tag.div class: \"content\", id: \"main\" do %>\n  Content\n<% end %>"),
    "<div class=\"content\" id=\"main\">\n  Content\n</div>"
  );
}

#[test]
fn tag_div_with_data_attributes_in_hash_style() {
  assert_eq!(
    transform("<%= tag.div data: { controller: \"content\" } do %>\n  Content\n<% end %>"),
    "<div data-controller=\"content\">\n  Content\n</div>"
  );
}

#[test]
fn tag_div_with_shorthand_keyword_arguments_wraps_each_in_erb() {
  assert_eq!(
    transform(r#"<%= tag.div(height:, width:) %>"#),
    r#"<div height="<%= height %>" width="<%= width %>"></div>"#
  );
}

#[test]
fn tag_div_with_variable_attribute_value_wraps_in_erb() {
  assert_eq!(
    transform("<%= tag.div class: class_name do %>\n  Content\n<% end %>"),
    "<div class=\"<%= class_name %>\">\n  Content\n</div>"
  );
}

#[test]
fn tag_div_with_data_attribute_ruby_literal_value() {
  assert_eq!(
    transform("<%= tag.div data: { controller: \"content\", user_id: 123 } do %>\n  Content\n<% end %>"),
    "<div data-controller=\"content\" data-user-id=\"123\">\n  Content\n</div>"
  );
}

#[test]
fn tag_br_void_element() {
  assert_eq!(transform("<%= tag.br %>"), "<br />");
}

#[test]
fn tag_hr_void_element_with_attributes() {
  assert_eq!(transform(r#"<%= tag.hr class: "divider" %>"#), r#"<hr class="divider" />"#);
}

#[test]
fn tag_img_void_element_with_attributes() {
  assert_eq!(
    transform(r#"<%= tag.img src: "image.png", alt: "Photo" %>"#),
    r#"<img src="image.png" alt="Photo" />"#
  );
}

#[test]
fn tag_img_with_content_argument_reports_parser_error() {
  let errors = parse_errors(r#"<%= tag.img "/image.png" %>"#);

  assert!(
    errors.iter().any(|error| error.contains("Void element `img` cannot have content")),
    "expected a void element error, got: {errors:?}"
  );
}

#[test]
fn tag_img_with_content_argument_and_data_attributes_reports_parser_error() {
  let errors = parse_errors(r#"<%= tag.img "/image.png", data: { controller: "image" } %>"#);

  assert!(
    errors.iter().any(|error| error.contains("Void element `img` cannot have content")),
    "expected a void element error, got: {errors:?}"
  );
}

#[test]
fn tag_details_with_inline_block() {
  assert_eq!(transform(r#"<%= tag.details { "Some content" } %>"#), "<details>Some content</details>");
}

#[test]
fn tag_div_with_inline_block_and_attributes() {
  assert_eq!(
    transform(r#"<%= tag.div(class: "container") { "Hello" } %>"#),
    r#"<div class="container">Hello</div>"#
  );
}

#[test]
fn tag_p_with_inline_block_and_ruby_expression() {
  assert_eq!(transform(r#"<%= tag.p { @user.name } %>"#), "<p><%= @user.name %></p>");
}

#[test]
fn tag_div_with_content_argument_and_block_prefers_block_content() {
  assert_eq!(transform(r#"<%= tag.div("argument") { "Block" } %>"#), "<div>Block</div>");
}

#[test]
fn tag_div_with_splat_attributes() {
  assert_eq!(
    transform("<%= tag.div class: \"content\", **attributes do %>\n  Content\n<% end %>"),
    "<div class=\"content\" <%= tag.attributes({**attributes}) %>>\n  Content\n</div>"
  );
}

#[test]
fn tag_h3_with_variable_content_argument_and_attributes() {
  assert_eq!(
    transform(r#"<%= tag.h3(title, class: "heading") %>"#),
    r#"<h3 class="heading"><%= title %></h3>"#
  );
}

#[test]
fn tag_p_with_variable_content_argument_and_attributes_without_parens() {
  assert_eq!(transform(r#"<%= tag.p message, class: "text" %>"#), r#"<p class="text"><%= message %></p>"#);
}

#[test]
fn tag_div_with_render_call_as_content_argument_and_attributes() {
  assert_eq!(
    transform(r#"<%= tag.div(render("icons/icon"), class: "icon") %>"#),
    r#"<div class="icon"><%= render("icons/icon") %></div>"#
  );
}

#[test]
fn tag_span_with_instance_variable_content_argument() {
  assert_eq!(
    transform(r#"<%= tag.span @user.name, class: "name" %>"#),
    r#"<span class="name"><%= @user.name %></span>"#
  );
}

#[test]
fn tag_h1_with_method_call_content_argument() {
  assert_eq!(
    transform(r#"<%= tag.h1 t(".title"), class: "heading" %>"#),
    r#"<h1 class="heading"><%= t(".title") %></h1>"#
  );
}

#[test]
fn tag_div_with_variable_content_argument_only() {
  assert_eq!(transform(r#"<%= tag.div content %>"#), "<div><%= content %></div>");
}

#[test]
fn tag_h3_with_postfix_if_condition() {
  assert_eq!(
    transform(r#"<%= tag.h3(title, class: "heading") if title.present? %>"#),
    r#"<% if title.present? %><h3 class="heading"><%= title %></h3><% end %>"#
  );
}

#[test]
fn tag_p_with_postfix_unless_condition() {
  assert_eq!(
    transform(r#"<%= tag.p message, class: "text" unless hidden? %>"#),
    r#"<% unless hidden? %><p class="text"><%= message %></p><% end %>"#
  );
}

#[test]
fn tag_div_with_postfix_if_condition_and_string_content() {
  assert_eq!(
    transform(r#"<%= tag.div "Content", class: "box" if show? %>"#),
    r#"<% if show? %><div class="box">Content</div><% end %>"#
  );
}

#[test]
fn tag_span_with_postfix_if_condition_and_no_attributes() {
  assert_eq!(
    transform(r#"<%= tag.span @user.name if @user %>"#),
    "<% if @user %><span><%= @user.name %></span><% end %>"
  );
}

#[test]
fn tag_div_with_nested_tag_helpers_and_postfix_conditions() {
  let input = concat!(
    "<%= tag.div(class: wrapper_classes) do %>\n",
    "  <%= tag.div(render(\"icons/#{icon}\"), class: icon_classes) if icon.present? %>\n",
    "\n",
    "  <%= tag.div do %>\n",
    "    <%= tag.h3(title, class: title_classes) if title.present? %>\n",
    "    <%= tag.p(message, class: message_classes) %>\n",
    "  <% end %>\n",
    "<% end %>"
  );

  let expected = concat!(
    "<div class=\"<%= wrapper_classes %>\">\n",
    "  <% if icon.present? %><div class=\"<%= icon_classes %>\"><%= render(\"icons/#{icon}\") %></div><% end %>\n",
    "\n",
    "  <div>\n",
    "    <% if title.present? %><h3 class=\"<%= title_classes %>\"><%= title %></h3><% end %>\n",
    "    <p class=\"<%= message_classes %>\"><%= message %></p>\n",
    "  </div>\n",
    "</div>"
  );

  assert_eq!(transform(input), expected);
}

#[test]
fn tag_script_with_nonce_true_passes_through_as_literal() {
  assert_eq!(
    transform(r#"<%= tag.script(nonce: true) { "alert(1)".html_safe } %>"#),
    r#"<script nonce="true"><%= "alert(1)".html_safe %></script>"#
  );
}

#[test]
fn tag_script_with_nonce_false_passes_through_as_literal() {
  assert_eq!(
    transform(r#"<%= tag.script(nonce: false) { "alert(1)".html_safe } %>"#),
    r#"<script nonce="false"><%= "alert(1)".html_safe %></script>"#
  );
}

#[test]
fn content_tag_with_inline_block() {
  assert_eq!(
    transform(r#"<%= content_tag(:details) { "Some content" } %>"#),
    "<details>Some content</details>"
  );
}

#[test]
fn content_tag_with_inline_block_and_attributes() {
  assert_eq!(
    transform(r#"<%= content_tag(:div, class: "container") { "Hello" } %>"#),
    r#"<div class="container">Hello</div>"#
  );
}

#[test]
fn content_tag_with_inline_block_and_ruby_expression() {
  assert_eq!(transform(r#"<%= content_tag(:p) { @user.name } %>"#), "<p><%= @user.name %></p>");
}

#[test]
fn content_tag_with_content_argument_and_block_prefers_block_content() {
  assert_eq!(transform(r#"<%= content_tag(:div, "argument") { "Block" } %>"#), "<div>Block</div>");
}

#[test]
fn content_tag_script_with_nonce_true_passes_through_as_literal() {
  assert_eq!(
    transform(r#"<%= content_tag(:script, "alert(1)", nonce: true) %>"#),
    r#"<script nonce="true">alert(1)</script>"#
  );
}

#[test]
fn content_tag_script_with_nonce_false_passes_through_as_literal() {
  assert_eq!(
    transform(r#"<%= content_tag(:script, "alert(1)", nonce: false) %>"#),
    r#"<script nonce="false">alert(1)</script>"#
  );
}

#[test]
fn content_tag_with_splat_attributes() {
  assert_eq!(
    transform("<%= content_tag(:div, **attributes) do %>\n  Content\n<% end %>"),
    "<div <%= tag.attributes({**attributes}) %>>\n  Content\n</div>"
  );
}

#[test]
fn content_tag_with_splat_attributes_in_data() {
  assert_eq!(
    transform("<%= content_tag(:div, data: { controller: \"one\", **attributes }) do %>\n  Content\n<% end %>"),
    "<div data-controller=\"one\" <%= tag.attributes(data: attributes) %>>\n  Content\n</div>"
  );
}

#[test]
fn content_tag_with_splat_attributes_in_aria() {
  assert_eq!(
    transform("<%= content_tag(:div, aria: { label: \"one\", **attributes }) do %>\n  Content\n<% end %>"),
    "<div aria-label=\"one\" <%= tag.attributes(aria: attributes) %>>\n  Content\n</div>"
  );
}

#[test]
fn nested_tag_helpers_are_also_converted() {
  assert_eq!(
    transform("<%= tag.div class: \"outer\" do %>\n  <%= tag.span \"Inner\" %>\n<% end %>"),
    "<div class=\"outer\">\n  <span>Inner</span>\n</div>"
  );
}

#[test]
fn link_to_with_path_only() {
  assert_eq!(transform("<%= link_to root_path %>"), r#"<a href="<%= root_path %>"><%= root_path.to_s %></a>"#);
}

#[test]
fn link_to_with_model() {
  assert_eq!(
    transform("<%= link_to @profile %>"),
    r#"<a href="<%= url_for(@profile) %>"><%= @profile.to_s %></a>"#
  );
}

#[test]
fn link_to_with_back() {
  assert_eq!(transform(r#"<%= link_to "Back", :back %>"#), r#"<a href="<%= url_for(:back) %>">Back</a>"#);
}

#[test]
fn link_to_with_inline_block() {
  assert_eq!(transform(r##"<%= link_to("#") { "Click me" } %>"##), r##"<a href="#">Click me</a>"##);
}

#[test]
fn link_to_with_inline_block_and_attributes() {
  assert_eq!(
    transform(r#"<%= link_to("/about", class: "btn") { "About" } %>"#),
    r#"<a class="btn" href="/about">About</a>"#
  );
}

#[test]
fn link_to_with_inline_block_and_ruby_expression() {
  assert_eq!(transform(r##"<%= link_to("#") { @user.name } %>"##), r##"<a href="#"><%= @user.name %></a>"##);
}

#[test]
fn link_to_with_content_argument_and_block_prefers_block_content() {
  assert_eq!(transform(r##"<%= link_to("#", "argument") { "Block" } %>"##), r##"<a href="#">Block</a>"##);
}

#[test]
fn turbo_frame_tag_with_block() {
  assert_eq!(
    transform("<%= turbo_frame_tag \"tray\" do %>\n  Content\n<% end %>"),
    "<turbo-frame id=\"tray\">\n  Content\n</turbo-frame>"
  );
}

#[test]
fn turbo_frame_tag_without_block() {
  assert_eq!(transform(r#"<%= turbo_frame_tag "tray" %>"#), r#"<turbo-frame id="tray"></turbo-frame>"#);
}

#[test]
fn turbo_frame_tag_with_src_attribute() {
  assert_eq!(
    transform(r#"<%= turbo_frame_tag "tray", src: tray_path(tray) %>"#),
    r#"<turbo-frame id="tray" src="<%= tray_path(tray) %>"></turbo-frame>"#
  );
}

#[test]
fn turbo_frame_tag_with_src_and_target_attributes() {
  assert_eq!(
    transform(r#"<%= turbo_frame_tag "tray", src: tray_path(tray), target: "_top" %>"#),
    r#"<turbo-frame id="tray" src="<%= tray_path(tray) %>" target="_top"></turbo-frame>"#
  );
}

#[test]
fn turbo_frame_tag_with_loading_lazy() {
  assert_eq!(
    transform(r#"<%= turbo_frame_tag "tray", src: tray_path(tray), loading: "lazy" %>"#),
    r#"<turbo-frame loading="lazy" id="tray" src="<%= tray_path(tray) %>"></turbo-frame>"#
  );
}

#[test]
fn turbo_frame_tag_with_class_attribute_and_block() {
  assert_eq!(
    transform("<%= turbo_frame_tag \"tray\", class: \"frame\" do %>\n  Content\n<% end %>"),
    "<turbo-frame class=\"frame\" id=\"tray\">\n  Content\n</turbo-frame>"
  );
}

#[test]
fn turbo_frame_tag_with_variable_id() {
  assert_eq!(
    transform("<%= turbo_frame_tag dom_id(post) do %>\n  Content\n<% end %>"),
    "<turbo-frame id=\"<%= dom_id(post) %>\">\n  Content\n</turbo-frame>"
  );
}

#[test]
fn turbo_frame_tag_with_data_attributes() {
  assert_eq!(
    transform("<%= turbo_frame_tag \"tray\", data: { controller: \"frame\" } do %>\n  Content\n<% end %>"),
    "<turbo-frame data-controller=\"frame\" id=\"tray\">\n  Content\n</turbo-frame>"
  );
}

#[test]
fn turbo_frame_tag_with_splat_attributes() {
  assert_eq!(
    transform("<%= turbo_frame_tag \"tray\", **attributes do %>\n  Content\n<% end %>"),
    "<turbo-frame <%= tag.attributes({**attributes}) %> id=\"tray\">\n  Content\n</turbo-frame>"
  );
}

#[test]
fn javascript_tag_with_content_as_argument() {
  assert_eq!(
    transform(r#"<%= javascript_tag "alert('Hello')" %>"#),
    "<script>\n//<![CDATA[\nalert('Hello')\n//]]>\n</script>"
  );
}

#[test]
fn javascript_tag_with_block() {
  assert_eq!(
    transform("<%= javascript_tag do %>\n  alert('Hello')\n<% end %>"),
    "<script>\n//<![CDATA[\n\n  alert('Hello')\n\n//]]>\n</script>"
  );
}

#[test]
fn javascript_tag_with_type_attribute() {
  assert_eq!(
    transform(r#"<%= javascript_tag "alert('Hello')", type: "application/javascript" %>"#),
    "<script type=\"application/javascript\">\n//<![CDATA[\nalert('Hello')\n//]]>\n</script>"
  );
}

#[test]
fn javascript_tag_with_nonce_true_resolves_to_content_security_policy_nonce() {
  assert_eq!(
    transform("<%= javascript_tag nonce: true do %>\n  alert('Hello')\n<% end %>"),
    "<script nonce=\"<%= content_security_policy_nonce %>\">\n//<![CDATA[\n\n  alert('Hello')\n\n//]]>\n</script>"
  );
}

#[test]
fn javascript_tag_with_nonce_false_omits_nonce_attribute() {
  assert_eq!(
    transform("<%= javascript_tag nonce: false do %>\n  alert('Hello')\n<% end %>"),
    "<script>\n//<![CDATA[\n\n  alert('Hello')\n\n//]]>\n</script>"
  );
}

#[test]
fn javascript_include_tag_with_single_source() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application" %>"#),
    r#"<script src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_defer() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", defer: true %>"#),
    r#"<script defer src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_multiple_sources() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", "vendor" %>"#),
    "<script src=\"<%= javascript_path(\"application\") %>\"></script>\n<script src=\"<%= javascript_path(\"vendor\") %>\"></script>"
  );
}

#[test]
fn javascript_include_tag_with_nonce_true_resolves_to_content_security_policy_nonce() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", nonce: true %>"#),
    r#"<script nonce="<%= content_security_policy_nonce %>" src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_nonce_false_omits_nonce_attribute() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", nonce: false %>"#),
    r#"<script src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_interpolated_nonce() {
  assert_eq!(
    transform("<%= javascript_include_tag \"application\", nonce: \"static-#{dynamic}\" %>"),
    r#"<script nonce="static-<%= dynamic %>" src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_data_attributes() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", data: { turbo_track: "reload" } %>"#),
    r#"<script data-turbo-track="reload" src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_js_extension() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "xmlhr.js" %>"#),
    r#"<script src="<%= javascript_path("xmlhr.js") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_url() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "http://www.example.com/xmlhr" %>"#),
    r#"<script src="http://www.example.com/xmlhr"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_url_ending_in_js() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "http://www.example.com/xmlhr.js" %>"#),
    r#"<script src="http://www.example.com/xmlhr.js"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_protocol_relative_url() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "//cdn.example.com/app.js" %>"#),
    r#"<script src="//cdn.example.com/app.js"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_url_and_nonce() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "http://www.example.com/xmlhr.js", nonce: true %>"#),
    r#"<script nonce="<%= content_security_policy_nonce %>" src="http://www.example.com/xmlhr.js"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_url_and_async() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "http://www.example.com/xmlhr.js", async: true %>"#),
    r#"<script async src="http://www.example.com/xmlhr.js"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_url_and_defer() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "http://www.example.com/xmlhr.js", defer: true %>"#),
    r#"<script defer src="http://www.example.com/xmlhr.js"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_defer_as_string() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", defer: "true" %>"#),
    r#"<script defer="true" src="<%= javascript_path("application") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_extname_false_forwards_to_javascript_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "template.jst", extname: false %>"#),
    r#"<script src="<%= javascript_path("template.jst", extname: false) %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_host_and_protocol_forwards_to_javascript_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "xmlhr", host: "localhost", protocol: "https" %>"#),
    r#"<script src="<%= javascript_path("xmlhr", host: "localhost", protocol: "https") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_multiple_sources_including_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "common.javascript", "/elsewhere/cools" %>"#),
    "<script src=\"<%= javascript_path(\"common.javascript\") %>\"></script>\n<script src=\"<%= javascript_path(\"/elsewhere/cools\") %>\"></script>"
  );
}

#[test]
fn javascript_include_tag_with_asset_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag asset_path("application.js") %>"#),
    r#"<script src="<%= asset_path("application.js") %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_skip_pipeline_forwards_to_javascript_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", skip_pipeline: true %>"#),
    r#"<script src="<%= javascript_path("application", skip_pipeline: true) %>"></script>"#
  );
}

#[test]
fn javascript_include_tag_with_protocol_forwards_to_javascript_path() {
  assert_eq!(
    transform(r#"<%= javascript_include_tag "application", protocol: "https" %>"#),
    r#"<script src="<%= javascript_path("application", protocol: "https") %>"></script>"#
  );
}

#[test]
fn image_tag_with_string_source() {
  assert_eq!(transform(r#"<%= image_tag "icon.png" %>"#), r#"<img src="<%= image_path("icon.png") %>" />"#);
}

#[test]
fn image_tag_with_alt_attribute() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", alt: "Icon" %>"#),
    r#"<img alt="Icon" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_multiple_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "photo.jpg", alt: "Photo", class: "avatar" %>"#),
    r#"<img alt="Photo" class="avatar" src="<%= image_path("photo.jpg") %>" />"#
  );
}

#[test]
fn image_tag_with_url_source() {
  assert_eq!(
    transform(r#"<%= image_tag "http://example.com/icon.png" %>"#),
    r#"<img src="http://example.com/icon.png" />"#
  );
}

#[test]
fn image_tag_with_protocol_relative_url() {
  assert_eq!(
    transform(r#"<%= image_tag "//cdn.example.com/icon.png" %>"#),
    r#"<img src="//cdn.example.com/icon.png" />"#
  );
}

#[test]
fn image_tag_with_ruby_expression_source_wraps_in_image_path() {
  assert_eq!(transform(r#"<%= image_tag user.avatar %>"#), r#"<img src="<%= image_path(user.avatar) %>" />"#);
}

#[test]
fn image_tag_with_image_path_source_passes_through() {
  assert_eq!(
    transform(r#"<%= image_tag image_path("icon.png") %>"#),
    r#"<img src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_asset_path_source_passes_through() {
  assert_eq!(
    transform(r#"<%= image_tag asset_path("icon.png") %>"#),
    r#"<img src="<%= asset_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_image_url_source_passes_through() {
  assert_eq!(
    transform(r#"<%= image_tag image_url("icon.png") %>"#),
    r#"<img src="<%= image_url("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_asset_url_source_passes_through() {
  assert_eq!(
    transform(r#"<%= image_tag asset_url("icon.png") %>"#),
    r#"<img src="<%= asset_url("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_instance_variable_method_wraps_in_image_path() {
  assert_eq!(
    transform(r#"<%= image_tag @post.cover_image %>"#),
    r#"<img src="<%= image_path(@post.cover_image) %>" />"#
  );
}

#[test]
fn image_tag_with_data_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", data: { controller: "image" } %>"#),
    r#"<img data-controller="image" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_splat_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", **attributes %>"#),
    r#"<img <%= tag.attributes({**attributes}) %> src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_skip_pipeline_forwards_to_image_path() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", skip_pipeline: true %>"#),
    r#"<img src="<%= image_path("icon.png", skip_pipeline: true) %>" />"#
  );
}

#[test]
fn image_tag_with_size_width_by_height_creates_width_and_height_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", size: "32x32" %>"#),
    r#"<img width="32" height="32" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_size_creates_square_width_and_height_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", size: "32" %>"#),
    r#"<img width="32" height="32" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_size_and_other_attributes() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", size: "32x32", alt: "Icon", class: "avatar" %>"#),
    r#"<img alt="Icon" class="avatar" width="32" height="32" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_dynamic_size_expands_to_width_and_height() {
  assert_eq!(
    transform(r#"<%= image_tag "icon.png", size: some_var %>"#),
    r#"<img width="<%= some_var.to_s.split("x", 2)[0] %>" height="<%= some_var.to_s.split("x", 2)[-1] %>" src="<%= image_path("icon.png") %>" />"#
  );
}

#[test]
fn image_tag_with_string_source_does_not_segfault_with_path_options_signature() {
  assert_eq!(
    transform(r#"<%= image_tag "logo.png", alt: "Logo", class: "brand" %>"#),
    r#"<img alt="Logo" class="brand" src="<%= image_path("logo.png") %>" />"#
  );
}

#[test]
fn tag_div_with_conditional_class_hash_wraps_in_token_list() {
  assert_eq!(
    transform(r#"<%= tag.div class: { active: true, hidden: false } %>"#),
    r#"<div class="<%= token_list({ active: true, hidden: false }) %>"></div>"#
  );
}

#[test]
fn tag_div_with_dynamic_conditional_class_hash_wraps_in_token_list() {
  assert_eq!(
    transform(r#"<%= tag.div class: { active: @is_active } %>"#),
    r#"<div class="<%= token_list({ active: @is_active }) %>"></div>"#
  );
}

#[test]
fn tag_div_with_mixed_array_class_wraps_in_token_list() {
  assert_eq!(
    transform(r#"<%= tag.div class: ["a", variable] %>"#),
    r#"<div class="<%= token_list(["a", variable]) %>"></div>"#
  );
}

#[test]
fn tag_div_with_static_string_array_class_joins_with_spaces() {
  assert_eq!(
    transform(r#"<%= tag.div class: ["kitties", "puppies"] %>"#),
    r#"<div class="kitties puppies"></div>"#
  );
}

#[test]
fn tag_div_with_word_array_class_joins_with_spaces() {
  assert_eq!(
    transform(r#"<%= tag.div class: %w( kitties puppies ) %>"#),
    r#"<div class="kitties puppies"></div>"#
  );
}

#[test]
fn content_tag_with_mixed_array_and_conditional_hash_class_wraps_in_token_list() {
  assert_eq!(
    transform(r#"<%= content_tag(:div, "Hello world!", class: ["strong", { highlight: current_user.admin? }]) %>"#),
    r#"<div class="<%= token_list(["strong", { highlight: current_user.admin? }]) %>">Hello world!</div>"#
  );
}

#[test]
fn tag_div_with_integer_data_attribute_inlines_directly() {
  assert_eq!(transform(r#"<%= tag.div data: { count: 42 } %>"#), r#"<div data-count="42"></div>"#);
}

#[test]
fn tag_div_with_array_data_attribute_wraps_in_nested_attribute_value() {
  assert_eq!(
    transform(r#"<%= tag.div data: { items: ["a", "b"] } %>"#),
    r#"<div data-items="<%= ::Herb::Engine.nested_attribute_value(["a", "b"]) %>"></div>"#
  );
}

#[test]
fn tag_div_with_nested_hash_data_attribute_wraps_in_nested_attribute_value() {
  assert_eq!(
    transform(r#"<%= tag.div data: { config: { nested: "hash" } } %>"#),
    r#"<div data-config="<%= ::Herb::Engine.nested_attribute_value({ nested: "hash" }) %>"></div>"#
  );
}

#[test]
fn tag_attributes_extracts_attributes_into_parent_element() {
  assert_eq!(
    transform(r#"<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>"#),
    r#"<input type="text" aria-label="Search">"#
  );
}

#[test]
fn tag_attributes_with_attributes_after() {
  assert_eq!(
    transform(r#"<button <%= tag.attributes(id: "cta", aria: { expanded: false }) %> class="primary">Click</button>"#),
    r#"<button id="cta" aria-expanded="false" class="primary">Click</button>"#
  );
}

#[test]
fn tag_attributes_with_attributes_before() {
  assert_eq!(
    transform(r#"<button class="primary" <%= tag.attributes(id: "cta") %>>Click</button>"#),
    r#"<button class="primary" id="cta">Click</button>"#
  );
}

#[test]
fn tag_attributes_with_data_hash() {
  assert_eq!(
    transform(r#"<div <%= tag.attributes(data: { controller: "hello" }) %>></div>"#),
    r#"<div data-controller="hello"></div>"#
  );
}

#[test]
fn regular_html_elements_are_not_modified() {
  assert_eq!(transform(r#"<div class="content">Hello</div>"#), r#"<div class="content">Hello</div>"#);
}

#[test]
fn regular_erb_expressions_are_not_modified() {
  assert_eq!(transform("<%= some_method %>"), "<%= some_method %>");
}
