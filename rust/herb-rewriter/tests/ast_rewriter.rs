use herb::nodes::AnyNode;
use herb_rewriter::{ASTRewriter, RewriteContext, RewriteError};

struct TestASTRewriter {
  name: String,
  description: String,
  seen_base_dir: Option<String>,
}

impl TestASTRewriter {
  fn new(name: &str, description: &str) -> Self {
    Self {
      name: name.to_string(),
      description: description.to_string(),
      seen_base_dir: None,
    }
  }
}

impl ASTRewriter for TestASTRewriter {
  fn name(&self) -> &str {
    &self.name
  }

  fn description(&self) -> &str {
    &self.description
  }

  fn rewrite(&mut self, _node: &mut AnyNode, context: &RewriteContext) -> Result<(), RewriteError> {
    self.seen_base_dir = Some(context.base_dir.to_string_lossy().to_string());

    Ok(())
  }
}

fn document() -> AnyNode {
  let parse_result = herb::parse("").expect("Failed to parse");

  AnyNode::DocumentNode(Box::new(parse_result.value))
}

#[test]
fn can_be_implemented() {
  let rewriter = TestASTRewriter::new("test-pre", "Test pre-format rewriter");

  assert_eq!(rewriter.name(), "test-pre");
  assert_eq!(rewriter.description(), "Test pre-format rewriter");
}

#[test]
fn has_default_initialize_implementation() {
  let mut rewriter = TestASTRewriter::new("test", "Test");

  assert!(rewriter.initialize(&RewriteContext::new("/")).is_ok());
}

#[test]
fn can_access_context_in_rewrite() {
  let mut rewriter = TestASTRewriter::new("test", "Test");
  let mut node = document();

  rewriter.rewrite(&mut node, &RewriteContext::new("/test")).unwrap();

  assert_eq!(rewriter.seen_base_dir.as_deref(), Some("/test"));
}

#[test]
fn a_failing_rewriter_returns_an_error() {
  struct FailingRewriter;

  impl ASTRewriter for FailingRewriter {
    fn name(&self) -> &str {
      "failing"
    }

    fn description(&self) -> &str {
      "Always fails"
    }

    fn rewrite(&mut self, _node: &mut AnyNode, _context: &RewriteContext) -> Result<(), RewriteError> {
      Err(RewriteError::new("Test error"))
    }
  }

  let mut rewriter = FailingRewriter;
  let mut node = document();

  let error = rewriter.rewrite(&mut node, &RewriteContext::new("/")).unwrap_err();

  assert_eq!(error.to_string(), "Test error");
}
