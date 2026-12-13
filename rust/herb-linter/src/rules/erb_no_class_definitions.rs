use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::source_slice::location_from_offset;

use herb::ParseResult;
use herb_config::{Severity, SeverityConfig};

pub struct ERBNoClassDefinitionsRule;

impl Rule for ERBNoClassDefinitionsRule {
  fn name(&self) -> &'static str {
    "erb-no-class-definitions"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::PerMode {
      cli: Severity::Error,
      editor: Severity::Info,
    }
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ERBNoClassDefinitionsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = if context.source.is_empty() { &result.source } else { &context.source };

    if source.is_empty() {
      return Vec::new();
    }

    let program = match result.value.prism() {
      Some(program) => program,
      None => return Vec::new(),
    };

    let mut offenses = Vec::new();

    walk_prism(program, &mut |node| {
      if node.is("ClassNode") {
        if let Some((start, end)) = node.field_location("class_keyword_loc") {
          offenses.push(UnboundOffense::new(
            self.name(),
            "Avoid defining classes in ERB templates. Move this class to a model, helper, or view object.",
            location_from_offset(source, start, end),
          ));
        }
      }

      true
    });

    offenses
  }
}
