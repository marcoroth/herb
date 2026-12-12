pub mod action_view_tag_helper_to_html;
pub mod erb_string_to_direct_output;
pub mod html_to_action_view_tag_helper;

pub use action_view_tag_helper_to_html::ActionViewTagHelperToHTMLRewriter;
pub use erb_string_to_direct_output::{ERBStringToDirectOutputRewriter, ReplacementPart};
pub use html_to_action_view_tag_helper::HTMLToActionViewTagHelperRewriter;

use crate::rewrite::Rewriter;

pub fn builtin_rewriters() -> Vec<Rewriter> {
  vec![
    Rewriter::ast(ActionViewTagHelperToHTMLRewriter::new()),
    Rewriter::ast(ERBStringToDirectOutputRewriter::new()),
    Rewriter::ast(HTMLToActionViewTagHelperRewriter::new()),
  ]
}

pub fn get_builtin_rewriter(name: &str) -> Option<Rewriter> {
  builtin_rewriters().into_iter().find(|rewriter| rewriter.name() == name)
}

pub fn get_builtin_rewriter_names() -> Vec<String> {
  builtin_rewriters().iter().map(|rewriter| rewriter.name().to_string()).collect()
}
