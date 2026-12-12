use herb_rewriter::{RewriteContext, RewriteError, StringRewriter};

struct TestStringRewriter {
  name: String,
  description: String,
  seen_base_dir: Option<String>,
}

impl TestStringRewriter {
  fn new(name: &str, description: &str) -> Self {
    Self {
      name: name.to_string(),
      description: description.to_string(),
      seen_base_dir: None,
    }
  }
}

impl StringRewriter for TestStringRewriter {
  fn name(&self) -> &str {
    &self.name
  }

  fn description(&self) -> &str {
    &self.description
  }

  fn rewrite(&mut self, printed: &str, context: &RewriteContext) -> Result<String, RewriteError> {
    self.seen_base_dir = Some(context.base_dir.to_string_lossy().to_string());

    Ok(printed.to_string())
  }
}

struct AddTrailingNewline;

impl StringRewriter for AddTrailingNewline {
  fn name(&self) -> &str {
    "add-newline"
  }

  fn description(&self) -> &str {
    "Adds trailing newline"
  }

  fn rewrite(&mut self, printed: &str, _context: &RewriteContext) -> Result<String, RewriteError> {
    if printed.ends_with('\n') {
      Ok(printed.to_string())
    } else {
      Ok(format!("{printed}\n"))
    }
  }
}

#[test]
fn can_be_implemented() {
  let rewriter = TestStringRewriter::new("test-post", "Test post-format rewriter");

  assert_eq!(rewriter.name(), "test-post");
  assert_eq!(rewriter.description(), "Test post-format rewriter");
}

#[test]
fn has_default_initialize_implementation() {
  let mut rewriter = TestStringRewriter::new("test", "Test");

  assert!(rewriter.initialize(&RewriteContext::new("/")).is_ok());
}

#[test]
fn can_transform_printed_string() {
  let mut rewriter = AddTrailingNewline;
  let context = RewriteContext::new("/");

  assert_eq!(rewriter.rewrite("test", &context).unwrap(), "test\n");
  assert_eq!(rewriter.rewrite("test\n", &context).unwrap(), "test\n");
}

#[test]
fn can_access_context_in_rewrite() {
  let mut rewriter = TestStringRewriter::new("test", "Test");

  rewriter.rewrite("test", &RewriteContext::new("/test")).unwrap();

  assert_eq!(rewriter.seen_base_dir.as_deref(), Some("/test"));
}
