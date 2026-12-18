use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::actionview_no_redundant_local_assigns::{
  is_local_assigns_read, is_redundant_local_assigns_lookup, lookup_for, strict_locals_declaration_of, StrictLocalsCollector, LOCAL_ASSIGNS, PRESENCE_LOOKUPS,
};
use crate::rules::erb_strict_locals_comment_syntax::is_partial_file_opt;
use crate::utils::source_slice::{location_from_offset, substring_from_byte_offset};

use herb::prism::PrismNode;
use herb::ParseResult;
use herb_config::{Framework, Severity, SeverityConfig};

const NEW_DECLARATION: &str = "a `<%# locals: (...) %>` declaration at the top of the template";
const EXISTING_DECLARATION: &str = "the template's `locals:` declaration";
const KEEP_WITH_DISABLE: &str = "keep it with a `herb:disable` comment";

const VALUE_LOOKUPS: &[&str] = &["[]", "dig"];
const FETCH: &str = "fetch";

#[derive(PartialEq)]
enum ReadKind {
  Value,
  Fetch,
  Presence,
  Other,
}

struct LocalAssignsRead {
  kind: ReadKind,
  node: PrismNode,
  name: Option<String>,
}

pub struct ActionViewNoLocalAssignsRule;

fn kind_of(method: &str) -> Option<ReadKind> {
  if VALUE_LOOKUPS.contains(&method) {
    return Some(ReadKind::Value);
  }

  if PRESENCE_LOOKUPS.contains(&method) {
    return Some(ReadKind::Presence);
  }

  if method == FETCH {
    return Some(ReadKind::Fetch);
  }

  None
}

fn read_lookup_for(node: &PrismNode) -> Option<LocalAssignsRead> {
  if !is_local_assigns_read(node.receiver()) {
    return None;
  }

  let kind = kind_of(node.name.as_deref()?)?;

  let arguments = node.field_one("arguments").map(|arguments| arguments.field("arguments")).unwrap_or(&[]);
  let first = arguments.first()?;

  if !first.is("SymbolNode") {
    return None;
  }

  let name = first.unescaped.clone()?;

  if name.is_empty() {
    return None;
  }

  Some(LocalAssignsRead {
    kind,
    node: node.clone(),
    name: Some(name),
  })
}

fn collect_reads(node: &PrismNode, reads: &mut Vec<LocalAssignsRead>, looked_up: &mut Vec<(usize, usize)>) {
  if node.is("CallNode") {
    match read_lookup_for(node) {
      Some(read) => {
        if let Some(receiver) = node.receiver() {
          looked_up.push((receiver.start_offset, receiver.end_offset));
        }

        reads.push(read);
      }

      None => {
        if is_local_assigns_read(Some(node)) && !looked_up.contains(&(node.start_offset, node.end_offset)) {
          reads.push(LocalAssignsRead {
            kind: ReadKind::Other,
            node: node.clone(),
            name: None,
          });
        }
      }
    }
  }

  for child in &node.children {
    collect_reads(child, reads, looked_up);
  }
}

impl ActionViewNoLocalAssignsRule {
  fn code_of(node: &PrismNode, source: &str) -> String {
    let code = substring_from_byte_offset(source, node.start_offset, node.end_offset - node.start_offset);

    if code.contains('\n') {
      LOCAL_ASSIGNS.to_string()
    } else {
      code
    }
  }

  fn replacement_for(read: &LocalAssignsRead, source: &str) -> String {
    let arguments = read.node.field_one("arguments").map(|arguments| arguments.field("arguments")).unwrap_or(&[]);

    let fallback = read.name.clone().unwrap_or_else(|| LOCAL_ASSIGNS.to_string());

    if read.node.name.as_deref() != Some("dig") || arguments.len() < 2 {
      return fallback;
    }

    let rest = &arguments[1..];
    let start = rest[0].start_offset;
    let end = rest[rest.len() - 1].end_offset;
    let keys = substring_from_byte_offset(source, start, end - start);

    format!("{fallback}&.dig({keys})")
  }

