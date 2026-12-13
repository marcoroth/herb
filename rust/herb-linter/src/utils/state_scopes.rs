use std::collections::HashMap;

use crate::location::RequiredLocation;
use crate::utils::derived_state::{resolve_derived_states, DerivedState};

use herb::nodes::{AnyNode, DocumentNode, ERBBlockNode, HerbStateDirectiveNode};
use herb::Visitor;

/// One `herb:state` declaration, as the parser records it.
#[derive(Clone, Debug)]
pub struct StateDeclaration {
  pub name: String,
  pub default_source: String,
  pub kind: String,
  pub derived: DerivedState,
}

impl StateDeclaration {
  /// The kind a rule should report, collapsing anything that is not a plain
  /// literal to `seeded`, as `declaredKind` does.
  /// Whether the default derives from other states, matching `isDerived`.
  pub fn is_derived(&self) -> bool {
    matches!(self.derived, DerivedState::Derived { .. })
  }

  pub fn declared_kind(&self) -> &str {
    if let DerivedState::Derived { kind } = &self.derived {
      return kind;
    }

    match self.kind.as_str() {
      "boolean" | "integer" | "string" | "symbol" | "nil" => self.kind.as_str(),
      _ => "seeded",
    }
  }
}

/// `herb:state` declarations keyed by the scope that introduced them, so a
/// lookup walks outward from the innermost ERB block.
///
/// Scopes are identified by the block's source span, since the collector and
/// its readers walk the same tree.
#[derive(Default)]
pub struct StateScopeMap {
  scopes: HashMap<Option<(usize, usize)>, HashMap<String, StateDeclaration>>,
}

impl StateScopeMap {
  pub fn collect(root: &DocumentNode) -> Self {
    let mut collector = StateScopeCollector {
      map: Self::default(),
      stack: vec![None],
    };

    collector.visit_document_node(root);

    collector.map
  }

  pub fn has_declarations(&self) -> bool {
    self.scopes.values().any(|declarations| !declarations.is_empty())
  }

  fn declare(&mut self, scope: Option<(usize, usize)>, declaration: StateDeclaration) {
    self.scopes.entry(scope).or_default().entry(declaration.name.clone()).or_insert(declaration);
  }

  /// The innermost declaration of `name` visible from the given scope stack.
  pub fn resolve(&self, stack: &[Option<(usize, usize)>], name: &str) -> Option<&StateDeclaration> {
    stack
      .iter()
      .rev()
      .find_map(|scope| self.scopes.get(scope).and_then(|declarations| declarations.get(name)))
  }

  pub fn names_in(&self, stack: &[Option<(usize, usize)>]) -> Vec<String> {
    let mut collected: Vec<String> = Vec::new();

    for scope in stack {
      if let Some(declarations) = self.scopes.get(scope) {
        for name in declarations.keys() {
          if !collected.contains(name) {
            collected.push(name.clone());
          }
        }
      }
    }

    collected
  }

  /// Every declaration in the template, regardless of scope.
  pub fn all_declarations(&self) -> Vec<StateDeclaration> {
    self.scopes.values().flat_map(|declarations| declarations.values().cloned()).collect()
  }

  pub fn all_names(&self) -> Vec<String> {
    let mut collected: Vec<String> = Vec::new();

    for declarations in self.scopes.values() {
      for name in declarations.keys() {
        if !collected.contains(name) {
          collected.push(name.clone());
        }
      }
    }

    collected
  }
}

/// The scope key an ERB block contributes, matching how readers identify it.
pub fn block_scope(node: &ERBBlockNode) -> Option<(usize, usize)> {
  Some((node.location.required().start.line as usize, node.location.required().start.column as usize))
}

struct StateScopeCollector {
  map: StateScopeMap,
  stack: Vec<Option<(usize, usize)>>,
}

impl Visitor for StateScopeCollector {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_herb_state_directive_node(&mut self, node: &HerbStateDirectiveNode) {
    let scope = self.stack.last().copied().flatten();

    let entries: Vec<(String, String, String)> = node
      .states
      .iter()
      .filter_map(|state| match state {
        AnyNode::HerbStateDeclarationNode(declaration) => {
          let name = declaration.name.as_ref().filter(|name| !name.value.is_empty())?;

          let default_source = declaration.default_value.as_ref().map(|value| value.content.clone()).unwrap_or_default();

          Some((name.value.clone(), default_source, declaration.kind.clone()))
        }

        _ => None,
      })
      .collect();

    for ((name, default_source, kind), derived) in entries.iter().zip(resolve_derived_states(&entries)) {
      self.map.declare(
        scope,
        StateDeclaration {
          name: name.clone(),
          default_source: default_source.clone(),
          kind: kind.clone(),
          derived,
        },
      );
    }

    self.walk_herb_state_directive_node(node);
  }
}
