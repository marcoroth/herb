use std::collections::HashSet;

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::{get_open_tag, get_tag_local_name, is_erb_output_node};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::nodes::{ERBBlockNode, ERBContentNode, HTMLElementNode};
use herb::prism::PrismNode;
use herb::Location;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

pub struct HTMLNoNestedFormsRule;

impl Rule for HTMLNoNestedFormsRule {
  fn name(&self) -> &'static str {
    "html-no-nested-forms"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      prism_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

fn form_helper_names() -> HashSet<&'static str> {
  let mut names = HashSet::new();

  for entry in herb::action_view_helpers::helpers_for_tag("form") {
    if entry.supported {
      continue;
    }

    names.insert(entry.name);
    names.extend(entry.aliases.iter().copied());
  }

  names
}

fn element_location(node: &HTMLElementNode) -> Location {
  get_open_tag(node)
    .and_then(|open_tag| open_tag.tag_name.as_ref())
    .map(|token| token.location.required())
    .unwrap_or_else(|| node.location.required())
}

struct NestedFormVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  form_depth: usize,
  form_helpers: HashSet<&'static str>,
  element_stack: ElementStack,
  scope: RenderedScope,
}

impl NestedFormVisitor {
  fn add_offense(&mut self, message: impl Into<String>, location: Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn form_helper_name(&self, prism_node: Option<&PrismNode>) -> Option<&'static str> {
    self.form_helper_name_ignoring(prism_node, None)
  }

  /// The ERB block's own `BlockNode` is skipped, so a form helper written inside
  /// the block body is not read as the outer call being one.
  fn form_helper_name_ignoring(&self, prism_node: Option<&PrismNode>, ignored_block: Option<(usize, usize)>) -> Option<&'static str> {
    let prism_node = prism_node?;
    let mut found = None;

    walk_prism(prism_node, &mut |node| {
      if found.is_some() {
        return false;
      }

      if node.is("BlockNode") && ignored_block == Some((node.start_offset, node.end_offset)) {
        return false;
      }

      if node.is("CallNode") && node.receiver().is_none() {
        if let Some(name) = node.name.as_deref() {
          if let Some(helper) = self.form_helpers.get(name) {
            found = Some(*helper);
            return false;
          }
        }
      }

      true
    });

    found
  }

  fn check_nested_helper(&mut self, helper_name: &str, location: Location) {
    if self.form_depth > 0 {
      self.add_offense(
        format!("`{helper_name}` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`."),
        location,
      );

      return;
    }

    match self.scope.is_rendered_inside_element(&self.element_stack, &["form"]) {
      AncestorVerdict::Always => {
        let chain = self.scope.first_chain(&self.element_stack);

        self.offenses.push(
          UnboundOffense::new(
            self.rule_name,
            format!("`{helper_name}` renders its own `<form>` element and cannot be nested inside another `<form>`. Every call site renders this file inside a `<form>`."),
            location,
          )
          .with_chain(chain),
        );
      }
      AncestorVerdict::Mixed => {
        let chain = self.scope.rendered_chain_inside(&self.element_stack, &["form"]);

        self.offenses.push(
          UnboundOffense::new(
            self.rule_name,
            format!("`{helper_name}` renders its own `<form>` element and cannot be nested inside another `<form>`. At least one call site renders this file inside a `<form>`."),
            location,
          )
          .with_chain(chain),
        );
      }
      AncestorVerdict::Never | AncestorVerdict::Unknown => {}
    }
  }
}

impl Visitor for NestedFormVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if tag_name.as_deref() != Some("form") {
      self.element_stack.push_optional(tag_name);
      self.walk_html_element_node(node);
      self.element_stack.pop();
      return;
    }

    if self.form_depth > 0 {
      self.add_offense(
        "Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.",
        element_location(node),
      );
    } else {
      match self.scope.is_rendered_inside_element(&self.element_stack, &["form"]) {
        AncestorVerdict::Always => {
          let chain = self.scope.first_chain(&self.element_stack);

          self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              "Nested `<form>` elements are not allowed. Every call site renders this file inside a `<form>`, so associate its controls using the `form` attribute instead.",
              element_location(node),
            )
            .with_chain(chain),
          );
        }
        AncestorVerdict::Mixed => {
          let chain = self.scope.rendered_chain_inside(&self.element_stack, &["form"]);

          self.offenses.push(
            UnboundOffense::new(
              self.rule_name,
              "Nested `<form>` elements are not allowed. At least one call site renders this file inside a `<form>`.",
              element_location(node),
            )
            .with_chain(chain),
          );
        }
        AncestorVerdict::Never | AncestorVerdict::Unknown => {}
      }
    }

    self.form_depth += 1;
    self.element_stack.push_optional(tag_name);
    self.walk_html_element_node(node);
    self.element_stack.pop();
    self.form_depth -= 1;
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let helper_name = if is_erb_output_node_block(node) {
      let ignored_block = node
        .prism()
        .and_then(|prism| prism.field_one("block"))
        .filter(|block| block.is("BlockNode"))
        .map(|block| (block.start_offset, block.end_offset));

      self.form_helper_name_ignoring(node.prism(), ignored_block)
    } else {
      None
    };

    let helper_name = match helper_name {
      Some(name) => name,
      None => {
        let detached = self.scope.enter_block(node);
        self.walk_erb_block_node(node);
        self.scope.leave_block(detached);
        return;
      }
    };

    self.check_nested_helper(helper_name, node.location.required());

    self.form_depth += 1;
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
    self.form_depth -= 1;
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    if is_erb_output_node(node) {
      if let Some(helper_name) = self.form_helper_name(node.prism()) {
        self.check_nested_helper(helper_name, node.location.required());
      }
    }

    self.walk_erb_content_node(node);
  }
}

fn is_erb_output_node_block(node: &ERBBlockNode) -> bool {
  node
    .tag_opening
    .as_ref()
    .map(|token| token.value == "<%=" || token.value == "<%==")
    .unwrap_or(false)
}

impl ParserRule for HTMLNoNestedFormsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NestedFormVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      form_depth: 0,
      form_helpers: form_helper_names(),
      element_stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
