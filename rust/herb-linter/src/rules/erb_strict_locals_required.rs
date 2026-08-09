use std::collections::HashSet;

use crate::autofix::literal_node;
use crate::offense::{Offense, UnboundOffense};
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::file_utils::is_partial_file;

use herb::action_view_partial_callers::{strict_locals_declaration, InferredSignature};
use herb::action_view_partial_index::StrictLocal;
use herb::nodes::{AnyNode, DocumentNode, ERBStrictLocalsNode};
use herb::ruby_reference_collector::{is_probable_local, RubyReferenceCollector};
use herb::{Location, ParseResult, Position, Visitor};
use herb_config::{Severity, SeverityConfig};

const LOCAL_ASSIGNS: &str = "local_assigns";

pub struct ERBStrictLocalsRequiredRule;

#[derive(Default)]
struct StrictLocalsFinder {
  found: bool,
}

impl Visitor for StrictLocalsFinder {
  fn visit_erb_strict_locals_node(&mut self, _node: &ERBStrictLocalsNode) {
    self.found = true;
  }
}

#[derive(Default)]
struct BodyLocals {
  names: Vec<String>,
  uses_local_assigns: bool,
}

fn locals_used_in_body(document: &DocumentNode) -> BodyLocals {
  let program = match document.prism() {
    Some(program) => program,
    None => return BodyLocals::default(),
  };

  let mut collector = RubyReferenceCollector::default();

  collector.visit(program);

  let bound: HashSet<&str> = collector.local_bindings.iter().map(|binding| binding.name.as_str()).collect();
  let mut names: Vec<String> = Vec::new();
  let mut uses_local_assigns = false;

  for call in &collector.bare_calls {
    if call.name == LOCAL_ASSIGNS {
      uses_local_assigns = true;

      continue;
    }

    if bound.contains(call.name.as_str()) {
      continue;
    }

    if !is_probable_local(&call.name) {
      continue;
    }

    if names.contains(&call.name) {
      continue;
    }

    names.push(call.name.clone());
  }

  BodyLocals { names, uses_local_assigns }
}

fn merge_locals(from_call_sites: Vec<StrictLocal>, from_body: &[String]) -> Vec<StrictLocal> {
  let mut locals = from_call_sites;

  for name in from_body {
    if locals.iter().any(|local| &local.name == name) {
      continue;
    }

    locals.push(StrictLocal {
      name: name.clone(),
      required: false,
    });
  }

  locals.sort_by(|left, right| left.name.cmp(&right.name));

  locals
}

fn signature_for(context: &LintContext) -> Option<InferredSignature> {
  let callers = context.partial_callers.as_ref()?;
  let file_name = context.file_name.as_deref()?;

  let signature = callers.infer_signature(file_name);

  if signature.call_site_count > 0 {
    Some(signature)
  } else {
    None
  }
}

fn declaration_for(document: &DocumentNode, context: &LintContext) -> String {
  let body = locals_used_in_body(document);
  let signature = signature_for(context);

  let locals = merge_locals(signature.as_ref().map(|signature| signature.locals.clone()).unwrap_or_default(), &body.names);
  let call_site_count = signature.as_ref().map(|signature| signature.call_site_count).unwrap_or(0);
  let keyword_rest = signature.as_ref().map(|signature| signature.keyword_rest).unwrap_or(true) || body.uses_local_assigns;

  strict_locals_declaration(&InferredSignature {
    locals,
    call_site_count,
    keyword_rest,
  })
}

impl Rule for ERBStrictLocalsRequiredRule {
  fn name(&self) -> &'static str {
    "erb-strict-locals-required"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.8.8")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn default_enabled(&self) -> bool {
    false
  }

  fn has_autofix(&self) -> bool {
    true
  }

  fn unsafe_autocorrectable(&self) -> bool {
    true
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBStrictLocalsRequiredRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    if !context.file_name.as_deref().map(is_partial_file).unwrap_or(false) {
      return Vec::new();
    }

    let mut finder = StrictLocalsFinder::default();

    finder.visit_document_node(&result.value);

    if finder.found {
      return Vec::new();
    }

    let end = result
      .value
      .children
      .first()
      .map(|child| child.location().end.clone())
      .unwrap_or_else(|| Position::new(0, 0));

    vec![UnboundOffense::new(
      self.name(),
      "Partial is missing a strict locals declaration. Add `<%# locals: (...) %>` at the top of the file.",
      Location::new(Position::new(1, 0), end),
    )
    .unsafe_fix()]
  }

  fn autofix(&self, _offense: &Offense, document: &mut DocumentNode, context: &LintContext) -> bool {
    let declaration = match herb::parse_with_options(&context.source, &self.parser_options()) {
      Ok(result) => declaration_for(&result.value, context),
      Err(_) => return false,
    };

    document
      .children
      .insert(0, AnyNode::LiteralNode(Box::new(literal_node(&format!("{declaration}\n\n")))));

    true
  }
}
