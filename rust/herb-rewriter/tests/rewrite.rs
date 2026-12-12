use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_rewriter::{
  action_view_tag_helper_to_html, erb_string_to_direct_output, html_to_action_view_tag_helper, rewrite, rewrite_string, ASTRewriter, RewriteContext,
  RewriteError, RewriteOptions, Rewriter, StringRewriter,
};

fn parse(template: &str) -> AnyNode {
  let options = ParserOptions {
    track_whitespace: true,
    ..Default::default()
  };

  let parse_result = herb::parse_with_options(template, &options).unwrap();

  AnyNode::DocumentNode(Box::new(parse_result.value))
}

struct AddTrailingNewline;

impl StringRewriter for AddTrailingNewline {
  fn name(&self) -> &str {
    "add-trailing-newline"
  }

  fn description(&self) -> &str {
    "Ensures file ends with a newline"
  }

  fn rewrite(&mut self, printed: &str, _context: &RewriteContext) -> Result<String, RewriteError> {
    if printed.ends_with('\n') {
      Ok(printed.to_string())
    } else {
      Ok(format!("{printed}\n"))
    }
  }
}

struct FailingASTRewriter;

impl ASTRewriter for FailingASTRewriter {
  fn name(&self) -> &str {
    "failing-ast-rewriter"
  }

  fn description(&self) -> &str {
    "Always fails"
  }

  fn rewrite(&mut self, _node: &mut AnyNode, _context: &RewriteContext) -> Result<(), RewriteError> {
    Err(RewriteError::new("Test error"))
  }
}

struct FailingStringRewriter;

impl StringRewriter for FailingStringRewriter {
  fn name(&self) -> &str {
    "failing-string-rewriter"
  }

  fn description(&self) -> &str {
    "Always fails"
  }

  fn rewrite(&mut self, _printed: &str, _context: &RewriteContext) -> Result<String, RewriteError> {
    Err(RewriteError::new("Test error"))
  }
}

#[test]
fn rewrites_node_with_an_ast_rewriter() {
  let template = "<div class=\"card\">Hello</div>";
  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];

  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new());

  assert_eq!(result.output, "<%= tag.div \"Hello\", class: \"card\" %>");
  assert!(matches!(result.node, AnyNode::DocumentNode(_)));
}

#[test]
fn handles_empty_rewriters_slice() {
  let template = "<div class=\"card\">Hello</div>";

  let result = rewrite(parse(template), &mut [], &RewriteOptions::new());

  assert_eq!(result.output, template);
}

#[test]
fn handles_multiple_elements() {
  let template = "<div class=\"outer\">\n  <span>Inner</span>\n</div>";
  let expected = "<%= tag.div class: \"outer\" do %>\n  <%= tag.span \"Inner\" %>\n<% end %>";

  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];
  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new());

  assert_eq!(result.output, expected);
}

#[test]
fn runs_string_rewriters_after_ast_rewriters() {
  let template = "<div>Hello</div>";

  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper()), Rewriter::string(AddTrailingNewline)];

  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new());

  assert_eq!(result.output, "<%= tag.div \"Hello\" %>\n");
}

#[test]
fn rewrite_string_rewrites_a_template() {
  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];

  let output = rewrite_string("<div class=\"card\">Hello</div>", &mut rewriters, &RewriteOptions::new());

  assert_eq!(output, "<%= tag.div \"Hello\", class: \"card\" %>");
}

#[test]
fn rewrite_string_handles_empty_rewriters_slice() {
  let template = "<div class=\"card\">Hello</div>";

  assert_eq!(rewrite_string(template, &mut [], &RewriteOptions::new()), template);
}

#[test]
fn rewrite_string_returns_original_template_on_parse_failure() {
  let template = "<div class=\"unclosed";
  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];

  assert_eq!(rewrite_string(template, &mut rewriters, &RewriteOptions::new()), template);
}

#[test]
fn accepts_base_dir_option() {
  let template = "<div>Hello</div>";
  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];

  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new().with_base_dir("/custom/path"));

  assert_eq!(result.output, "<%= tag.div \"Hello\" %>");
}

#[test]
fn accepts_file_path_option() {
  let template = "<div>Hello</div>";
  let mut rewriters = vec![Rewriter::ast(html_to_action_view_tag_helper())];

  let result = rewrite(
    parse(template),
    &mut rewriters,
    &RewriteOptions::new().with_file_path("/custom/path/file.html.erb"),
  );

  assert_eq!(result.output, "<%= tag.div \"Hello\" %>");
}

#[test]
fn continues_processing_on_ast_rewriter_error() {
  let template = "<div class=\"card\">Hello</div>";
  let mut rewriters = vec![Rewriter::ast(FailingASTRewriter)];

  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new());

  assert_eq!(result.output, template);
}

#[test]
fn continues_processing_on_string_rewriter_error() {
  let template = "<div class=\"card\">Hello</div>";
  let mut rewriters = vec![Rewriter::string(FailingStringRewriter)];

  let result = rewrite(parse(template), &mut rewriters, &RewriteOptions::new());

  assert_eq!(result.output, template);
}

#[test]
fn factories_create_rewriters_with_the_expected_names() {
  assert_eq!(action_view_tag_helper_to_html().name(), "action-view-tag-helper-to-html");
  assert_eq!(erb_string_to_direct_output().name(), "erb-string-to-direct-output");
  assert_eq!(html_to_action_view_tag_helper().name(), "html-to-action-view-tag-helper");
}

#[test]
fn rewriters_have_a_default_initialize_implementation() {
  let mut rewriters = [
    Rewriter::ast(action_view_tag_helper_to_html()),
    Rewriter::ast(erb_string_to_direct_output()),
    Rewriter::ast(html_to_action_view_tag_helper()),
  ];

  let context = RewriteOptions::new().context();

  for rewriter in rewriters.iter_mut() {
    assert!(rewriter.initialize(&context).is_ok());
  }
}
