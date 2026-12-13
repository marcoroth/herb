use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};

use herb::nodes::ERBStrictLocalsNode;
use herb::prism::PrismNode;
use herb::{Location, ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

const AMBIGUOUS_HELPERS: &[&str] = &[
  "button",
  "cache",
  "caching?",
  "capture",
  "checkbox",
  "concat",
  "controller",
  "cookies",
  "cycle",
  "debug",
  "excerpt",
  "fields",
  "flash",
  "headers",
  "highlight",
  "j",
  "l",
  "label",
  "localize",
  "logger",
  "logger?",
  "multipart",
  "object",
  "params",
  "pluralize",
  "provide",
  "raw",
  "render",
  "request",
  "response",
  "sanitize",
  "select",
  "session",
  "submit",
  "t",
  "tag",
  "textarea",
  "translate",
  "truncate",
  "uncacheable!",
];

const MISSING_OPTION: &str = "No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates.";
const SET_ACTION_VIEW: &str = "Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.";
const SET_ANY_FRAMEWORK: &str =
  "Set `framework` to one of `ruby`, `actionview`, `hanami`, or `sinatra` so Herb can tailor its assumptions, rules, and optimizations to your framework.";

pub struct HerbConfigFrameworkOptionRule;

fn is_action_view_helper_call(node: &PrismNode) -> bool {
  if node.receiver().is_some() {
    return false;
  }

  let name = match node.name.as_deref() {
    Some(name) => name,
    None => return false,
  };

  if AMBIGUOUS_HELPERS.contains(&name) {
    return false;
  }

  herb::action_view_helpers::helper_exists(name)
}

fn find_helper_call(node: &PrismNode) -> Option<&PrismNode> {
  if node.is("CallNode") && is_action_view_helper_call(node) {
    return Some(node);
  }

  node.children.iter().find_map(find_helper_call)
}

#[derive(Default)]
struct StrictLocalsCollector {
  has_declaration: bool,
}

impl Visitor for StrictLocalsCollector {
  fn visit_erb_strict_locals_node(&mut self, node: &ERBStrictLocalsNode) {
    self.has_declaration = true;

    self.walk_erb_strict_locals_node(node);
  }
}

impl Rule for HerbConfigFrameworkOptionRule {
  fn name(&self) -> &'static str {
    "herb-config-framework-option"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn reports_once_per_run(&self) -> bool {
    true
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Info)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbConfigFrameworkOptionRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    if context.framework.is_some() {
      return Vec::new();
    }

    let mut strict_locals = StrictLocalsCollector::default();

    strict_locals.visit_document_node(&result.value);

    let message = if strict_locals.has_declaration {
      format!("{MISSING_OPTION} This template declares strict locals, which only Action View reads, so this project looks like `actionview`. {SET_ACTION_VIEW}")
    } else {
      let helper_name = result.value.prism().and_then(find_helper_call).and_then(|node| node.name.clone());

      match helper_name {
        Some(name) => {
          format!("{MISSING_OPTION} `{name}` is an Action View helper, so this project looks like `actionview`. {SET_ACTION_VIEW}")
        }

        None => format!("{MISSING_OPTION} {SET_ANY_FRAMEWORK}"),
      }
    };

    let source = result.value.source.as_deref().unwrap_or("");
    let first_line = source.split('\n').next().unwrap_or("");

    let location = Location::from(1, 0, 1, first_line.chars().count() as u32);

    vec![UnboundOffense::new(self.name(), message, location)]
  }
}
