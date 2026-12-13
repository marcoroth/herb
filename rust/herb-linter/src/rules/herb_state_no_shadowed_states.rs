use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::location_from_offset;
use crate::utils::state_scopes::StateScopeMap;

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateNoShadowedStatesRule;

struct NoShadowedStatesVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: Vec<String>,
}

impl NoShadowedStatesVisitor {
  fn check_bindings(&mut self, bindings: Vec<(String, herb::Location)>) {
    for (name, location) in bindings {
      if !self.states.contains(&name) {
        continue;
      }

      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!("Block argument `{name}` shadows the state `{name}`, so reads inside this block reach the argument and never the state. Rename the argument."),
        location,
      ));
    }
  }

  fn bindings_from_parameters(parameters: &[AnyNode]) -> Vec<(String, herb::Location)> {
    parameters
      .iter()
      .filter_map(|parameter| match parameter {
        AnyNode::RubyParameterNode(parameter) => parameter
          .name
          .as_ref()
          .filter(|name| !name.value.is_empty())
          .map(|name| (name.value.clone(), parameter.location.required())),

        _ => None,
      })
      .collect()
  }

  /// The loop variables of an `<% for %>` node, which bind like block
  /// arguments.
  fn bindings_from_for_loop(node: &ERBForNode) -> Vec<(String, herb::Location)> {
    let source = match node.source.as_ref() {
      Some(source) => source.to_string(),
      None => return Vec::new(),
    };

    let prism_node = match node.prism() {
      Some(prism_node) if prism_node.is("ForNode") => prism_node,
      _ => return Vec::new(),
    };

    let index = match prism_node.field_one("index") {
      Some(index) => index,
      None => return Vec::new(),
    };

    let targets: Vec<&herb::prism::PrismNode> = if index.is("MultiTargetNode") {
      index.field("lefts").iter().collect()
    } else {
      vec![index]
    };

    targets
      .into_iter()
      .filter_map(|target| {
        let name = target.name.clone()?;

        let (start, end) = target.field_location("name_loc").unwrap_or((target.start_offset, target.end_offset));

        Some((name, location_from_offset(&source, start, end)))
      })
      .collect()
  }
}

impl Visitor for NoShadowedStatesVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let bindings = Self::bindings_from_parameters(&node.block_arguments);

    self.check_bindings(bindings);
    self.walk_erb_block_node(node);
  }

  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    let bindings = Self::bindings_from_parameters(&node.block_arguments);

    self.check_bindings(bindings);
    self.walk_erb_render_node(node);
  }

  fn visit_erb_for_node(&mut self, node: &ERBForNode) {
    let bindings = Self::bindings_from_for_loop(node);

    self.check_bindings(bindings);
    self.walk_erb_for_node(node);
  }
}

impl Rule for HerbStateNoShadowedStatesRule {
  fn name(&self) -> &'static str {
    "herb-state-no-shadowed-states"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_nodes: true,
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateNoShadowedStatesRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value).all_names();

    if states.is_empty() {
      return Vec::new();
    }

    let mut visitor = NoShadowedStatesVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
