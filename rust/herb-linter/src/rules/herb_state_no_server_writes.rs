use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::counted_folds::{collect_counted_folds, node_identity, CountedFold};
use crate::utils::derived_state::mentions_any_state;
use crate::utils::state_scopes::{block_scope, StateScopeMap};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

use std::collections::HashMap;

pub struct HerbStateNoServerWritesRule;

const WRITE_NODE_TYPES: &[&str] = &[
  "LocalVariableWriteNode",
  "LocalVariableOperatorWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableAndWriteNode",
  "LocalVariableTargetNode",
];

/// The state names a Ruby expression assigns to.
fn assigned_names(prism: &herb::prism::PrismNode, states: &[String]) -> Vec<String> {
  let mut assigned: Vec<String> = Vec::new();

  walk_prism(prism, &mut |node| {
    if WRITE_NODE_TYPES.contains(&node.node_type.as_str()) {
      if let Some(name) = node.name.as_ref() {
        if states.contains(name) && !assigned.contains(name) {
          assigned.push(name.clone());
        }
      }
    }

    true
  });

  assigned
}

struct CountRead {
  name: String,
  location: herb::Location,
  order: usize,
  blocks: Vec<(usize, usize)>,
}

struct StateNoServerWritesVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: StateScopeMap,
  folds: Vec<CountedFold>,
  fold_orders: HashMap<usize, usize>,
  reads: Vec<CountRead>,
  counted: Vec<String>,
  stack: Vec<Option<(usize, usize)>>,
  order: usize,
}

impl StateNoServerWritesVisitor {
  fn fold_index(&self, identity: (usize, usize)) -> Option<usize> {
    self.folds.iter().position(|fold| fold.anchor == identity)
  }

  fn report_count_reads(&mut self) {
    let mut offenses = Vec::new();

    for (index, fold) in self.folds.iter().enumerate() {
      let fold_order = self.fold_orders.get(&index).copied().unwrap_or(0);

      for read in &self.reads {
        if read.name != fold.name {
          continue;
        }

        if read.order < fold_order {
          offenses.push(UnboundOffense::new(
            self.rule_name,
            format!(
              "`{}` is read before its count is complete. The server renders that read mid-count and the client cannot keep it current. Move the read below the loop that counts `{}`.",
              fold.name, fold.name
            ),
            read.location.clone(),
          ));

          continue;
        }

        if fold.block.is_some_and(|block| read.blocks.contains(&block)) {
          offenses.push(UnboundOffense::new(
            self.rule_name,
            format!(
              "`{}` is read inside the loop that counts it. The count is complete only after the loop. Move the read below the loop.",
              fold.name
            ),
            read.location.clone(),
          ));
        }
      }
    }

    self.offenses.extend(offenses);
  }

  fn check_fold(&mut self, index: usize) {
    let (name, by, assignment_location) = {
      let fold = &self.folds[index];

      (fold.name.clone(), fold.by, fold.assignment_location.clone())
    };

    if self.states.resolve(&self.stack, &name).is_none() {
      return;
    }

    let spelled = format!("{name} += {by}");

    let region = match self.states.resolve(&[None], &name) {
      Some(region) => region.clone(),

      None => {
        self.offenses.push(UnboundOffense::new(
          self.rule_name,
          format!(
            "`{spelled}` counts into `{name}`, which is an item state. A count lives once per region, not once per item. Declare `{name}` at the top of the template, outside the loop."
          ),
          assignment_location,
        ));

        return;
      }
    };

    if region.is_derived() {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!(
          "`{spelled}` counts into `{name}`, which is derived from `{}`. A state is either derived or counted, never both. Drop the derivation from `{name}`, or count into a second state.",
          region.default_source
        ),
        assignment_location,
      ));

