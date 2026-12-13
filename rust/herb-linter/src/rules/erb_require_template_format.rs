use crate::offense::UnboundOffense;
use crate::rule::{LintContext, Rule, SourceRule};
use crate::rules::file_utils::get_basename;

use herb::Location;

define_source_rule!(ERBRequireTemplateFormatRule, "erb-require-template-format", Error,
  introduced_in: "0.11.1", default_enabled_in: "0.11.1"
);

struct TemplateFileName {
  name: String,
  segments: Vec<String>,
  variant: Option<String>,
}

fn parse_template_file_name(basename: &str) -> Option<TemplateFileName> {
  let mut segments: Vec<String> = basename.split('.').map(String::from).collect();

  if segments.len() < 2 {
    return None;
  }

  if segments.pop()? != "erb" {
    return None;
  }

  let last_segment = segments.pop()?;

  let (without_variant, variant) = match last_segment.find('+') {
    Some(index) => (last_segment[..index].to_string(), Some(last_segment[index + 1..].to_string())),
    None => (last_segment, None),
  };

  segments.push(without_variant);

  let name = segments.remove(0);

  if name.is_empty() || name == "_" {
    return None;
  }

  Some(TemplateFileName { name, segments, variant })
}

fn suggested_basename(file_name: &TemplateFileName) -> String {
  let variant = match &file_name.variant {
    Some(variant) => format!("+{variant}"),
    None => String::new(),
  };

  format!("{}.html{}.erb", file_name.name, variant)
}

impl SourceRule for ERBRequireTemplateFormatRule {
  fn check(&self, source: &str, context: &LintContext) -> Vec<UnboundOffense> {
    let file_name = match context.file_name.as_deref() {
      Some(file_name) => file_name,
      None => return Vec::new(),
    };

    let basename = get_basename(file_name);

    let parsed = match parse_template_file_name(&basename) {
      Some(parsed) if parsed.segments.is_empty() => parsed,
      _ => return Vec::new(),
    };

    let first_line_length = source.split('\n').next().map(|line| line.chars().count()).unwrap_or(0) as u32;

    vec![UnboundOffense::new(
      self.name(),
      format!(
        "Template `{basename}` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `{}`, or name the format it renders.",
        suggested_basename(&parsed)
      ),
      Location::from(1, 0, 1, first_line_length),
    )]
  }
}
