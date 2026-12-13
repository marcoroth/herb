use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::INTERACTIVE_ELEMENTS;
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{get_element_static_attribute_value, get_tag_local_name};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, HTMLElementNode};
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct A11yNestedInteractiveElementsRule;

struct NestedInteractiveElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl NestedInteractiveElementsVisitor {
  fn find_interactive_ancestor(&self, child_tag_name: &str) -> Option<String> {
    for ancestor in self.element_stack.ancestors() {
      if !INTERACTIVE_ELEMENTS.contains(&ancestor) {
        continue;
      }

      if ancestor == "summary" && child_tag_name == "a" {
        continue;
      }

      return Some(ancestor.to_string());
    }

    None
  }

  fn check_rendered_interactive_ancestor(&mut self, tag_name: &str, node: &HTMLElementNode) {
    let candidates: Vec<&str> = INTERACTIVE_ELEMENTS
      .iter()
      .copied()
      .filter(|tag| !(*tag == "summary" && tag_name == "a"))
      .collect();

    let verdict = self.scope.is_rendered_inside_element(&self.element_stack, &candidates);

    if verdict != AncestorVerdict::Always && verdict != AncestorVerdict::Mixed {
      return;
    }

    let caller = match self.scope.closest_rendered_element(&self.element_stack, &candidates) {
      Some(caller) => caller,
      None => return,
    };

    let reach = if verdict == AncestorVerdict::Always {
      format!("Every call site renders this file inside a `<{}>`.", caller)
    } else {
      format!("At least one call site renders this file inside a `<{}>`.", caller)
    };

    let chain = if verdict == AncestorVerdict::Mixed {
      self.scope.rendered_chain_inside(&self.element_stack, &candidates)
    } else {
      self.scope.first_chain(&self.element_stack)
    };

    self.offenses.push(
      UnboundOffense::new(
        self.rule_name,
        format!(
          "Found `<{}>` nested inside of `<{}>`. {} Nesting interactive elements produces invalid HTML, and assistive technologies, such as screen readers, might ignore or respond unexpectedly to such nested controls.",
          tag_name, caller, reach
        ),
        node.location.required(),
      )
      .with_chain(chain),
    );
  }
}

impl Visitor for NestedInteractiveElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    let is_hidden_input = tag_name.as_deref() == Some("input") && get_element_static_attribute_value(node, "type").as_deref() == Some("hidden");

    if let Some(ref tag_name) = tag_name {
      if INTERACTIVE_ELEMENTS.contains(&tag_name.as_str()) && !is_hidden_input {
        if let Some(ancestor) = self.find_interactive_ancestor(tag_name) {
          self.offenses.push(UnboundOffense::new(
            self.rule_name,
            format!(
              "Found `<{}>` nested inside of `<{}>`. Nesting interactive elements produces invalid HTML, and assistive technologies, such as screen readers, might ignore or respond unexpectedly to such nested controls.",
              tag_name, ancestor
            ),
            node.location.required(),
          ));
        } else {
          self.check_rendered_interactive_ancestor(tag_name, node);
        }
      }
    }

    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

impl Rule for A11yNestedInteractiveElementsRule {
  fn name(&self) -> &'static str {
    "a11y-nested-interactive-elements"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.10.2")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn default_enabled(&self) -> bool {
    false
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for A11yNestedInteractiveElementsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NestedInteractiveElementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
