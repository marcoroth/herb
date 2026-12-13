use crate::autofix::{for_each_attribute_mut, location_matches};
use crate::location::RequiredLocation;
use crate::offense::Offense;
use crate::rule::LintContext;
use crate::rules::html_data::is_boolean_attribute;
use crate::utils::tag_utils::{get_attribute_name, get_attributes, print_attribute, print_attribute_name};
use herb::nodes::DocumentNode;

use herb::nodes::HTMLOpenTagNode;
use herb::Visitor;

pub struct HTMLBooleanAttributesNoValueRule;

struct BooleanAttributesNoValueVisitor {
  rule_name: &'static str,
  offenses: Vec<crate::offense::UnboundOffense>,
  states: crate::utils::state_scopes::StateScopeMap,
  scope_stack: Vec<Option<(usize, usize)>>,
}

impl BooleanAttributesNoValueVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(crate::offense::UnboundOffense::new(self.rule_name, message, location));
  }

  /// Whether the attribute's value is a single ERB output that reads declared
  /// `herb:state`, which the engine renders as the boolean attribute itself.
  fn binds_declared_state(&self, attribute: &herb::nodes::HTMLAttributeNode) -> bool {
    let names = self.states.names_in(&self.scope_stack);

    if names.is_empty() {
      return false;
    }

    let children = match attribute.value.as_ref() {
      Some(value) if value.children.len() == 1 => &value.children,
      _ => return false,
    };

    let expression = match &children[0] {
      herb::nodes::AnyNode::ERBContentNode(erb) if erb.tag_opening.as_ref().is_some_and(|token| token.value == "<%=" || token.value == "<%==") => {
        erb.content.as_ref().map(|token| token.value.trim().to_string()).unwrap_or_default()
      }

      _ => return false,
    };

    if let Some(name) = crate::utils::derived_state::bare_read_name(&expression) {
      return names.contains(&name);
    }

    // the engine accepts the whole condition grammar here, so this defers to the
    // same classifier the state rules use
    let declared: std::collections::HashMap<String, String> = names
      .iter()
      .filter_map(|candidate| {
        self
          .states
          .resolve(&self.scope_stack, candidate)
          .map(|declaration| (candidate.clone(), declaration.declared_kind().to_string()))
      })
      .collect();

    matches!(
      crate::utils::derived_state::classify_derived_default(&expression, &declared),
      crate::utils::derived_state::DerivedDefault::Derived { .. }
    )
  }
}

impl Visitor for BooleanAttributesNoValueVisitor {
  fn visit_erb_block_node(&mut self, node: &herb::nodes::ERBBlockNode) {
    self.scope_stack.push(crate::utils::state_scopes::block_scope(node));
    self.walk_erb_block_node(node);
    self.scope_stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    for attribute in get_attributes(node) {
      if let Some(attribute_name) = get_attribute_name(attribute) {
        if !is_boolean_attribute(&attribute_name) {
          continue;
        }

        if attribute.value.is_none() {
          continue;
        }

        if self.binds_declared_state(attribute) {
          continue;
        }

        let printed_name = print_attribute_name(attribute);
        let printed_attribute = print_attribute(attribute);

        self.add_offense(
          format!(
            "Boolean attribute `{}` should not have a value. Use `{}` instead of `{}`.",
            printed_name,
            attribute_name.to_lowercase(),
            printed_attribute
          ),
          attribute.value.as_ref().unwrap().location.required(),
        );
      }
    }

    self.walk_html_open_tag_node(node);
  }
}

impl crate::rule::Rule for HTMLBooleanAttributesNoValueRule {
  fn name(&self) -> &'static str {
    "html-boolean-attributes-no-value"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.4.0")
  }

  fn has_autofix(&self) -> bool {
    true
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn default_severity(&self) -> herb_config::SeverityConfig {
    herb_config::SeverityConfig::Severity(herb_config::Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl crate::rule::ParserRule for HTMLBooleanAttributesNoValueRule {
  fn check(&self, result: &herb::ParseResult, _context: &LintContext) -> Vec<crate::offense::UnboundOffense> {
    let mut visitor = BooleanAttributesNoValueVisitor {
      rule_name: <Self as crate::rule::Rule>::name(self),
      offenses: Vec::new(),
      states: crate::utils::state_scopes::StateScopeMap::collect(&result.value),
      scope_stack: vec![None],
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }

  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, context: &LintContext) -> bool {
    autofix(offense, document, context)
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

    if matches {
      attribute.equals = None;
      attribute.value = None;
      fixed = true;
    }
  });

  fixed
}
