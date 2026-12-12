use herb::nodes::AnyNode;

use crate::context::RewriteContext;
use crate::error::RewriteError;

pub trait ASTRewriter {
  fn name(&self) -> &str;

  fn description(&self) -> &str;

  fn initialize(&mut self, _context: &RewriteContext) -> Result<(), RewriteError> {
    Ok(())
  }

  fn rewrite(&mut self, node: &mut AnyNode, context: &RewriteContext) -> Result<(), RewriteError>;
}
