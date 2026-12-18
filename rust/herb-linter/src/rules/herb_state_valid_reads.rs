use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::built_in_components::STOOD_IN_COMPONENTS;
use crate::rules::html_data::is_boolean_attribute;
use crate::utils::derived_state::{bare_read_name, classify_derived_default, mentions_any_state, DerivedDefault, DerivedState};
use crate::utils::source_slice::{location_from_offset, substring_from_byte_offset};
use crate::utils::state_kinds::state_kind_article;
use crate::utils::state_scopes::{block_scope, StateDeclaration, StateScopeMap};
use crate::utils::state_tables::{predicate_answers, transform_applies, COMPARISON_OPERATORS, STATE_PREDICATES, STATE_PREDICATE_NAMES, STATE_TRANSFORMS};
use crate::utils::tag_utils::{get_attribute_name, get_tag_name_from_element};

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::ruby_reference_collector::RubyReferenceCollector;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

use std::collections::{HashMap, HashSet};

pub struct HerbStateValidReadsRule;

const FALSY_STATE_KINDS: &[&str] = &["boolean", "nil", "seeded"];
const NILABLE_STATE_KINDS: &[&str] = &["nil", "seeded"];
const LITERAL_STATE_KINDS: &[&str] = &["boolean", "integer", "string", "symbol", "nil"];

fn prism_literal_kind(node_type: &str) -> Option<&'static str> {
  match node_type {
    "TrueNode" | "FalseNode" => Some("boolean"),
    "IntegerNode" => Some("integer"),
    "StringNode" => Some("string"),
    "SymbolNode" => Some("symbol"),
    "NilNode" => Some("nil"),
    _ => None,
  }
}

struct BareRead {
  name: String,
  predicate: bool,
}

struct PredicateCall {
  name: String,
  predicate: String,
}

struct TransformCall {
  name: String,
  transform: String,
}

#[derive(PartialEq)]
enum ReadKind {
  State,
  Other,
  Reported,
}

/// Whether the call takes no arguments and no block, which every state read
/// does.
fn is_simple_call(node: &PrismNode) -> bool {
  !node.has_block && node.field("arguments").iter().all(|arguments| arguments.field("arguments").is_empty())
}

fn prism_negation(node: &PrismNode) -> Option<&PrismNode> {
  if !node.is("CallNode") || node.name.as_deref() != Some("!") || !is_simple_call(node) {
    return None;
  }

  let inner = node.receiver()?;

  if inner.is("ParenthesesNode") {
    let statements = inner.field_one("body").map(|body| body.field("body")).unwrap_or_default();

    if statements.len() == 1 {
      return Some(&statements[0]);
    }
  }

  Some(inner)
}

fn prism_bare_read(node: &PrismNode) -> Option<BareRead> {
  if node.is("LocalVariableReadNode") {
    return Some(BareRead {
      name: node.name.clone()?,
      predicate: false,
    });
  }

  if !node.is("CallNode") || node.receiver().is_some() || !is_simple_call(node) {
    return None;
  }

  let spelled = node.name.clone()?;
  let predicate = spelled.ends_with('?');

  Some(BareRead {
    name: if predicate { spelled[..spelled.len() - 1].to_string() } else { spelled },
    predicate,
  })
}

fn prism_transform_read(node: &PrismNode) -> Option<TransformCall> {
  if !node.is("CallNode") || !is_simple_call(node) {
    return None;
  }

  let transform = node.name.clone()?;

  if !STATE_TRANSFORMS.contains_key(transform.as_str()) {
    return None;
  }

  let receiver = prism_bare_read(node.receiver()?)?;

  if receiver.predicate {
    return None;
  }

  Some(TransformCall {
    name: receiver.name,
    transform,
  })
}

fn prism_predicate_read(node: &PrismNode) -> Option<PredicateCall> {
  if !node.is("CallNode") || !is_simple_call(node) {
    return None;
  }

  let predicate = node.name.clone()?;

  if !STATE_PREDICATES.contains_key(predicate.as_str()) {
    return None;
  }

  let receiver = prism_bare_read(node.receiver()?)?;

  if receiver.predicate {
    return None;
  }

  Some(PredicateCall {
    name: receiver.name,
    predicate,
  })
}

