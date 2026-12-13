use crate::herb_disable_comment_utils::HerbDisableRuleName;
use crate::location::RequiredLocation;

use herb::nodes::HerbDirectiveNode;
use herb::Location;

/// The content of a `<%# herb:... %>` directive node.
pub fn herb_disable_comment_content(node: &HerbDirectiveNode) -> Option<&str> {
  Some(node.content.as_ref()?.value.as_str())
}

/// Points at one rule name inside the directive's argument list, falling back to
/// the directive itself when the arguments carry no location.
pub fn rule_name_location(node: &HerbDirectiveNode, rule_detail: &HerbDisableRuleName) -> Location {
  node
    .arguments
    .as_ref()
    .and_then(|arguments| rule_detail.location(arguments.location.required_ref()))
    .unwrap_or_else(|| node.location.required())
}
