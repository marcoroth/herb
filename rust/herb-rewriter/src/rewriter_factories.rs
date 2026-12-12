use crate::built_ins::{ActionViewTagHelperToHTMLRewriter, ERBStringToDirectOutputRewriter, HTMLToActionViewTagHelperRewriter};

pub fn action_view_tag_helper_to_html() -> ActionViewTagHelperToHTMLRewriter {
  ActionViewTagHelperToHTMLRewriter::new()
}

pub fn erb_string_to_direct_output() -> ERBStringToDirectOutputRewriter {
  ERBStringToDirectOutputRewriter::new()
}

pub fn html_to_action_view_tag_helper() -> HTMLToActionViewTagHelperRewriter {
  HTMLToActionViewTagHelperRewriter::new()
}
