use herb::nodes::AnyNode;
use herb_rewriter::{is_ast_rewriter, is_string_rewriter, ASTRewriter, RewriteContext, RewriteError, Rewriter, StringRewriter};

struct TestASTRewriter;

impl ASTRewriter for TestASTRewriter {
  fn name(&self) -> &str {
    "test"
  }

  fn description(&self) -> &str {
    "Test"
  }

  fn rewrite(&mut self, _node: &mut AnyNode, _context: &RewriteContext) -> Result<(), RewriteError> {
    Ok(())
  }
}

struct TestStringRewriter;

impl StringRewriter for TestStringRewriter {
  fn name(&self) -> &str {
    "test"
  }

  fn description(&self) -> &str {
    "Test"
  }

  fn rewrite(&mut self, printed: &str, _context: &RewriteContext) -> Result<String, RewriteError> {
    Ok(printed.to_string())
  }
}

#[test]
fn is_ast_rewriter_identifies_ast_rewriters() {
  assert!(is_ast_rewriter(&Rewriter::ast(TestASTRewriter)));
  assert!(!is_ast_rewriter(&Rewriter::string(TestStringRewriter)));
}

#[test]
fn is_string_rewriter_identifies_string_rewriters() {
  assert!(is_string_rewriter(&Rewriter::string(TestStringRewriter)));
  assert!(!is_string_rewriter(&Rewriter::ast(TestASTRewriter)));
}

#[test]
fn the_enum_exposes_the_same_guards_as_methods() {
  let ast = Rewriter::ast(TestASTRewriter);
  let string = Rewriter::string(TestStringRewriter);

  assert!(ast.is_ast_rewriter());
  assert!(!ast.is_string_rewriter());
  assert!(string.is_string_rewriter());
  assert!(!string.is_ast_rewriter());
}

#[test]
fn name_and_description_are_forwarded_to_the_wrapped_rewriter() {
  let ast = Rewriter::ast(TestASTRewriter);
  let string = Rewriter::string(TestStringRewriter);

  assert_eq!(ast.name(), "test");
  assert_eq!(ast.description(), "Test");
  assert_eq!(string.name(), "test");
  assert_eq!(string.description(), "Test");
}