/// Collects the names a Ruby expression reads, so a state that only appears in
/// a string, a symbol or a hash key does not count as read.
fn state_read_names(node: &PrismNode) -> HashSet<String> {
  let mut collector = RubyReferenceCollector::default();
  let mut read_writes: Vec<String> = Vec::new();

  collect_read_writes(node, &mut read_writes);
  collector.visit(node);

  let mut names: HashSet<String> = read_writes.into_iter().collect();

  for reference in collector.local_reads.iter().chain(collector.bare_calls.iter()) {
    names.insert(reference.name.strip_suffix('?').unwrap_or(&reference.name).to_string());
  }

  names
}

/// An operator write reads the variable before it writes it back.
fn collect_read_writes(node: &PrismNode, names: &mut Vec<String>) {
  if matches!(
    node.node_type.as_str(),
    "LocalVariableOperatorWriteNode" | "LocalVariableAndWriteNode" | "LocalVariableOrWriteNode"
  ) {
    if let Some(name) = node.name.as_deref().filter(|name| !name.is_empty()) {
      names.push(name.to_string());
    }
  }

  for child in &node.children {
    collect_read_writes(child, names);
  }
}

fn equality_sides<'a>(node: &'a PrismNode) -> Option<(&'a PrismNode, &'a PrismNode, String)> {
  if !node.is("CallNode") {
    return None;
  }

  let operator = node.name.clone()?;

  if !COMPARISON_OPERATORS.contains(&operator.as_str()) {
    return None;
  }

  let receiver = node.receiver()?;
  let arguments = node.field_one("arguments")?.field("arguments");

  if arguments.len() != 1 {
    return None;
  }

  Some((receiver, &arguments[0], operator))
}

fn capitalize(word: &str) -> String {
  let mut characters = word.chars();

  match characters.next() {
    Some(first) => first.to_uppercase().collect::<String>() + characters.as_str(),
    None => String::new(),
  }
}

/// Whether the declaration's default is a plain literal, so it can be shown as
/// an example.
fn literal_default(declaration: &StateDeclaration) -> bool {
  if declaration.derived != DerivedState::NotDerived {
    return false;
  }

  LITERAL_STATE_KINDS.contains(&declaration.kind.as_str())
}

fn default_example(declaration: &StateDeclaration, spelling: &str) -> String {
  if !literal_default(declaration) {
    return String::new();
  }

  format!(", like `{spelling}{}`", declaration.default_source)
}

/// The predicates that answer for a kind, listed the way the advice reads.
fn predicate_advice(kind: &str, name: &str) -> String {
  let spellings: Vec<&&str> = STATE_PREDICATE_NAMES
    .iter()
    .filter(|predicate| {
      STATE_PREDICATES
        .get(**predicate)
        .and_then(|entry| entry.kinds)
        .is_some_and(|kinds| kinds.contains(&kind))
    })
    .collect();

  if spellings.is_empty() {
    return String::new();
  }

  let listed: Vec<String> = spellings
    .iter()
    .enumerate()
    .map(|(index, predicate)| {
      if index == 0 {
        format!("`{name}.{predicate}`")
      } else {
        format!("`.{predicate}`")
      }
    })
    .collect();

  let last = listed[listed.len() - 1].clone();

  let joined = if listed.len() == 1 {
    last
  } else {
    format!("{} or {}", listed[..listed.len() - 1].join(", "), last)
  };

  format!("Ask {joined}, ")
}

struct StateValidReadsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: StateScopeMap,
  source: String,
  stack: Vec<Option<(usize, usize)>>,
  boolean_attribute: bool,
  attribute_name: Option<String>,
  stood_in_content: bool,
  render_states: Vec<(usize, usize)>,
}