  fn declared_local(read: &LocalAssignsRead, source: &str) -> Option<String> {
    let name = read.name.clone()?;

    if read.kind != ReadKind::Fetch {
      return Some(format!("{name}: nil"));
    }

    if read.node.has_block {
      return None;
    }

    let arguments = read.node.field_one("arguments").map(|arguments| arguments.field("arguments")).unwrap_or(&[]);

    let fallback = match arguments.get(1) {
      Some(fallback) => fallback,
      None => return Some(format!("{name}:")),
    };

    if arguments.len() > 2 {
      return None;
    }

    let value = substring_from_byte_offset(source, fallback.start_offset, fallback.end_offset - fallback.start_offset);

    if value.contains('\n') {
      return None;
    }

    Some(format!("{name}: {value}"))
  }

  fn message_for(read: &LocalAssignsRead, declaration: &StrictLocalsCollector, source: &str) -> String {
    let code = Self::code_of(&read.node, source);

    let name = match read.name.as_ref() {
      Some(name) => name.clone(),
      None => {
        if declaration.has_declaration {
          return format!(
            "`{code}` is used next to a strict locals declaration. Read the declared locals by name, or {KEEP_WITH_DISABLE} where it forwards every local on purpose."
          );
        }

        return format!(
          "`{code}` is used in a template without a strict locals declaration. Declare the locals the template takes in {NEW_DECLARATION}, so Rails raises when a caller passes one it does not list."
        );
      }
    };

    let local = declaration.locals.get(&name).copied();

    if local == Some(true) && read.kind == ReadKind::Presence {
      return format!(
        "`{code}` checks for strict local `{name}`, which is required, so the check is always `true`. Remove the condition, or give `{name}` a default value to make it optional."
      );
    }

    if local.is_some() && read.kind == ReadKind::Presence {
      return format!(
        "`{code}` checks whether a caller passed strict local `{name}`, which the declaration cannot express. Check `!{name}.nil?` instead when an omitted `{name}` and one passed as `nil` can be treated the same, or {KEEP_WITH_DISABLE} if the template needs to tell them apart."
      );
    }

    if let Some(required) = local {
      let fallback = if required {
        String::new()
      } else {
        format!(", which uses the declared default when a caller omits `{name}`")
      };

      return format!(
        "`{code}` reads strict local `{name}` through `{LOCAL_ASSIGNS}`. Read `{}` instead{fallback}.",
        Self::replacement_for(read, source)
      );
    }

    let where_declared = if declaration.has_declaration { EXISTING_DECLARATION } else { NEW_DECLARATION };

    let declare = match Self::declared_local(read, source) {
      Some(declared) => format!("Declare `{declared}`"),
      None => format!("Declare `{name}` with that default value"),
    };

    if read.kind == ReadKind::Presence {
      return format!(
        "`{code}` checks for a local the template does not declare. {declare} in {where_declared}, and keep the check only if it needs to tell an omitted `{name}` from one passed as `nil`."
      );
    }

    format!(
      "`{code}` reads a local the template does not declare. {declare} in {where_declared} and read `{}` instead.",
      Self::replacement_for(read, source)
    )
  }
}

impl Rule for ActionViewNoLocalAssignsRule {
  fn name(&self) -> &'static str {
    "actionview-no-local-assigns"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.1")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.1")
  }

  fn frameworks(&self) -> Option<&'static [Framework]> {
    Some(&[Framework::ActionView])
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

impl ParserRule for ActionViewNoLocalAssignsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = match result.value.source.as_ref() {
      Some(source) => source.to_string(),
      None => return Vec::new(),
    };

    let program = match result.value.prism() {
      Some(program) => program,
      None => return Vec::new(),
    };

    let declaration = strict_locals_declaration_of(&result.value);
    let checks_redundant_lookups = declaration.has_declaration && is_partial_file_opt(context.file_name.as_deref()) != Some(false);

    let mut reads: Vec<LocalAssignsRead> = Vec::new();
    let mut looked_up: Vec<(usize, usize)> = Vec::new();

    collect_reads(program, &mut reads, &mut looked_up);

    reads
      .into_iter()
      .filter(|read| {
        if !checks_redundant_lookups {
          return true;
        }

        match lookup_for(&read.node) {
          Some(lookup) => !is_redundant_local_assigns_lookup(&lookup, &declaration),
          None => true,
        }
      })
      .map(|read| {
        let location = location_from_offset(&source, read.node.start_offset, read.node.end_offset);

        UnboundOffense::new(self.name(), Self::message_for(&read, &declaration, &source), location)
      })
      .collect()
  }
}
