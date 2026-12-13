use std::collections::HashMap;

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::derived_state::{classify_derived_default, mentions_any_state, parse_state_signature, DerivedDefault, SignatureProblem};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateValidDeclarationRule;

#[derive(Default)]
struct StrictLocalsCollector {
  locals: Vec<String>,
}

impl Visitor for StrictLocalsCollector {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    for parameter in &node.locals {
      if let AnyNode::RubyParameterNode(parameter) = parameter {
        if let Some(name) = parameter.name.as_ref() {
          if !name.value.is_empty() {
            self.locals.push(name.value.clone());
          }
        }
      }
    }

    self.walk_erb_strict_locals_node(node);
  }
}

struct StateValidDeclarationVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  locals: Vec<String>,
  scopes: Vec<Vec<String>>,
  item_names: Vec<String>,
}

impl StateValidDeclarationVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  /// The declarations already seen in enclosing and current scopes, keyed to
  /// their kind, which is what a derived default may read.
  fn declared_before(&self, seen: &[(String, String)]) -> HashMap<String, String> {
    seen.iter().cloned().collect()
  }

  fn check_directive(&mut self, node: &HerbStateDirectiveNode) {
    let signature_token = match node.signature.as_ref() {
      Some(signature) => signature,
      None => return,
    };

    let signature = signature_token.value.clone();
    let signature_location = signature_token.location.required();

    let parsed = match parse_state_signature(&signature) {
      Ok(parsed) => parsed,

      Err(SignatureProblem::Unparseable) => {
        self.add_offense(
          format!("`herb:state {signature}` does not parse. Declare states as keyword parameters with defaults, like `(pending: false)`."),
          signature_location,
        );

        return;
      }

      Err(SignatureProblem::NotKeywords) => {
        self.add_offense(
          format!("`herb:state {signature}` must declare keyword parameters with defaults, like `(pending: false)`."),
          signature_location,
        );

        return;
      }
    };

    let mut seen_in_directive: Vec<(String, String)> = Vec::new();

    let later_names: Vec<String> = parsed.iter().map(|declaration| declaration.name.clone()).collect();

    let kinds = self.kinds_by_name(node);

    for (index, parsed_declaration) in parsed.iter().enumerate() {
      let name = parsed_declaration.name.clone();
      let default_source = parsed_declaration.default_source.clone();

      let name_location = self.name_location(&signature_location, &signature, &name, index);
      let default_location = self.default_location(&signature_location, &signature, &default_source, &name_location);

      let kind = kinds
        .get(&name)
        .cloned()
        .unwrap_or_else(|| crate::utils::state_kinds::classify_default(&default_source).to_string());

      let declared = self.declared_before(&seen_in_directive);
      let classified = classify_derived_default(&default_source, &declared);

      if classified == DerivedDefault::Mixed {
        self.add_offense(
          format!(
            "The state `{name}` defaults to `{default_source}`, which mixes state reads with other Ruby. A derived state reads only other states and a seed reads none. Split the two apart, so `{name}` derives from states only."
          ),
          default_location.clone(),
        );

        continue;
      }

      // a derived state may only read states declared before it
      if classified == DerivedDefault::Seed && mentions_any_state(&default_source, &later_names[index + 1..].to_vec()) {
        self.add_offense(
          format!(
            "The state `{name}` reads a state that is declared after it. A derived state reads only states declared before it. Move `{name}` after the states it reads."
          ),
          default_location.clone(),
        );

        continue;
      }

      let is_derived = matches!(classified, DerivedDefault::Derived { .. });

      if self.check_kind(&kind, &name, &default_source, &name_location, &default_location, is_derived) {
        continue;
      }

      if self.locals.contains(&name) {
        self.add_offense(
          format!(
            "`{name}` is both a strict local and a state. A local comes from the caller and a state is owned by the client, so the name has two owners. Rename one of the two."
          ),
          name_location,
        );

        continue;
      }

      let in_current_scope = self.scopes.last().is_some_and(|scope| scope.contains(&name));

      if in_current_scope {
        self.add_offense(
          format!("The state `{name}` is declared twice in the same scope. Remove one of the two declarations."),
          name_location,
        );

        continue;
      }

      let is_region = self.scopes.len() == 1;

      let shadowed = if is_region {
        self.item_names.contains(&name)
      } else {
        self.scopes[..self.scopes.len() - 1].iter().any(|enclosing| enclosing.contains(&name))
      };

      if shadowed {
        self.add_offense(
          format!(
            "The state `{name}` is declared in both an item and its region, so a later read could mean either one. Give them different names, like `item_{name}` for the one inside the loop."
          ),
          name_location,
        );

        continue;
      }

      if let Some(scope) = self.scopes.last_mut() {
        scope.push(name.clone());
      }

      seen_in_directive.push((name, kind));
    }
  }

  /// The kinds the parser classified, keyed by state name, so a kind the
  /// signature text alone cannot tell apart stays authoritative.
  fn kinds_by_name(&self, node: &HerbStateDirectiveNode) -> HashMap<String, String> {
    node
      .states
      .iter()
      .filter_map(|state| match state {
        AnyNode::HerbStateDeclarationNode(declaration) => declaration.name.as_ref().map(|name| (name.value.clone(), declaration.kind.clone())),
        _ => None,
      })
      .collect()
  }

  /// Location of a declaration's name inside the signature, counting repeats so
  /// a duplicate points at its own occurrence.
  fn name_location(&self, signature_location: &herb::Location, signature: &str, name: &str, occurrence: usize) -> herb::Location {
    let mut searched = 0;

    for _ in 0..=occurrence {
      match signature[searched..].find(name) {
        Some(index) => searched += index + if searched == 0 { 0 } else { 0 },
        None => break,
      }

      if searched + name.len() <= signature.len() {
        searched += name.len();
      }
    }

    let start = searched.saturating_sub(name.len());

    self.offset_location(signature_location, signature, start, name.chars().count())
  }

  fn default_location(&self, signature_location: &herb::Location, signature: &str, default_source: &str, fallback: &herb::Location) -> herb::Location {
    if default_source.is_empty() {
      return fallback.clone();
    }

    match signature.find(default_source) {
      Some(start) => self.offset_location(signature_location, signature, start, default_source.chars().count().max(1)),
      None => fallback.clone(),
    }
  }

  /// Shifts a location by a byte offset into the signature text.
  fn offset_location(&self, signature_location: &herb::Location, signature: &str, start: usize, length: usize) -> herb::Location {
    let prefix_columns = signature[..start].chars().count() as u32;
    let column = signature_location.start.column + prefix_columns;

    herb::Location::from(signature_location.start.line, column, signature_location.start.line, column + length as u32)
  }

  /// Reports the kinds a state default may not have. Returns whether it did.
  fn check_kind(
    &mut self,
    kind: &str,
    name: &str,
    default_source: &str,
    name_location: &herb::Location,
    default_location: &herb::Location,
    is_derived: bool,
  ) -> bool {
    match kind {
      "missing" => {
        self.add_offense(
          format!(
            "The state `{name}` has no default. The server renders a value for every state, so there is nothing to render or to seed the client with. Give it a default, like `{name}: false`."
          ),
          name_location.clone(),
        );

        true
      }

      "float" => {
        self.add_offense(
          format!(
            "The state `{name}` has a Float default. Ruby and JavaScript disagree on how to print a float, so the server and the client would render different text. Declare it as an Integer or a String instead."
          ),
          default_location.clone(),
        );

        true
      }

      "array" => {
        self.add_offense(
          format!(
            "The state `{name}` has an Array default. A list on the page is a collection of items, not one state holding many values. Declare an item-scoped state inside the loop instead, like `{name}: false`."
          ),
          default_location.clone(),
        );

        true
      }

      "hash" => {
        self.add_offense(
          format!("The state `{name}` has a Hash default. Declare each leaf as its own state, like `{name}_title: \"\"`."),
          default_location.clone(),
        );

        true
      }

      "bare" if !is_derived => {
        let reads_enclosing = self.scopes[..self.scopes.len().saturating_sub(1)]
          .iter()
          .any(|enclosing| enclosing.iter().any(|state| state == default_source));

        if reads_enclosing {
          self.add_offense(
            format!(
              "The state `{name}` reads `{default_source}` from an enclosing scope. A derived state reads only states from its own signature. Declare `{name}` beside the states it reads."
            ),
            default_location.clone(),
          );

          return true;
        }

        if !self.locals.iter().any(|local| local == default_source) {
          self.add_offense(
            format!(
              "The state `{name}` defaults to `{default_source}`, which is not a declared strict local. Declare it, like `<%# locals: ({default_source}: false) %>`, or use a literal default. A bare name a caller never passed raises a `NameError` at render."
            ),
            default_location.clone(),
          );

          return true;
        }

        false
      }

      _ => false,
    }
  }
}

impl Visitor for StateValidDeclarationVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.scopes.push(Vec::new());

    self.walk_erb_block_node(node);

    if let Some(finished) = self.scopes.pop() {
      for name in finished {
        if !self.item_names.contains(&name) {
          self.item_names.push(name);
        }
      }
    }
  }

  fn visit_herb_state_directive_node(&mut self, node: &HerbStateDirectiveNode) {
    self.check_directive(node);
    self.walk_herb_state_directive_node(node);
  }
}

impl Rule for HerbStateValidDeclarationRule {
  fn name(&self) -> &'static str {
    "herb-state-valid-declaration"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn consumes_parser_errors(&self) -> bool {
    true
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      herb_directives: true,
      strict_locals: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateValidDeclarationRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut locals = StrictLocalsCollector::default();

    locals.visit_document_node(&result.value);

    let mut visitor = StateValidDeclarationVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      locals: locals.locals,
      scopes: vec![Vec::new()],
      item_names: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
