use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::location_from_offset;

use herb::prism::PrismNode;
use herb::ParseResult;
use herb_config::{Severity, SeverityConfig};

const MESSAGE: &str = "Avoid using `return` in ERB templates. Use a conditional or move the logic to a controller or component.";

const BLOCK_MESSAGE: &str = "Avoid using `return` inside a block or loop in ERB templates because it ends the whole render. Use `next` to skip the rest of the block or `break` to stop iterating.";

pub struct ERBNoReturnRule;

fn is_return_scope(node: &PrismNode) -> bool {
  match node.name.as_deref() {
    Some("define_method") => true,
    Some("lambda") => node.receiver().is_none(),
    _ => false,
  }
}

fn is_proc(node: &PrismNode) -> bool {
  match node.name.as_deref() {
    Some("proc") => node.receiver().is_none(),
    Some("new") => node
      .receiver()
      .is_some_and(|receiver| receiver.is("ConstantReadNode") && receiver.name.as_deref() == Some("Proc")),
    _ => false,
  }
}

/// Collects every `return`, remembering whether it sits inside a block or loop
/// that `next` and `break` can leave, which a lambda, a method body or a proc
/// is not.
fn collect(node: &PrismNode, stack: &mut Vec<bool>, found: &mut Vec<(usize, usize, bool)>) {
  match node.node_type.as_str() {
    "ReturnNode" => {
      if let Some((start, end)) = node.field_location("keyword_loc") {
        found.push((start, end, *stack.last().unwrap_or(&false)));
      }

      for child in &node.children {
        collect(child, stack, found);
      }
    }

    "LambdaNode" | "DefNode" => {}

    "CallNode" => {
      let block = node.field_one("block").filter(|block| block.is("BlockNode"));

      match block {
        Some(block) => {
          if is_return_scope(node) {
            if let Some(receiver) = node.receiver() {
              collect(receiver, stack, found);
            }

            for argument in node.field("arguments") {
              collect(argument, stack, found);
            }

            return;
          }

          let suggest_next = !is_proc(node);

          for child in &node.children {
            if std::ptr::eq(child, block) {
              stack.push(suggest_next);

              for inner in &child.children {
                collect(inner, stack, found);
              }

              stack.pop();
            } else {
              collect(child, stack, found);
            }
          }
        }

        None => {
          for child in &node.children {
            collect(child, stack, found);
          }
        }
      }
    }

    "BlockNode" | "WhileNode" | "UntilNode" | "ForNode" => {
      stack.push(true);

      for child in &node.children {
        collect(child, stack, found);
      }

      stack.pop();
    }

    _ => {
      for child in &node.children {
        collect(child, stack, found);
      }
    }
  }
}

impl Rule for ERBNoReturnRule {
  fn name(&self) -> &'static str {
    "erb-no-return"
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

impl ParserRule for ERBNoReturnRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let source = if context.source.is_empty() { &result.source } else { &context.source };

    if source.is_empty() {
      return Vec::new();
    }

    let program = match result.value.prism() {
      Some(program) => program,
      None => return Vec::new(),
    };

    let mut found = Vec::new();

    collect(program, &mut Vec::new(), &mut found);

    found
      .into_iter()
      .map(|(start, end, inside_block)| {
        UnboundOffense::new(
          self.name(),
          if inside_block { BLOCK_MESSAGE } else { MESSAGE },
          location_from_offset(source, start, end),
        )
      })
      .collect()
  }
}