impl StateValidReadsVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn resolve(&self, name: &str) -> Option<StateDeclaration> {
    self.states.resolve(&self.stack, name).cloned()
  }

  fn slice_of(&self, node: &PrismNode) -> String {
    substring_from_byte_offset(&self.source, node.start_offset, node.end_offset - node.start_offset)
  }

  fn location_of(&self, node: &PrismNode) -> herb::Location {
    location_from_offset(&self.source, node.start_offset, node.end_offset)
  }

  fn declared_kinds(&self, names: &[String]) -> HashMap<String, String> {
    names
      .iter()
      .filter_map(|name| self.resolve(name).map(|declaration| (name.clone(), declaration.declared_kind().to_string())))
      .collect()
  }

  /// Which of the declared states an expression reads. Without a Ruby parse of
  /// the expression this falls back to matching the source text.
  fn states_read_by(&self, node: Option<&PrismNode>, source: &str, names: &[String]) -> Vec<String> {
    let Some(node) = node else {
      return names.iter().filter(|name| mentions_any_state(source, &[(*name).clone()])).cloned().collect();
    };

    let read = state_read_names(node);

    names.iter().filter(|name| read.contains(*name)).cloned().collect()
  }

  fn parse_ruby(&self, source: &str) -> Option<PrismNode> {
    let result = herb::parse_ruby(source).ok()?;

    herb::prism::deserialize(&result.serialize(), source)
  }

  fn computed_value_offense(&self, expression: &str, name: &str) -> String {
    format!(
      "`{expression}` computes with the state `{name}`. The client cannot run Ruby to keep the result current. Show the value with `<%= {name} %>`, or declare a second state for the computed answer and set it from app code."
    )
  }

  fn condition_advice(&self, name: &str) -> String {
    let declaration = match self.resolve(name) {
      Some(declaration) => declaration,
      None => return "Read the state bare, or compare it to a literal.".to_string(),
    };

    let kind = declaration.declared_kind();

    if kind == "boolean" {
      return format!("Read `{name}` bare, like `<% if {name} %>`, or as `{name}?`.");
    }

    format!(
      "Read `{name}` bare, like `<% if {name} %>`, or compare it to a literal{}.",
      default_example(&declaration, &format!("{name} == "))
    )
  }

  fn nil_check_offense(&mut self, predicate: &PrismNode, declaration: &StateDeclaration, kind: &str, consequence: &str) {
    let spelled = self.slice_of(predicate);
    let location = self.location_of(predicate);
    let name = declaration.name.clone();

    self.add_offense(
      format!(
        "`{spelled}` reads the {} state `{name}` as a nil check. Only a Nil state can be nil, so it {consequence}. {}compare it to a literal{}, or declare it with a `nil` default.",
        capitalize(kind),
        predicate_advice(kind, &name),
        default_example(declaration, &format!("{name} == "))
      ),
      location,
    );
  }

  fn check_never_falsy(&mut self, predicate: &PrismNode, spelled: &str, answer: &str) -> bool {
    let bare = match prism_bare_read(predicate) {
      Some(bare) => bare,
      None => return false,
    };

    let declaration = match self.resolve(&bare.name) {
      Some(declaration) => declaration,
      None => return false,
    };

    let kind = declaration.declared_kind().to_string();

    if FALSY_STATE_KINDS.contains(&kind.as_str()) {
      return false;
    }

    let location = self.location_of(predicate);

    self.add_offense(
      format!(
        "`{spelled}` reads the {} state `{}` as a presence. Only `nil` and `false` are falsy in Ruby, so the condition is always {answer}. {}compare it to a literal{}, or declare it as a boolean.",
        capitalize(&kind),
        bare.name,
        predicate_advice(&kind, &bare.name),
        default_example(&declaration, &format!("{} == ", bare.name))
      ),
      location,
    );

    true
  }

  fn check_presence_read(&mut self, expression: &str, node: &ERBContentNode) -> bool {
    let bare = match bare_read_name(expression) {
      Some(bare) => bare,
      None => return false,
    };

    let declaration = match self.resolve(&bare) {
      Some(declaration) => declaration,
      None => return false,
    };

    let kind = declaration.declared_kind().to_string();

    if FALSY_STATE_KINDS.contains(&kind.as_str()) {
      return false;
    }

    let attribute_name = self.attribute_name.clone().unwrap_or_default();

    self.add_offense(
      format!(
        "`{attribute_name}=\"<%= {expression} %>\"` reads the {} state `{bare}` as a presence. Only `nil` and `false` are falsy in Ruby, so the attribute could never turn off. {}compare it to a literal{}, or declare it as a boolean.",
        capitalize(&kind),
        predicate_advice(&kind, &bare),
        default_example(&declaration, &format!("{bare} == "))
      ),
      node.location.required(),
    );

    true
  }

  fn check_conditional_chain(&mut self, prism: &PrismNode) {
    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let mut state_driven = false;
    let mut current = Some(prism);

    while let Some(node) = current {
      if !node.is("IfNode") {
        return;
      }

      let predicate = match node.field_one("predicate") {
        Some(predicate) => predicate,
        None => return,
      };

      let spelled = self.slice_of(predicate);

      if self.check_never_falsy(predicate, &spelled, "true") {
        return;
      }

      match self.classify_predicate(predicate, &names, "branch") {
        ReadKind::Reported => return,

        ReadKind::State => {
          state_driven = true;
          current = node.field_one("subsequent");

          continue;
        }

        ReadKind::Other => {
          if state_driven {
            let location = self.location_of(predicate);

            self.add_offense(
              format!(
                "`{spelled}` sits in a state-driven conditional but reads no state. The client resolves every arm, so an arm it cannot answer would never be chosen. Read a state in this arm, or move this branch into its own conditional."
              ),
              location,
            );
          }

          return;
        }
      }
    }
  }

  fn check_case(&mut self, prism: &PrismNode) {
    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let subject = match prism.field_one("predicate") {
      Some(subject) => subject,
      None => return,
    };

    let subject_text = self.slice_of(subject);

    let reads = self.states_read_by(Some(subject), &subject_text, &names);

    if reads.is_empty() {
      return;
    }

    let bare = prism_bare_read(subject);

    let declaration = bare.as_ref().filter(|bare| !bare.predicate).and_then(|bare| self.resolve(&bare.name));

    let declaration = match declaration {
      Some(declaration) => declaration,

      None => {
        let mentioned = bare.as_ref().map(|bare| bare.name.clone()).or_else(|| reads.first().cloned());

        let example = match mentioned {
          Some(mentioned) => format!(", like `case {mentioned}`"),
          None => String::new(),
        };

        let location = self.location_of(subject);

        self.add_offense(
          format!(
            "`case {subject_text}` switches on something other than a bare state read. The client resolves a `case` by looking the state up. Switch on the state itself{example}."
          ),
          location,
        );

        return;
      }
    };

    let kind = declaration.declared_kind().to_string();

    for when in prism.field("conditions") {
      if !when.is("WhenNode") {
        continue;
      }

      let conditions = when.field("conditions");

      let list = conditions.iter().map(|condition| self.slice_of(condition)).collect::<Vec<String>>().join(", ");

      for condition in conditions {
        let comparand_kind = prism_literal_kind(&condition.node_type);

        let comparand_kind = match comparand_kind {
          Some(comparand_kind) => comparand_kind,

          None => {
            let location = self.location_of(condition);

            self.add_offense(
              format!(
                "`when {list}` on the state `{}` has a comparand that is not a literal. The client resolves a `when` by lookup. List literals instead{}.",
                declaration.name,
                default_example(&declaration, "when ")
              ),
              location,
            );

            break;
          }
        };

        if kind != "seeded" && comparand_kind != "nil" && comparand_kind != kind {
          let location = self.location_of(condition);

          self.add_offense(
            format!(
              "`when {list}` compares the {} state `{}` against a literal of another type, so it can never match. Use {} literal in every arm{}.",
              capitalize(&kind),
              declaration.name,
              state_kind_article(&kind),
              default_example(&declaration, "when ")
            ),
            location,
          );

          break;
        }
      }
    }
  }

  fn check_mixed_interpolation(&mut self, node: &HTMLAttributeNode) {
    let children = node.value.as_ref().map(|value| value.children.clone()).unwrap_or_default();

    let outputs: Vec<&ERBContentNode> = children
      .iter()
      .filter_map(|child| match child {
        AnyNode::ERBContentNode(erb) => {
          let tag = erb.tag_opening.as_ref().map(|token| token.value.as_str());

          if tag == Some("<%=") || tag == Some("<%==") {
            Some(erb.as_ref())
          } else {
            None
          }
        }

        _ => None,
      })
      .collect();

    if outputs.len() < 2 {
      return;
    }

    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let output = outputs.into_iter().find(|candidate| {
      let expression = candidate.content.as_ref().map(|token| token.value.as_str()).unwrap_or_default();

      !self.states_read_by(candidate.prism(), expression, &names).is_empty()
    });

    let read = match output {
      Some(output) => output.content.as_ref().map(|token| token.value.trim().to_string()).unwrap_or_default(),
      None => return,
    };

    self.add_offense(
      format!(
        "`{read}` reads a state inside an interpolated attribute that mixes other dynamic parts. A state write cannot supply the other values. Give the state its own attribute, or its own output outside this one."
      ),
      node.location.required(),
    );
  }

  fn classify_predicate(&mut self, predicate: &PrismNode, names: &[String], context: &str) -> ReadKind {
    if predicate.is("ParenthesesNode") {
      let statements = predicate.field_one("body").map(|body| body.field("body")).unwrap_or_default();

      if statements.len() == 1 {
        return self.classify_predicate(&statements[0], names, context);
      }
    }

    if let Some(negated) = prism_negation(predicate) {
      return self.classify_predicate(negated, names, context);
    }

    if predicate.is("AndNode") || predicate.is("OrNode") {
      if let (Some(left), Some(right)) = (predicate.field_one("left"), predicate.field_one("right")) {
        let left_kind = self.classify_predicate(left, names, context);

        if left_kind == ReadKind::Reported {
          return ReadKind::Reported;
        }

        let right_kind = self.classify_predicate(right, names, context);

        if right_kind == ReadKind::Reported {
          return ReadKind::Reported;
        }

        if left_kind == ReadKind::State && right_kind == ReadKind::State {
          return ReadKind::State;
        }

        if left_kind == ReadKind::State || right_kind == ReadKind::State {
          let (server, reader) = if left_kind == ReadKind::State { (right, left) } else { (left, right) };

          let reader_text = self.slice_of(reader);

          let read = self.states_read_by(Some(reader), &reader_text, names).into_iter().next();

          let reads = match read {
            Some(read) => format!("the state `{read}`"),
            None => "a state".to_string(),
          };

          let joiner = if predicate.is("AndNode") { "&&" } else { "||" };
          let offending = self.slice_of(server);
          let location = self.location_of(server);

          self.add_offense(
            format!(
              "`{offending}` is server Ruby inside a condition that also reads {reads}. The client resolves each side of `{joiner}` itself and has no value for this one. Move `{offending}` into its own conditional around this one, or declare a state for it and set it from app code."
            ),
            location,
          );

          return ReadKind::Reported;
        }

        return ReadKind::Other;
      }
    }

    if let Some(bare) = prism_bare_read(predicate) {
      return match self.resolve(&bare.name) {
        Some(_) => ReadKind::State,
        None => ReadKind::Other,
      };
    }

    if let Some(transform_call) = prism_transform_read(predicate) {
      let declaration = match self.resolve(&transform_call.name) {
        Some(declaration) => declaration,
        None => return ReadKind::Other,
      };

      let kind = declaration.declared_kind().to_string();

      if !transform_applies(&transform_call.transform, &kind) {
        let spelled = self.slice_of(predicate);
        let location = self.location_of(predicate);

        let only = STATE_TRANSFORMS.get(transform_call.transform.as_str()).map(|entry| entry.only).unwrap_or("");

        self.add_offense(
          format!(
            "`{spelled}` reads the {} state `{}` with `{}`. Only {only} can be read with `{}`. Compare `{}` itself instead{}.",
            capitalize(&kind),
            transform_call.name,
            transform_call.transform,
            transform_call.transform,
            transform_call.name,
            default_example(&declaration, &format!("{} == ", transform_call.name))
          ),
          location,
        );

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    if let Some(call) = prism_predicate_read(predicate) {
      let declaration = match self.resolve(&call.name) {
        Some(declaration) => declaration,
        None => return ReadKind::Other,
      };

      let kind = declaration.declared_kind().to_string();

      if !predicate_answers(&call.predicate, &kind) {
        let spelled = self.slice_of(predicate);
        let location = self.location_of(predicate);

        let entry = STATE_PREDICATES.get(call.predicate.as_str());
        let only = entry.map(|entry| entry.only).unwrap_or("");

        let suggested = entry.and_then(|entry| entry.kinds).and_then(|kinds| kinds.first().copied()).unwrap_or("seeded");

        self.add_offense(
          format!(
            "`{spelled}` reads the {} state `{}` with `{}`. Only {only} can be read with `{}`. Compare `{}` to a literal instead, or declare it as {} state.",
            capitalize(&kind),
            call.name,
            call.predicate,
            call.predicate,
            call.name,
            state_kind_article(suggested)
          ),
          location,
        );

        return ReadKind::Reported;
      }

      let checks_nil = STATE_PREDICATES
        .get(call.predicate.as_str())
        .is_some_and(|entry| entry.comparand == Some("nil"));

      if checks_nil && !NILABLE_STATE_KINDS.contains(&kind.as_str()) {
        self.nil_check_offense(predicate, &declaration, &kind, "can never match");

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    if let Some((left, right, operator)) = equality_sides(predicate) {
      match self.classify_comparison(predicate, left, right, &operator, names) {
        ReadKind::Other => {}
        resolved => return resolved,
      }
    }

    let spelled = self.slice_of(predicate);
    let reads = self.states_read_by(Some(predicate), &spelled, names);

    if !reads.is_empty() {
      if self.stood_in_content {
        return ReadKind::State;
      }

      let name = reads[0].clone();
      let location = self.location_of(predicate);

      let message = if context == "value" {
        self.computed_value_offense(&spelled, &name)
      } else {
        format!(
          "`{spelled}` computes with the state `{name}`. The client resolves each condition itself and cannot run Ruby to pick a branch. {}",
          self.condition_advice(&name)
        )
      };

      self.add_offense(message, location);

      return ReadKind::Reported;
    }

    ReadKind::Other
  }

  fn classify_comparison(&mut self, predicate: &PrismNode, left: &PrismNode, right: &PrismNode, operator: &str, _names: &[String]) -> ReadKind {
    let left_transform = prism_transform_read(left);
    let right_transform = prism_transform_read(right);

    for (side, call) in [(left, &left_transform), (right, &right_transform)] {
      let call = match call {
        Some(call) => call,
        None => continue,
      };

      let declaration = match self.resolve(&call.name) {
        Some(declaration) => declaration,
        None => continue,
      };

      let kind = declaration.declared_kind().to_string();

      if !transform_applies(&call.transform, &kind) {
        let spelled = self.slice_of(side);
        let location = self.location_of(side);

        let only = STATE_TRANSFORMS.get(call.transform.as_str()).map(|entry| entry.only).unwrap_or("");

        self.add_offense(
          format!(
            "`{spelled}` reads the {} state `{}` with `{}`. Only {only} can be read with `{}`. Compare `{}` itself instead{}.",
            capitalize(&kind),
            call.name,
            call.transform,
            call.transform,
            call.name,
            default_example(&declaration, &format!("{} == ", call.name))
          ),
          location,
        );

        return ReadKind::Reported;
      }
    }

    let ordered = operator != "==" && operator != "!=";

    if let (Some(left_call), Some(right_call)) = (&left_transform, &right_transform) {
      let left_returns = STATE_TRANSFORMS.get(left_call.transform.as_str()).map(|entry| entry.returns).unwrap_or("");

      let right_returns = STATE_TRANSFORMS.get(right_call.transform.as_str()).map(|entry| entry.returns).unwrap_or("");

      let spelled = self.slice_of(predicate);
      let location = self.location_of(predicate);

      if ordered && (left_returns != "integer" || right_returns != "integer") {
        self.add_offense(
          format!(
            "`{spelled}` orders the {} of the state `{}` against the {} of the state `{}`. Ordering compares numbers. Make both sides Integers, or compare them with `==` instead.",
            left_call.transform, left_call.name, right_call.transform, right_call.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      if !ordered && left_returns != right_returns {
        self.add_offense(
          format!(
            "`{spelled}` compares the {} of the state `{}` with the {} of the state `{}`, so it can never match. Compare values of the same kind, or redeclare one of the two states.",
            left_call.transform, left_call.name, right_call.transform, right_call.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    if let Some(transformed) = left_transform.as_ref().or(right_transform.as_ref()) {
      let returns = STATE_TRANSFORMS.get(transformed.transform.as_str()).map(|entry| entry.returns).unwrap_or("");

      let other = if left_transform.is_some() { right } else { left };
      let other_read = prism_bare_read(other);
      let other_declaration = other_read.as_ref().and_then(|read| self.resolve(&read.name));

      let spelled = self.slice_of(predicate);
      let location = self.location_of(predicate);

      if let (Some(other_declaration), Some(other_read)) = (other_declaration, other_read.as_ref()) {
        let other_kind = other_declaration.declared_kind().to_string();

        if other_kind != "seeded" && other_kind != returns {
          self.add_offense(
            format!(
              "`{spelled}` compares the {} of the state `{}` with the {} state `{}`, so it can never match. Compare values of the same kind, or redeclare one of the two states.",
              transformed.transform,
              transformed.name,
              capitalize(&other_kind),
              other_read.name
            ),
            location,
          );

          return ReadKind::Reported;
        }

        return ReadKind::State;
      }

      let other_kind = prism_literal_kind(&other.node_type);

      let other_kind = match other_kind {
        Some(other_kind) => other_kind,

        None => {
          let other_text = self.slice_of(other);

          self.add_offense(
            format!(
              "`{spelled}` compares the {} of the state `{}` against `{other_text}`, which is not a literal. The client resolves a comparison by looking the state up, so it has no value for the other side. Compare it to a literal instead, or declare a state for `{other_text}` and set it from app code.",
              transformed.transform, transformed.name
            ),
            location,
          );

          return ReadKind::Reported;
        }
      };

      if other_kind != returns {
        self.add_offense(
          format!(
            "`{spelled}` compares the {} of the state `{}` against {} literal, so it can never match. Compare it against {} literal instead.",
            transformed.transform,
            transformed.name,
            state_kind_article(other_kind),
            state_kind_article(returns)
          ),
          location,
        );

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    let left_read = prism_bare_read(left);
    let right_read = prism_bare_read(right);
    let left_declaration = left_read.as_ref().and_then(|read| self.resolve(&read.name));
    let right_declaration = right_read.as_ref().and_then(|read| self.resolve(&read.name));

    if let (Some(left_declaration), Some(right_declaration), Some(left_read), Some(right_read)) =
      (&left_declaration, &right_declaration, &left_read, &right_read)
    {
      let left_kind = left_declaration.declared_kind().to_string();
      let right_kind = right_declaration.declared_kind().to_string();

      let spelled = self.slice_of(predicate);
      let location = self.location_of(predicate);

      if ordered && left_kind != "seeded" && right_kind != "seeded" && (left_kind != "integer" || right_kind != "integer") {
        self.add_offense(
          format!(
            "`{spelled}` orders the {} state `{}` against the {} state `{}`. Ordering compares numbers. Make both sides Integers, or compare them with `==` instead.",
            capitalize(&left_kind),
            left_read.name,
            capitalize(&right_kind),
            right_read.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      if !ordered && left_kind != "seeded" && right_kind != "seeded" && left_kind != right_kind {
        self.add_offense(
          format!(
            "`{spelled}` compares the {} state `{}` with the {} state `{}`, so it can never match. Compare values of the same kind, or redeclare one of the two states.",
            capitalize(&left_kind),
            left_read.name,
            capitalize(&right_kind),
            right_read.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    let declaration = left_declaration.clone().or(right_declaration.clone());

    if let Some(declaration) = declaration {
      let comparand = if left_declaration.is_some() { right } else { left };
      let comparand_kind = prism_literal_kind(&comparand.node_type);
      let kind = declaration.declared_kind().to_string();

      let spelled = self.slice_of(predicate);
      let location = self.location_of(predicate);

      let comparand_kind = match comparand_kind {
        Some(comparand_kind) => comparand_kind,

        None => {
          let comparand_text = self.slice_of(comparand);
          let example = default_example(&declaration, &format!("{} == ", declaration.name));

          self.add_offense(
            format!(
              "`{spelled}` compares the state `{}` against `{comparand_text}`, which is not a literal. The client resolves a comparison by looking the state up, so it has no value for the other side. Compare `{}` to a literal{example}, or declare a state for `{comparand_text}` and set it from app code.",
              declaration.name, declaration.name
            ),
            location,
          );

          return ReadKind::Reported;
        }
      };

      if ordered && kind != "seeded" && kind != "integer" {
        self.add_offense(
          format!(
            "`{spelled}` orders the {} state `{}`. Ordering compares numbers. Declare `{}` as an Integer, like `({}: 0)`, or compare it with `==` instead.",
            capitalize(&kind),
            declaration.name,
            declaration.name,
            declaration.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      if ordered && comparand_kind != "integer" {
        self.add_offense(
          format!(
            "`{spelled}` orders the state `{}` against {} literal. Ordering compares numbers. Compare `{}` against an Integer literal, like `{} > 0`.",
            declaration.name,
            state_kind_article(comparand_kind),
            declaration.name,
            declaration.name
          ),
          location,
        );

        return ReadKind::Reported;
      }

      if !ordered && comparand_kind == "nil" && !NILABLE_STATE_KINDS.contains(&kind.as_str()) {
        let consequence = if operator == "!=" { "always matches" } else { "can never match" };

        self.nil_check_offense(predicate, &declaration, &kind, consequence);

        return ReadKind::Reported;
      }

      if !ordered && kind != "seeded" && comparand_kind != "nil" && comparand_kind != kind {
        let consequence = if operator == "==" { "so it can never match" } else { "so it always matches" };

        self.add_offense(
          format!(
            "`{spelled}` compares the {} state `{}` against {} literal, {consequence}. Compare it against {} literal{}.",
            capitalize(&kind),
            declaration.name,
            state_kind_article(comparand_kind),
            state_kind_article(&kind),
            default_example(&declaration, &format!("{} == ", declaration.name))
          ),
          location,
        );

        return ReadKind::Reported;
      }

      return ReadKind::State;
    }

    ReadKind::Other
  }
}

impl Visitor for StateValidReadsVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let name = get_tag_name_from_element(node);
    let previous = self.stood_in_content;

    if let Some(name) = name.as_deref() {
      if STOOD_IN_COMPONENTS.contains(name) {
        self.stood_in_content = true;
      }

      if name == "Fallback" {
        self.stood_in_content = false;
      }
    }

    self.walk_html_element_node(node);

    self.stood_in_content = previous;
  }

  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    let previous = self.render_states.clone();

    self.render_states = node
      .keywords
      .as_ref()
      .map(|keywords| {
        keywords
          .state
          .iter()
          .map(|state| {
            let location = state.location().required();

            (location.start.line as usize, location.start.column as usize)
          })
          .collect()
      })
      .unwrap_or_default();

    self.walk_erb_render_node(node);

    self.render_states = previous;
  }

  fn visit_herb_state_declaration_node(&mut self, node: &HerbStateDeclarationNode) {
    let identity = (node.location.required().start.line as usize, node.location.required().start.column as usize);

    if self.render_states.contains(&identity) {
      return;
    }

    self.walk_herb_state_declaration_node(node);
  }

  fn visit_herb_state_directive_node(&mut self, _node: &HerbStateDirectiveNode) {}

  fn visit_html_attribute_node(&mut self, node: &HTMLAttributeNode) {
    let name = get_attribute_name(node);
    let previous = self.boolean_attribute;
    let previous_name = self.attribute_name.clone();

    self.boolean_attribute = name.as_deref().is_some_and(is_boolean_attribute);
    self.attribute_name = name;

    self.check_mixed_interpolation(node);

    self.walk_html_attribute_node(node);

    self.boolean_attribute = previous;
    self.attribute_name = previous_name;
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let tag = node.tag_opening.as_ref().map(|token| token.value.as_str());

    if tag != Some("<%=") && tag != Some("<%==") {
      return;
    }

    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let expression = node.content.as_ref().map(|token| token.value.trim().to_string()).unwrap_or_default();

    if expression.is_empty() {
      return;
    }

    let reads = self.states_read_by(node.prism(), &expression, &names);

    if reads.is_empty() {
      return;
    }

    if self.boolean_attribute {
      if self.check_presence_read(&expression, node) {
        return;
      }

      if let Some(prism) = node.prism() {
        self.classify_predicate(prism, &names, "branch");
      }

      return;
    }

    if let Some(bare) = bare_read_name(&expression) {
      if self.resolve(&bare).is_some() {
        return;
      }
    }

    if let Some(prism) = node.prism() {
      if self.classify_predicate(prism, &names, "value") != ReadKind::Other {
        return;
      }
    }

    if self.stood_in_content {
      return;
    }

    let message = self.computed_value_offense(&expression, &reads[0]);

    self.add_offense(message, node.location.required());
  }

  fn visit_ruby_literal_node(&mut self, node: &RubyLiteralNode) {
    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let expression = node.content.trim().to_string();

    if expression.is_empty() {
      return;
    }

    let parsed = self.parse_ruby(&expression);
    let reads = self.states_read_by(parsed.as_ref(), &expression, &names);

    if reads.is_empty() {
      return;
    }

    if !self.boolean_attribute {
      if let Some(bare) = bare_read_name(&expression) {
        if self.resolve(&bare).is_some() {
          return;
        }
      }
    }

    let declared = self.declared_kinds(&names);

    if classify_derived_default(&expression, &declared) != DerivedDefault::Mixed {
      return;
    }

    if self.stood_in_content {
      return;
    }

    let message = self.computed_value_offense(&expression, &reads[0]);

    self.add_offense(message, node.location.required());
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    if let Some(prism) = node.prism() {
      if prism.is("UnlessNode") {
        if let Some(predicate) = prism.field_one("predicate") {
          let names = self.states.names_in(&self.stack);

          if !names.is_empty() {
            let spelled = format!("unless {}", self.slice_of(predicate));

            if !self.check_never_falsy(predicate, &spelled, "false") {
              self.classify_predicate(predicate, &names, "branch");
            }
          }
        }
      }
    }

    self.walk_erb_unless_node(node);
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    if let Some(prism) = node.prism() {
      if prism.is("IfNode") {
        self.check_conditional_chain(prism);
      }
    }

    self.walk_erb_if_node(node);
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    if let Some(prism) = node.prism() {
      if prism.is("CaseNode") {
        self.check_case(prism);
      }
    }

    self.walk_erb_case_node(node);
  }
}

impl Rule for HerbStateValidReadsRule {
  fn name(&self) -> &'static str {
    "herb-state-valid-reads"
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
      prism_nodes: true,
      action_view_helpers: true,
      herb_directives: true,
      render_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateValidReadsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value);

    if !states.has_declarations() {
      return Vec::new();
    }

    let mut visitor = StateValidReadsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
      source: result.source.clone(),
      stack: vec![None],
      boolean_attribute: false,
      attribute_name: None,
      stood_in_content: false,
      render_states: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
