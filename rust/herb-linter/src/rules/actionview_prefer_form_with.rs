use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::source_slice::location_from_offset;

use herb::ParseResult;
use herb_config::{Framework, Severity, SeverityConfig};

const LEGACY_FORM_HELPER_SOURCE: &str = "ActionView::Helpers::FormHelper#form_for";

pub struct ActionViewPreferFormWithRule;

fn legacy_form_helper_names() -> Vec<&'static str> {
  match herb::action_view_helpers::find_by_source(LEGACY_FORM_HELPER_SOURCE) {
    Some(entry) if !entry.preferred_for_tag => {
      let mut names = vec![entry.name];
      names.extend(entry.aliases.iter().copied());
      names
    }
    _ => Vec::new(),
  }
}

impl Rule for ActionViewPreferFormWithRule {
  fn name(&self) -> &'static str {
    "actionview-prefer-form-with"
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
    SeverityConfig::Severity(Severity::Info)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewPreferFormWithRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let preferred = match herb::action_view_helpers::find_preferred_for_tag("form") {
      Some(entry) => entry,
      None => return Vec::new(),
    };

    let source = if context.source.is_empty() { &result.source } else { &context.source };

    if source.is_empty() {
      return Vec::new();
    }

    let program = match result.value.prism() {
      Some(program) => program,
      None => return Vec::new(),
    };

    let legacy = legacy_form_helper_names();
    let mut offenses = Vec::new();

    walk_prism(program, &mut |node| {
      if node.is("CallNode") && node.receiver().is_none() {
        if let Some(name) = node.name.as_deref() {
          if legacy.contains(&name) {
            let (start, end) = node.field_location("message_loc").unwrap_or((node.start_offset, node.end_offset));

            offenses.push(UnboundOffense::new(
              self.name(),
              format!(
                "Prefer the `{}` helper over `{name}`, which the Rails guides no longer document and describe as discouraged. Pass the record to `{}` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.",
                preferred.name, preferred.name
              ),
              location_from_offset(source, start, end),
            ));
          }
        }
      }

      true
    });

    offenses
  }
}