      return;
    }

    let kind = region.declared_kind().to_string();

    if kind != "integer" {
      let capitalized = {
        let mut characters = kind.chars();

        match characters.next() {
          Some(first) => first.to_uppercase().collect::<String>() + characters.as_str(),
          None => kind.to_string(),
        }
      };

      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!("`{spelled}` counts into the {capitalized} state `{name}`. A count is a number. Declare `{name}` as an Integer, like `({name}: 0)`."),
        assignment_location,
      ));

      return;
    }

    let counted_earlier = self.folds.iter().enumerate().any(|(other, fold)| {
      other != index && fold.name == name && self.fold_orders.get(&other).copied().unwrap_or(usize::MAX) < self.fold_orders.get(&index).copied().unwrap_or(0)
    });

    if counted_earlier {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!("`{name}` is counted twice. One state holds one count. Declare a second state for the second count."),
        assignment_location,
      ));
    }
  }

  fn track_reads(&mut self, content: &str, location: &herb::Location) {
    if self.counted.is_empty() || content.is_empty() {
      return;
    }

    for name in self.counted.clone() {
      if !mentions_any_state(content, &[name.clone()]) {
        continue;
      }

      self.order += 1;

      self.reads.push(CountRead {
        name,
        location: location.clone(),
        order: self.order,
        blocks: self.stack.iter().filter_map(|entry| *entry).collect(),
      });
    }
  }

  fn content_of(token: &Option<herb::Token>) -> String {
    token.as_ref().map(|token| token.value.clone()).unwrap_or_default()
  }
}

impl Visitor for StateNoServerWritesVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    if let Some(index) = self.fold_index(node_identity(node.location.required_ref())) {
      self.order += 1;
      self.fold_orders.insert(index, self.order);
      self.check_fold(index);

      return;
    }

    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());
    self.walk_erb_if_node(node);
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());
    self.walk_erb_unless_node(node);
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());
    self.walk_erb_case_node(node);
  }

  fn visit_erb_when_node(&mut self, node: &ERBWhenNode) {
    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());
    self.walk_erb_when_node(node);
  }

  fn visit_erb_content_node(&mut self, node: &ERBContentNode) {
    let tag = Self::content_of(&node.tag_opening);

    if tag != "<%" && tag != "<%=" && tag != "<%==" {
      return;
    }

    if let Some(index) = self.fold_index(node_identity(node.location.required_ref())) {
      self.order += 1;
      self.fold_orders.insert(index, self.order);
      self.check_fold(index);

      return;
    }

    let content = Self::content_of(&node.content);

    self.track_reads(&content, node.location.required_ref());

    let names = self.states.names_in(&self.stack);

    if names.is_empty() {
      return;
    }

    let prism = match node.prism() {
      Some(prism) => prism,
      None => return,
    };

    let assigned = assigned_names(prism, &names);

    if assigned.is_empty() {
      return;
    }

    let trimmed = content.trim();
    let assigned_name = &assigned[0];

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      format!(
        "`{tag} {trimmed} %>` assigns the state `{assigned_name}`. The client never sees a server-side write, so the value it holds would drift from the one the server rendered. Seed the initial value in the declaration, derive it from other states, count items with `{assigned_name} += 1` behind a state condition in a keyed loop, or write it at runtime with `data-herb-set` or `state.set`."
      ),
      node.location.required(),
    ));
  }
}

impl Rule for HerbStateNoServerWritesRule {
  fn name(&self) -> &'static str {
    "herb-state-no-server-writes"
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
      prism_nodes: true,
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateNoServerWritesRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value);

    if !states.has_declarations() {
      return Vec::new();
    }

    let folds = collect_counted_folds(&result.value, &states);
    let counted: Vec<String> = folds.iter().map(|fold| fold.name.clone()).collect();

    let mut visitor = StateNoServerWritesVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
      folds,
      fold_orders: HashMap::new(),
      reads: Vec::new(),
      counted,
      stack: vec![None],
      order: 0,
    };

    visitor.visit_document_node(&result.value);
    visitor.report_count_reads();

    visitor.offenses
  }
}
