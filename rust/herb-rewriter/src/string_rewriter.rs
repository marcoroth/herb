use crate::context::RewriteContext;
use crate::error::RewriteError;

pub trait StringRewriter {
  fn name(&self) -> &str;

  fn description(&self) -> &str;

  fn initialize(&mut self, _context: &RewriteContext) -> Result<(), RewriteError> {
    Ok(())
  }

  fn rewrite(&mut self, printed: &str, context: &RewriteContext) -> Result<String, RewriteError>;
}
