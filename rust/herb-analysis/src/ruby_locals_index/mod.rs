pub mod local;
pub mod named_reference;
pub mod offset_table;
pub mod reference_collector;

use std::collections::BTreeSet;

use herb::herb::{parse_with_options, ParserOptions};
use herb::location::Location;
use herb::nodes::AnyNode;

pub use local::Local;
pub use named_reference::NamedReference;
pub use offset_table::OffsetTable;
pub use reference_collector::ReferenceCollector;

const KEYWORD_KIND: &str = "keyword";

#[derive(Debug, Default)]
pub struct RubyLocalsIndex {
  pub locals: Vec<Local>,
  pub assignment_names: BTreeSet<String>,
}

impl RubyLocalsIndex {
  pub fn from_source(source: &str) -> Self {
    let options = ParserOptions {
      prism_program: true,
      strict_locals: true,
      herb_directives: true,
      ..Default::default()
    };

    let Ok(result) = parse_with_options(source, &options) else {
      return Self::default();
    };

    Self::from_document(&result.value, source)
  }

  pub fn from_document(document: &herb::nodes::DocumentNode, source: &str) -> Self {
    let Some(program) = document.prism() else {
      return Self::default();
    };

    let offsets = OffsetTable::new(source);
    let references = ReferenceCollector::new(program);

    let mut locals = strict_locals(document, &references, &offsets);
    locals.extend(block_locals(document, &references, &offsets));
    locals.extend(state_locals(document, &references, &offsets));

    Self {
      locals,
      assignment_names: references.assignments.iter().map(|reference| reference.name.clone()).collect(),
    }
  }

  pub fn at(&self, line: u32, column: u32) -> Option<&Local> {
    self
      .locals
      .iter()
      .filter(|local| local.locations().iter().any(|location| covers(location, line, column)))
      .reduce(|a, b| if encloses(&b.declaration, &a.declaration) { a } else { b })
  }

  pub fn find(&self, name: &str) -> Option<&Local> {
    self.locals.iter().find(|local| local.name == name)
  }

  pub fn names(&self) -> BTreeSet<String> {
    self.locals.iter().map(|local| local.name.clone()).collect()
  }
}

fn covers(location: &Location, line: u32, column: u32) -> bool {
  if line < location.start.line || line > location.end.line {
    return false;
  }

  if line == location.start.line && column < location.start.column {
    return false;
  }

  if line == location.end.line && column > location.end.column {
    return false;
  }

  true
}

fn encloses(outer: &Location, inner: &Location) -> bool {
  covers(outer, inner.start.line, inner.start.column) && covers(outer, inner.end.line, inner.end.column)
}

fn strict_locals(document: &herb::nodes::DocumentNode, references: &ReferenceCollector, offsets: &OffsetTable) -> Vec<Local> {
  let blocks = block_locations(document);

  declarations(document)
    .into_iter()
    .map(|(name, location)| {
      let claimed: BTreeSet<usize> = references
        .parameters
        .iter()
        .chain(references.assignments.iter())
        .filter(|binding| binding.name == name)
        .flat_map(|binding| {
          let scope = innermost_enclosing(&blocks, &offsets.location_for(binding));

          reads_in_scope(binding, references, offsets, scope, true)
        })
        .map(|read| read.start_offset)
        .collect();

      let mut usages: Vec<&NamedReference> = references
        .bare_calls
        .iter()
        .chain(references.local_reads.iter())
        .filter(|usage| usage.name == name && !claimed.contains(&usage.start_offset))
        .collect();

      usages.sort_by_key(|usage| usage.start_offset);

      Local::new(name, location, usages.into_iter().map(|usage| offsets.location_for(usage)).collect())
    })
    .collect()
}

fn declarations(document: &herb::nodes::DocumentNode) -> Vec<(String, Location)> {
  let mut found = Vec::new();

  for child in &document.children {
    let AnyNode::ERBStrictLocalsNode(node) = child else {
      continue;
    };

    for local in &node.locals {
      if let Some(declaration) = declaration_for(local) {
        found.push(declaration);
      }
    }
  }

  found
}

fn declaration_for(local: &AnyNode) -> Option<(String, Location)> {
  let AnyNode::RubyParameterNode(parameter) = local else {
    return None;
  };

  if parameter.kind != KEYWORD_KIND {
    return None;
  }

  let token = parameter.name.as_ref()?;
  let name = token.value.clone();
  let start = token.location?.start;

  Some((
    name.clone(),
    Location::from(start.line, start.column, start.line, start.column + name.len() as u32),
  ))
}

