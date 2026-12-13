use std::sync::Arc;

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::state_kinds::{classify_default, state_kind_article};

use herb::action_view_partial_index::{PartialDeclaration, PartialIndex, StrictLocal};
use herb::nodes::{AnyNode, ERBRenderNode, RubyRenderLocalNode};
use herb::{ParseResult, Visitor};
use herb_config::{Framework, Severity, SeverityConfig};

const CHECKED_KINDS: &[&str] = &["boolean", "integer", "string", "symbol"];

pub struct ActionViewNoMistypedLocalsRule;

struct NoMistypedLocalsVisitor<'rule> {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  source_file: Option<String>,
  partials: &'rule Arc<PartialIndex>,
}

impl NoMistypedLocalsVisitor<'_> {
  fn check_render(&mut self, node: &ERBRenderNode) {
    let keywords = match node.keywords.as_ref() {
      Some(keywords) => keywords,
      None => return,
    };

    let partial_name = match keywords.partial.as_ref() {
      Some(partial) if !partial.value.is_empty() => partial.value.clone(),
      _ => return,
    };

    let declaration = match self.partials.lookup(&partial_name, self.source_file.as_deref()) {
      Some(declaration) if declaration.has_declaration => declaration.clone(),
      _ => return,
    };

    for local in provided_locals(node) {
      let name = match local.name.as_ref() {
        Some(name) => name.value.clone(),
        None => continue,
      };

      let declared = match declaration.locals.iter().find(|candidate| candidate.name == name) {
        Some(declared) => declared.clone(),
        None => continue,
      };

      self.check_local(local, &declared, &partial_name, &declaration);
    }
  }

  fn check_local(&mut self, local: &RubyRenderLocalNode, declared: &StrictLocal, partial_name: &str, _declaration: &PartialDeclaration) {
    let default_source = match declared.default_source.as_ref() {
      Some(default_source) => default_source,
      None => return,
    };

    let declared_kind = classify_default(default_source.trim());

    if !CHECKED_KINDS.contains(&declared_kind) {
      return;
    }

    let argument = match local.value.as_ref() {
      Some(value) if !value.content.trim().is_empty() => value.content.trim().to_string(),
      _ => return,
    };

    let argument_kind = classify_default(&argument);

    if !CHECKED_KINDS.contains(&argument_kind) && argument_kind != "nil" {
      return;
    }

    if argument_kind == declared_kind || argument_kind == "nil" {
      return;
    }

    let name_token = match local.name.as_ref() {
      Some(name) => name,
      None => return,
    };

    let message = format!(
      "`{}: {argument}` passes {} where the partial `{partial_name}` declares {} default (`{}: {default_source}`). Pass {}, or change the partial's default, since its reads of `{}` expect one.",
      name_token.value,
      state_kind_article(argument_kind),
      state_kind_article(declared_kind),
      declared.name,
      state_kind_article(declared_kind),
      declared.name
    );

    self.offenses.push(UnboundOffense::new(self.rule_name, message, name_token.location.required()));
  }
}

fn provided_locals(node: &ERBRenderNode) -> Vec<&RubyRenderLocalNode> {
  let keywords = match node.keywords.as_ref() {
    Some(keywords) => keywords,
    None => return Vec::new(),
  };

  keywords
    .locals
    .iter()
    .filter_map(|local| match local {
      AnyNode::RubyRenderLocalNode(local) if local.name.as_ref().is_some_and(|name| !name.value.is_empty()) => Some(local.as_ref()),
      _ => None,
    })
    .collect()
}

impl Visitor for NoMistypedLocalsVisitor<'_> {
  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    self.check_render(node);
    self.walk_erb_render_node(node);
  }
}

impl Rule for ActionViewNoMistypedLocalsRule {
  fn name(&self) -> &'static str {
    "actionview-no-mistyped-locals"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn frameworks(&self) -> Option<&'static [Framework]> {
    Some(&[Framework::ActionView])
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      render_nodes: true,
      prism_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewNoMistypedLocalsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let partials = match context.partials.as_ref() {
      Some(partials) => partials,
      None => return Vec::new(),
    };

    let mut visitor = NoMistypedLocalsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      source_file: context.file_name.clone(),
      partials,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
