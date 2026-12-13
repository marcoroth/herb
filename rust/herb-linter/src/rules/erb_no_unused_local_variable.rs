use std::collections::HashSet;

use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::call_arguments;
use crate::utils::source_slice::location_from_offset;

use herb::prism::PrismNode;
use herb::ParseResult;
use herb_config::{Severity, SeverityConfig};

const IGNORED_PREFIX: &str = "_";

const REFERENCING_WRITES: &[&str] = &["LocalVariableOperatorWriteNode", "LocalVariableAndWriteNode", "LocalVariableOrWriteNode"];

pub struct ERBNoUnusedLocalVariableRule;

impl Rule for ERBNoUnusedLocalVariableRule {
  fn name(&self) -> &'static str {
    "erb-no-unused-local-variable"
  }

  fn introduced_in(&self) -> Option<&'static str> {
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
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

const SCOPE_NODES: &[&str] = &[
  "ProgramNode",
  "BlockNode",
  "LambdaNode",
  "DefNode",
  "ClassNode",
  "ModuleNode",
  "SingletonClassNode",
];

/// One Ruby local-variable scope: the assignments made in it and the names read
/// from it. A block parameter opens a new scope, so an outer assignment the
/// block shadows is not kept alive by reads inside it.
#[derive(Default)]
struct Scope {
  writes: Vec<(String, usize, usize, usize)>,
  referenced: HashSet<String>,
}

#[derive(Default)]
struct LocalVariableCollector {
  scopes: Vec<Scope>,
  stack: Vec<usize>,
  argument_writes: HashSet<usize>,
}

impl LocalVariableCollector {
  fn collect(&mut self, node: &PrismNode) {
    if SCOPE_NODES.contains(&node.node_type.as_str()) {
      self.scopes.push(Scope::default());
      self.stack.push(self.scopes.len() - 1);

      for child in &node.children {
        self.collect(child);
      }

      self.stack.pop();

      return;
    }

    if node.is("CallNode") {
      for argument in call_arguments(node) {
        if argument.is("LocalVariableWriteNode") {
          self.argument_writes.insert(argument.start_offset);
        }
      }
    }

    if node.is("LocalVariableWriteNode") {
      if let Some(name) = node.name.clone() {
        if !name.starts_with(IGNORED_PREFIX) {
          if let Some((start, end)) = node.field_location("name_loc") {
            let depth = node.depth.unwrap_or(0) as usize;

            if let Some(index) = self.scope_at(depth) {
              self.scopes[index].writes.push((name, start, end, node.start_offset));
            }
          }
        }
      }
    }

    if node.is("LocalVariableReadNode") || REFERENCING_WRITES.contains(&node.node_type.as_str()) {
      if let Some(name) = node.name.clone() {
        let depth = node.depth.unwrap_or(0) as usize;

        if let Some(index) = self.scope_at(depth) {
          self.scopes[index].referenced.insert(name);
        }
      }
    }

    for child in &node.children {
      self.collect(child);
    }
  }

  /// The scope `depth` levels out from the innermost one, as prism counts it.
  fn scope_at(&self, depth: usize) -> Option<usize> {
    self.stack.len().checked_sub(depth + 1).and_then(|position| self.stack.get(position)).copied()
  }

  /// Assignments never read in the scope that made them, in source order.
  fn unused_writes(&self) -> Vec<&(String, usize, usize, usize)> {
    let mut unused: Vec<&(String, usize, usize, usize)> = self
      .scopes
      .iter()
      .flat_map(|scope| scope.writes.iter().filter(|(name, _, _, _)| !scope.referenced.contains(name)))
      .collect();

    unused.sort_by_key(|(_, start, _, _)| *start);

    unused
  }
}

fn advice_for(collector: &LocalVariableCollector, write_offset: usize, name: &str) -> String {
  if collector.argument_writes.contains(&write_offset) {
    return format!(
      "This assignment sits in an argument list, where it still passes the value positionally. Write `{name}:` if you meant a keyword argument, or drop the `{name} =`."
    );
  }

  format!("Remove the assignment, or prefix it with an underscore as `_{name}` to show it is intentionally unused.")
}

impl ParserRule for ERBNoUnusedLocalVariableRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = if context.source.is_empty() { &result.source } else { &context.source };

    let program = match result.value.prism() {
      Some(program) if !source.is_empty() => program,
      _ => return Vec::new(),
    };

    let mut collector = LocalVariableCollector::default();

    collector.collect(program);

    // a name declared as `herb:state` is read through its generated accessors,
    // which are not local-variable reads
    let state_names = crate::utils::state_scopes::StateScopeMap::collect(&result.value).all_names();

    collector
      .unused_writes()
      .into_iter()
      .filter(|(name, _, _, _)| !state_names.contains(name))
      .map(|(name, start, end, write_offset)| {
        UnboundOffense::with_tags(
          self.name(),
          format!(
            "Local variable `{name}` is assigned but never used. {}",
            advice_for(&collector, *write_offset, name)
          ),
          location_from_offset(source, *start, *end),
          vec!["unnecessary".to_string()],
        )
      })
      .collect()
  }
}