fn block_locals(document: &herb::nodes::DocumentNode, references: &ReferenceCollector, offsets: &OffsetTable) -> Vec<Local> {
  let blocks = block_locations(document);
  let strict_names: BTreeSet<String> = declarations(document).into_iter().map(|(name, _)| name).collect();

  references
    .parameters
    .iter()
    .chain(references.assignments.iter())
    .map(|reference| {
      let location = offsets.location_for(reference);
      let scope = innermost_enclosing(&blocks, &location);

      let usages = reads_in_scope(reference, references, offsets, scope, strict_names.contains(&reference.name));

      Local::new(
        reference.name.clone(),
        location,
        usages.into_iter().map(|usage| offsets.location_for(usage)).collect(),
      )
    })
    .collect()
}

fn reads_in_scope<'a>(
  binding: &NamedReference,
  references: &'a ReferenceCollector,
  offsets: &OffsetTable,
  scope: Option<&Location>,
  strict: bool,
) -> Vec<&'a NamedReference> {
  references
    .local_reads
    .iter()
    .filter(|read| read.name == binding.name)
    .filter(|read| !strict || reads_after(binding, read, references))
    .filter(|read| scope.is_none_or(|scope| encloses(scope, &offsets.location_for(read))))
    .collect()
}

fn reads_after(binding: &NamedReference, read: &NamedReference, references: &ReferenceCollector) -> bool {
  let shadowed = &references.shadowed_offsets;

  read.start_offset > binding.start_offset && shadowed.contains(&read.start_offset) == shadowed.contains(&binding.start_offset)
}

fn block_locations(document: &herb::nodes::DocumentNode) -> Vec<Location> {
  let mut found = Vec::new();

  for child in &document.children {
    collect_block_locations(child, &mut found);
  }

  found
}

fn collect_block_locations(node: &AnyNode, found: &mut Vec<Location>) {
  if matches!(node, AnyNode::ERBBlockNode(_) | AnyNode::ERBIterationBlockNode(_)) {
    if let Some(location) = node.location() {
      found.push(*location);
    }
  }

  for child in any_children(node) {
    collect_block_locations(child, found);
  }
}

fn any_children(node: &AnyNode) -> Vec<&AnyNode> {
  match node {
    AnyNode::DocumentNode(inner) => inner.children.iter().collect(),
    AnyNode::HTMLElementNode(inner) => inner.body.iter().collect(),
    AnyNode::HTMLAttributeValueNode(inner) => inner.children.iter().collect(),
    AnyNode::ERBIfNode(inner) => inner.statements.iter().collect(),
    AnyNode::ERBUnlessNode(inner) => inner.statements.iter().collect(),
    AnyNode::ERBCaseNode(inner) => inner.children.iter().collect(),
    AnyNode::ERBBlockNode(inner) => inner.body.iter().collect(),
    AnyNode::ERBIterationBlockNode(inner) => inner.body.iter().collect(),
    AnyNode::ERBRenderNode(inner) => inner.body.iter().collect(),
    _ => Vec::new(),
  }
}

fn state_locals(document: &herb::nodes::DocumentNode, references: &ReferenceCollector, offsets: &OffsetTable) -> Vec<Local> {
  let mut found = Vec::new();

  for child in &document.children {
    collect_state_locals(child, references, offsets, &mut found);
  }

  found
}

fn collect_state_locals(node: &AnyNode, references: &ReferenceCollector, offsets: &OffsetTable, found: &mut Vec<Local>) {
  if let AnyNode::HerbStateDirectiveNode(inner) = node {
    let Some(directive_location) = inner.location else {
      return;
    };

    for state in &inner.states {
      let AnyNode::HerbStateDeclarationNode(declaration) = state else {
        continue;
      };

      let Some(ref token) = declaration.name else {
        continue;
      };

      let name = token.value.clone();
      let predicate = format!("{name}?");
      let usages = references
        .bare_calls
        .iter()
        .filter(|call| call.name == name || call.name == predicate)
        .map(|call| offsets.location_for(call))
        .collect();

      found.push(Local::new(name, directive_location, usages));
    }
  }

  for child in any_children(node) {
    collect_state_locals(child, references, offsets, found);
  }
}

fn innermost_enclosing<'a>(locations: &'a [Location], inner: &Location) -> Option<&'a Location> {
  locations
    .iter()
    .filter(|location| encloses(location, inner))
    .reduce(|a, b| if encloses(b, a) { a } else { b })
}
