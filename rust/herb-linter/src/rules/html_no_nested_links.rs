use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{get_open_tag, get_tag_local_name, get_tag_name_from_open_tag, tag_name_location};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, HTMLElementNode, HTMLOpenTagNode};
use herb::Location;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct HTMLNoNestedLinksRule;

fn element_location(node: &HTMLElementNode) -> Location {
  get_open_tag(node)
    .and_then(|open_tag| open_tag.tag_name.as_ref())
    .map(|token| token.location.required())
    .unwrap_or_else(|| node.location.required())
}

struct NestedLinksVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  link_depth: usize,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl NestedLinksVisitor {
  fn check_nested_link(&mut self, location: Location) -> bool {
    if self.link_depth > 0 {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        "Nested `<a>` elements are not allowed. Links cannot contain other links.",
        location,
      ));

      return true;
    }

    match self.scope.is_rendered_inside_element(&self.element_stack, &["a"]) {
      AncestorVerdict::Always => {
        let chain = self.scope.first_chain(&self.element_stack);

        self.offenses.push(
          UnboundOffense::new(
            self.rule_name,
            "Nested `<a>` elements are not allowed. Every call site renders this file inside an `<a>` element.",
            location,
          )
          .with_chain(chain),
        );

        true
      }
      AncestorVerdict::Mixed => {
        let chain = self.scope.rendered_chain_inside(&self.element_stack, &["a"]);

        self.offenses.push(
          UnboundOffense::new(
            self.rule_name,
            "Nested `<a>` elements are not allowed. At least one call site renders this file inside an `<a>` element.",
            location,
          )
          .with_chain(chain),
        );

        true
      }
      AncestorVerdict::Never | AncestorVerdict::Unknown => false,
    }
  }
}

impl Visitor for NestedLinksVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if tag_name.as_deref() != Some("a") {
      self.element_stack.push_optional(tag_name);
      self.walk_html_element_node(node);
      self.element_stack.pop();
      return;
    }

    self.check_nested_link(element_location(node));

    self.link_depth += 1;
    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
    self.link_depth -= 1;
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    let tag_name = get_tag_name_from_open_tag(node).map(|name| name.to_lowercase());

    if tag_name.as_deref() == Some("a") && node.is_void {
      self.check_nested_link(tag_name_location(node));
    }

    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

impl Rule for HTMLNoNestedLinksRule {
  fn name(&self) -> &'static str {
    "html-no-nested-links"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.4.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HTMLNoNestedLinksRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NestedLinksVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      link_depth: 0,
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
