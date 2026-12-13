use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::source_slice::location_from_offset;

use herb::ParseResult;
use herb_config::{Severity, SeverityConfig};

const MESSAGE: &str = "Avoid defining modules in ERB templates. Move the module to a helper, library, or another appropriate Ruby file.";

pub struct ERBNoModuleDefinitionsRule;

impl Rule for ERBNoModuleDefinitionsRule {
  fn name(&self) -> &'static str {
    "erb-no-module-definitions"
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

impl ParserRule for ERBNoModuleDefinitionsRule {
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
      let span = if node.is("ModuleNode") {
        node.field_location("module_keyword_loc")
      } else if node.is("CallNode")
        && node.name.as_deref() == Some("new")
        && node
          .receiver()
          .is_some_and(|receiver| receiver.is("ConstantReadNode") && receiver.name.as_deref() == Some("Module"))
      {
        Some((node.start_offset, node.end_offset))
      } else {
        None
      };

      if let Some((start, end)) = span {
        offenses.push(UnboundOffense::new(self.name(), MESSAGE, location_from_offset(source, start, end)));
      }

      true
    });

    offenses
  }
}
