use crate::location::RequiredLocation;
use crate::rules::aria_data::{LABEL_ATTRIBUTES, ROLES_WHICH_CANNOT_BE_NAMED, VALID_ARIA_ROLES};
use crate::rules::html_data::{GENERIC_ELEMENTS, NAME_PROHIBITED_ELEMENTS, NAME_RESTRICTED_ELEMENTS};
use crate::utils::aria_utils::{ascii_lowercase, get_role_tokens};
use crate::utils::tag_utils::{get_element_attribute, get_static_attribute_value, get_tag_local_name};

use herb::nodes::{AnyNode, HTMLAttributeNode, HTMLElementNode};
use herb::Visitor;

enum RoleToken {
  Missing,
  Dynamic,
  Named(String),
}

fn get_role_token(role_attribute: Option<&HTMLAttributeNode>) -> RoleToken {
  let Some(role_attribute) = role_attribute else {
    return RoleToken::Missing;
  };

  let Some(value) = role_attribute.value.as_ref() else {
    return RoleToken::Missing;
  };

  if !value.children.iter().all(|child| matches!(child, AnyNode::LiteralNode(_))) {
    return RoleToken::Dynamic;
  }

  let static_value = get_static_attribute_value(role_attribute).unwrap_or_default();

  get_role_tokens(&static_value)
    .into_iter()
    .map(ascii_lowercase)
    .find(|role| VALID_ARIA_ROLES.contains(role.as_str()))
    .map_or(RoleToken::Missing, RoleToken::Named)
}

rule_visitor!(NoAriaLabelMisuseVisitor);
define_parser_rule!(
  A11yNoAriaLabelMisuseRule,
  "a11y-no-aria-label-misuse",
  Warning,
  NoAriaLabelMisuseVisitor,
  enabled: false,
  parser_options: { action_view_helpers: true },
  introduced_in: "0.10.2"
);

impl NoAriaLabelMisuseVisitor {
  fn check_element(&mut self, node: &HTMLElementNode) {
    let tag_name = match get_tag_local_name(node) {
      Some(tag_name) => tag_name,
      None => return,
    };

    let role = get_role_token(get_element_attribute(node, "role"));
    let is_name_prohibited = NAME_PROHIBITED_ELEMENTS.contains(&tag_name.as_str());

    for attribute_name in LABEL_ATTRIBUTES {
      let attribute = match get_element_attribute(node, attribute_name) {
        Some(attribute) => attribute,
        None => continue,
      };

      let location = attribute.location;

      if NAME_RESTRICTED_ELEMENTS.contains(&tag_name.as_str()) || (is_name_prohibited && matches!(role, RoleToken::Missing)) {
        self.add_offense(
          format!(
            "The `{}` attribute must not be used on the `<{}>` element. Assistive technologies do not reliably support naming on this element. Use visible text content instead, or wrap the content in an element that supports naming.",
            attribute_name, tag_name
          ),
          location.required(),
        );

        continue;
      }

      if !GENERIC_ELEMENTS.contains(&tag_name.as_str()) && !is_name_prohibited {
        continue;
      }

      let role = match role {
        RoleToken::Missing => {
          self.add_offense(
            format!(
              "The `{}` attribute on `<{}>` requires a permitted ARIA `role`. Add a valid `role` attribute (e.g. `role=\"region\"`, `role=\"group\"`, or `role=\"img\"`), or use an interactive element like `<button>` or `<a>` instead.",
              attribute_name, tag_name
            ),
            location.required(),
          );

          continue;
        }
        RoleToken::Dynamic => continue,
        RoleToken::Named(ref role) => role,
      };

      if ROLES_WHICH_CANNOT_BE_NAMED.contains(&role.as_str()) {
        self.add_offense(
          format!(
            "The `{}` attribute on `<{}>` is not allowed with ARIA role `{}` because that role cannot be named. Change the `role` to one that supports naming, or remove the `{}` attribute.",
            attribute_name, tag_name, role, attribute_name
          ),
          location.required(),
        );
      }
    }
  }
}

impl Visitor for NoAriaLabelMisuseVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.check_element(node);
    self.walk_html_element_node(node);
  }
}
