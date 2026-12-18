use crate::autofix::{for_each_attribute_mut, location_matches};
use crate::location::RequiredLocation;
use crate::offense::{Offense, UnboundOffense};
use crate::rule::LintContext;
use crate::utils::tag_utils::{
  get_attribute_name, get_attributes, get_static_attribute_value, has_attribute_value, has_dynamic_attribute_value, print_attribute,
};

use herb::nodes::{AnyNode, DocumentNode, ERBOpenTagNode, HTMLAttributeNode, HTMLOpenTagNode};
use herb::Visitor;

rule_visitor!(TurboPermanentNoMisleadingValueVisitor);
define_parser_rule!(
  TurboPermanentNoMisleadingValueRule,
  "turbo-permanent-no-misleading-value",
  Error,
  TurboPermanentNoMisleadingValueVisitor,
  parser_options: { action_view_helpers: true },
  autocorrectable: true,
  autofix: autofix,
  introduced_in: "0.11.0"
);

const FALSE_LIKE_VALUES: [&str; 4] = ["false", "0", "no", "off"];

/// Mirrors `/^[+-]?0[bodx]?[0_]*$/i`, the integer literals Ruby renders as `0`.
fn is_zero_integer_literal_text(value: &str) -> bool {
  let rest = value.strip_prefix(['+', '-']).unwrap_or(value);

  let Some(rest) = rest.strip_prefix('0') else {
    return false;
  };

  let rest = match rest.chars().next() {
    Some(prefix) if matches!(prefix.to_ascii_lowercase(), 'b' | 'o' | 'd' | 'x') => &rest[prefix.len_utf8()..],
    _ => rest,
  };

  rest.chars().all(|character| character == '0' || character == '_')
}

impl TurboPermanentNoMisleadingValueVisitor {
  fn check_attribute(&mut self, attribute: &HTMLAttributeNode, in_tag_helper: bool) {
    if get_attribute_name(attribute).as_deref() != Some("data-turbo-permanent") {
      return;
    }

    if !has_attribute_value(attribute) {
      return;
    }

    let value_node = match attribute.value.as_ref() {
      Some(value) => value,
      None => return,
    };

    let value = get_static_attribute_value(attribute).unwrap_or_default().trim().to_lowercase();
    let value_location = value_node.location.required();

    if in_tag_helper {
      self.check_tag_helper_value(&value, attribute, value_location);
    } else {
      self.check_html_value(&value, attribute, value_location);
    }
  }

  fn check_html_value(&mut self, value: &str, attribute: &HTMLAttributeNode, value_location: herb::Location) {
    let explanation = if value == "true" {
      "is redundant, because Turbo only checks whether the attribute is present."
    } else {
      "still makes the element permanent, because Turbo only checks whether the attribute is present."
    };

    self.add_offense(
      format!(
        "Attribute `data-turbo-permanent` should not have a value. `{}` {} Use `data-turbo-permanent` instead.",
        print_attribute(attribute),
        explanation
      ),
      value_location,
    );
  }

  fn check_tag_helper_value(&mut self, value: &str, attribute: &HTMLAttributeNode, value_location: herb::Location) {
    if !FALSE_LIKE_VALUES.contains(&value) && !Self::is_zero_integer_literal(value, attribute) {
      return;
    }

    self.offenses.push(
      UnboundOffense::new(
        self.rule_name,
        format!(
          "Attribute `data-turbo-permanent` has a misleading value. `{}` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass `true` to keep the element permanent, or `nil` to omit the attribute.",
          print_attribute(attribute)
        ),
        value_location,
      )
      .not_autofixable(),
    );
  }

  /// An unquoted value is written as Ruby, so a zero integer literal renders as
  /// `0` even though the source does not read as off.
  fn is_zero_integer_literal(value: &str, attribute: &HTMLAttributeNode) -> bool {
    let Some(value_node) = attribute.value.as_ref() else {
      return false;
    };

    if value_node.open_quote.is_some() {
      return false;
    }

    let location = value_node.location.required();
    let spans_only_the_value =
      location.start.line == location.end.line && location.end.column.saturating_sub(location.start.column) as usize == value.chars().count();

    spans_only_the_value && is_zero_integer_literal_text(value)
  }
}

impl Visitor for TurboPermanentNoMisleadingValueVisitor {
  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    for attribute in get_attributes(node) {
      self.check_attribute(attribute, false);
    }

    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    for child in &node.children {
      if let AnyNode::HTMLAttributeNode(attribute) = child {
        if !has_dynamic_attribute_value(attribute) {
          self.check_attribute(attribute, true);
        }
      }
    }

    self.walk_erb_open_tag_node(node);
  }
}

fn autofix(offense: &Offense, document: &mut DocumentNode, _context: &LintContext) -> bool {
  let mut fixed = false;

  for_each_attribute_mut(document, &mut |attribute| {
    let matches = attribute
      .value
      .as_ref()
      .map(|value| location_matches(value.location.required_ref(), offense))
      .unwrap_or(false);

    if !matches {
      return;
    }

    attribute.equals = None;
    attribute.value = None;
    fixed = true;
  });

  fixed
}
