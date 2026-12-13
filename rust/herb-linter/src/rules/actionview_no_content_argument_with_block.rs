use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::action_view_utils::{is_action_view_helper_call, is_tag_builder_call};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::source_slice::{location_from_offset, substring_from_byte_offset};

use herb::action_view_helpers::HelperEntry;
use herb::prism::PrismNode;
use herb::ruby_keywords::is_ruby_introspection_method;
use herb::ParseResult;
use herb_config::{Framework, Severity, SeverityConfig};

const HASH_ARGUMENT_TYPES: &[&str] = &["HashNode", "KeywordHashNode"];

const CONTENT_LITERAL_TYPES: &[&str] = &[
  "StringNode",
  "InterpolatedStringNode",
  "SymbolNode",
  "InterpolatedSymbolNode",
  "IntegerNode",
  "FloatNode",
];

pub struct ActionViewNoContentArgumentWithBlockRule;

struct ContentArgumentOffense<'node> {
  helper: &'static HelperEntry,
  helper_call_name: String,
  content_argument: &'node PrismNode,
  ignored_argument: &'node PrismNode,
  ignored_position: usize,
}

fn argument_name(helper: &HelperEntry, position: usize) -> String {
  match helper.arguments.get(position.saturating_sub(1)) {
    Some(argument) => argument.name.to_string(),
    None => format!("argument {position}"),
  }
}

fn content_argument_offense(call: &PrismNode) -> Option<ContentArgumentOffense<'_>> {
  let helper_name = is_action_view_helper_call(call)?;

  if !call.field_one("block").is_some_and(|block| block.is("BlockNode")) {
    return None;
  }

  if is_tag_builder_call(call) && call.name.as_deref().is_some_and(is_ruby_introspection_method) {
    return None;
  }

  let helper = herb::action_view_helpers::find_by_name(&helper_name)?;
  let content = helper.content?;

  if content.source != "block_or_arg" {
    return None;
  }

  let arg_position = content.arg_position?;
  let positional_with_block = content.positional_arguments_with_block?;

  let arguments: Vec<&PrismNode> = call
    .field_one("arguments")
    .map(|node| node.field("arguments").iter().collect())
    .unwrap_or_default();

  let content_argument = *arguments.get(arg_position.saturating_sub(1))?;
  let ignored_argument = *arguments.get(positional_with_block)?;

  if !CONTENT_LITERAL_TYPES.contains(&content_argument.node_type.as_str()) {
    return None;
  }

  if HASH_ARGUMENT_TYPES.contains(&ignored_argument.node_type.as_str()) {
    return None;
  }

  let helper_call_name = match (call.receiver(), call.name.as_deref()) {
    (Some(_), Some(name)) => format!("{}.{name}", helper.name),
    _ => helper.name.to_string(),
  };

  Some(ContentArgumentOffense {
    helper,
    helper_call_name,
    content_argument,
    ignored_argument,
    ignored_position: positional_with_block + 1,
  })
}

impl Rule for ActionViewNoContentArgumentWithBlockRule {
  fn name(&self) -> &'static str {
    "actionview-no-content-argument-with-block"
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
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewNoContentArgumentWithBlockRule {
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
      if let Some(found) = content_argument_offense(node) {
        let location = location_from_offset(source, found.content_argument.start_offset, found.content_argument.end_offset);
        let content = substring_from_byte_offset(
          source,
          found.content_argument.start_offset,
          found.content_argument.end_offset - found.content_argument.start_offset,
        );

        if !std::ptr::eq(found.content_argument, found.ignored_argument) {
          let shifted_into = argument_name(found.helper, found.ignored_position);
          let shifted_away = argument_name(found.helper, found.ignored_position + 1);
          let ignored = substring_from_byte_offset(
            source,
            found.ignored_argument.start_offset,
            found.ignored_argument.end_offset - found.ignored_argument.start_offset,
          );

          offenses.push(UnboundOffense::new(
            self.name(),
            format!(
              "The `{}` helper shifts its arguments when it is given a block, so `{content}` is read as `{shifted_into}` and `{ignored}` as `{shifted_away}` instead of as content. Rails expects a Hash in `{shifted_away}` and raises when it is not one. Remove `{content}` and let the block render the content.",
              found.helper_call_name
            ),
            location,
          ));
        } else {
          offenses.push(UnboundOffense::with_tags(
            self.name(),
            format!(
              "The `{}` helper renders either its content argument or its block, never both, and the block wins, so `{content}` is silently discarded and never reaches the page. Remove `{content}`, or remove the block and let the argument render the content.",
              found.helper_call_name
            ),
            location,
            vec!["unnecessary".to_string()],
          ));
        }
      }

      true
    });

    offenses
  }
}
