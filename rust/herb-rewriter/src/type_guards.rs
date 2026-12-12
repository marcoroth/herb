use crate::rewrite::Rewriter;

pub fn is_ast_rewriter(rewriter: &Rewriter) -> bool {
  matches!(rewriter, Rewriter::AST(_))
}

pub fn is_string_rewriter(rewriter: &Rewriter) -> bool {
  matches!(rewriter, Rewriter::String(_))
}

impl Rewriter {
  pub fn is_ast_rewriter(&self) -> bool {
    is_ast_rewriter(self)
  }

  pub fn is_string_rewriter(&self) -> bool {
    is_string_rewriter(self)
  }
}
