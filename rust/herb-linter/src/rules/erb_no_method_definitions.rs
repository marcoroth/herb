use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::source_slice::location_from_offset;

use herb::ParseResult;
use herb_config::{Severity, SeverityConfig};

pub struct ERBNoMethodDefinitionsRule;

impl Rule for ERBNoMethodDefinitionsRule {
  fn name(&self) -> &'static str {
    "erb-no-method-definitions"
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

impl ParserRule for ERBNoMethodDefinitionsRule {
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
      if node.is("DefNode") {
        if let Some((start, end)) = node.field_location("def_keyword_loc") {
          let name = node.name.as_deref().unwrap_or_default();

          offenses.push(UnboundOffense::new(
            self.name(),
            format!("Avoid defining methods in ERB templates. Move `{name}` to a helper, presenter, or view component."),
            location_from_offset(source, start, end),
          ));
        }
      } else if node.is("CallNode") && node.name.as_deref() == Some("define_method") {
        let (start, end) = node.field_location("message_loc").unwrap_or((node.start_offset, node.end_offset));

        offenses.push(UnboundOffense::new(
          self.name(),
          "Avoid defining methods in ERB templates. Move this `define_method` call to a helper, presenter, or view component.",
          location_from_offset(source, start, end),
        ));
      }

      true
    });

    offenses
  }
}
