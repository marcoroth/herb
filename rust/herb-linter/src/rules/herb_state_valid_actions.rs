use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::action_clauses::{balanced_quotes, clauses, event_spec_problem, names, split_outside_quotes, unquote, Clause};
use crate::utils::counted_folds::collect_counted_folds;
use crate::utils::herb_attributes::{action_schema_for, is_action_attribute, ActionSchema, BY_ATTRIBUTE};
use crate::utils::state_kinds::state_kind_article;
use crate::utils::state_scopes::{block_scope, StateDeclaration, StateScopeMap};
use crate::utils::tag_utils::{get_attribute_name, get_static_attribute_value_content, has_erb_output};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateValidActionsRule;

struct StateValidActionsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: StateScopeMap,
  counted: Vec<String>,
  stack: Vec<Option<(usize, usize)>>,
}

fn is_integer_literal(source: &str) -> bool {
  let digits = source.strip_prefix('-').unwrap_or(source);

  !digits.is_empty() && digits.chars().all(|character| character.is_ascii_digit())
}

impl StateValidActionsVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn check_attributes(&mut self, attributes: &[AnyNode]) {
    for attribute in attributes {
      let attribute = match attribute {
        AnyNode::HTMLAttributeNode(attribute) => attribute,
        _ => continue,
      };

      let name = match get_attribute_name(attribute) {
        Some(name) => name,
        None => continue,
      };

      if is_action_attribute(&name) {
        self.check_action(attribute, &name);
      }

      if name == BY_ATTRIBUTE {
        self.check_by(attribute);
      }
    }
  }

  /// The attribute's literal value, or `None` when any part of it is produced
  /// by ERB output.
  fn static_value(attribute: &HTMLAttributeNode) -> Option<String> {
    let children = attribute.value.as_ref().map(|value| value.children.clone()).unwrap_or_default();

    if has_erb_output(&children) {
      return None;
    }

    get_static_attribute_value_content(attribute)
  }

  fn check_action(&mut self, attribute: &HTMLAttributeNode, name: &str) {
    let value = match Self::static_value(attribute) {
      Some(value) => value,
      None => return,
    };

    if !balanced_quotes(&value) {
      self.add_offense(
        format!("`{name}=\"{value}\"` has an unbalanced quote. Close the `'`, since separators inside quotes stay literal."),
        attribute.location.required(),
      );

      return;
    }

    for clause in clauses(&value) {
      self.check_clause(attribute, name, &clause);
    }
  }

  fn check_clause(&mut self, attribute: &HTMLAttributeNode, name: &str, clause: &Clause) {
    let schema: &ActionSchema = match action_schema_for(name) {
      Some(schema) => schema,
      None => return,
    };

    let empty_event = clause.event.as_deref() == Some("");

    if empty_event || (clause.rest.trim().is_empty() && !schema.bare) {
      let message = if empty_event {
        format!("`{name}` has a clause with no event before the arrow. Name one, like `click->`, or drop the arrow to use the element's default event.")
      } else {
        let event = clause.event.clone().unwrap_or_default();

        format!("`{name}` has a clause with nothing after the event. Name the state to write, like `{event}->open`.")
      };

      self.add_offense(message, attribute.location.required());

      return;
    }

    if let Some(event) = clause.event.as_ref() {
      if let Some(problem) = event_spec_problem(event) {
        self.add_offense(format!("`{event}` in `{name}` {problem}"), attribute.location.required());

        return;
      }
    }

    let parts = split_outside_quotes(&clause.rest, ',');

    if parts.len() > 1 {
      let what = if schema.operation == "set" { "assignment" } else { "name" };

      let event = match clause.event.as_ref() {
        Some(event) => format!("{event}->"),
        None => String::new(),
      };

      let separated = parts
        .iter()
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .map(|part| format!("{event}{part}"))
        .collect::<Vec<String>>()
        .join(" ");

      self.add_offense(
        format!("`{name}` lists several {what}s in one clause. A clause takes one {what}, so separate the clauses with spaces, like `{name}=\"{separated}\"`."),
        attribute.location.required(),
      );

      return;
    }

    if schema.operation == "set" {
      let rest = clause.rest.clone();

      self.check_assignment(attribute, &rest);

      return;
    }

    for state_name in names(&clause.rest) {
      let declaration = match self.declaration_of(attribute, &state_name) {
        Some(declaration) => declaration,
        None => continue,
      };

      if declaration.is_derived() {
        self.add_offense(
          format!(
            "`{name}` on `{state_name}` can never work, because `{state_name}` is derived from `{}`. Write the states it reads instead.",
            declaration.default_source
          ),
          attribute.location.required(),
        );

        continue;
      }

      if self.counted.contains(&state_name) {
        self.add_offense(
          format!(
            "`{name}` on `{state_name}` can never work, because `{state_name}` is counted from the template's loop. Write the item states its condition reads instead."
          ),
          attribute.location.required(),
        );

        continue;
      }

      let needs = match schema.needs {
        Some(needs) => needs,
        None => continue,
      };

      let kind = declaration.declared_kind().to_string();

      if kind != needs && kind != "seeded" {
        let advice = if needs == "boolean" {
          format!("Set a value instead, like `data-herb-set=\"{state_name}=...\"`, or declare a boolean flag")
        } else {
          format!("Declare it as an Integer, like `({state_name}: 0)`")
        };

        self.add_offense(
          format!(
            "`{name}` on `{state_name}` can never work, because `{state_name}` is {} and it needs {}. {advice}.",
            state_kind_article(&kind),
            state_kind_article(needs)
          ),
          attribute.location.required(),
        );
      }
    }
  }

  fn check_assignment(&mut self, attribute: &HTMLAttributeNode, assignment: &str) {
    let separator = assignment.find('=');

    let separator = match separator {
      Some(separator) if separator >= 1 => separator,

      _ => {
        let trimmed = assignment.trim();

        self.add_offense(
          format!(
            "`{trimmed}` in `data-herb-set` is not a `state=value` pair. Write the value to set, like `{trimmed}=true`, or use `data-herb-toggle` to flip a boolean."
          ),
          attribute.location.required(),
        );

        return;
      }
    };

    let name = assignment[..separator].trim().to_string();
    let raw = unquote(assignment[separator + 1..].trim());

    let declaration = match self.declaration_of(attribute, &name) {
      Some(declaration) => declaration,
      None => return,
    };

    if declaration.is_derived() {
      self.add_offense(
        format!(
          "`{name}={raw}` can never work, because `{name}` is derived from `{}`. Write the states it reads instead.",
          declaration.default_source
        ),
        attribute.location.required(),
      );

      return;
    }

    if self.counted.contains(&name) {
      self.add_offense(
        format!("`{name}={raw}` can never work, because `{name}` is counted from the template's loop. Write the item states its condition reads instead."),
        attribute.location.required(),
      );

      return;
    }

    if raw == "$value" {
      return;
    }

    let kind = declaration.declared_kind().to_string();

    let mistyped = (kind == "boolean" && raw != "true" && raw != "false") || (kind == "integer" && !is_integer_literal(&raw));

    if mistyped {
      let advice = if kind == "boolean" {
        format!("Use `{name}=true` or `{name}=false`")
      } else {
        format!("Use a whole number, like `{name}=0`")
      };

      let article = if kind == "integer" { "an Integer" } else { "a Boolean" };

      self.add_offense(
        format!("`{name}={raw}` does not parse as {article}, and `{name}` is declared as one. {advice}."),
        attribute.location.required(),
      );
    }
  }

  fn check_by(&mut self, attribute: &HTMLAttributeNode) {
    let value = match Self::static_value(attribute) {
      Some(value) => value,
      None => return,
    };

    if is_integer_literal(value.trim()) {
      return;
    }

    self.add_offense(
      format!("`{BY_ATTRIBUTE}=\"{value}\"` is not an integer, so the step falls back to 1. Use a whole number, like `{BY_ATTRIBUTE}=\"2\"`."),
      attribute.location.required(),
    );
  }

  fn declaration_of(&mut self, attribute: &HTMLAttributeNode, name: &str) -> Option<StateDeclaration> {
    if let Some(declaration) = self.states.resolve(&self.stack, name) {
      return Some(declaration.clone());
    }

    if !self.states.has_declarations() {
      return None;
    }

    let in_scope = self.states.names_in(&self.stack);

    let listing = if in_scope.is_empty() {
      String::new()
    } else {
      format!(
        " States in scope: {}.",
        in_scope.iter().map(|state| format!("`{state}`")).collect::<Vec<String>>().join(", ")
      )
    };

    self.add_offense(
      format!(
        "Nothing in scope here declares the state `{name}`. Declare it with `<%# herb:state ({name}: ...) %>`, or use one of the states in scope.{listing}"
      ),
      attribute.location.required(),
    );

    None
  }
}

impl Visitor for StateValidActionsVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    let attributes = node.children.clone();

    self.check_attributes(&attributes);
    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    let attributes = node.children.clone();

    self.check_attributes(&attributes);
    self.walk_erb_open_tag_node(node);
  }
}

impl Rule for HerbStateValidActionsRule {
  fn name(&self) -> &'static str {
    "herb-state-valid-actions"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      action_view_helpers: true,
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateValidActionsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value);

    let counted: Vec<String> = collect_counted_folds(&result.value, &states).into_iter().map(|fold| fold.name).collect();

    let mut visitor = StateValidActionsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
      counted,
      stack: vec![None],
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
