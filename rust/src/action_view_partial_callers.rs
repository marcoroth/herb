use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use crate::action_view_partial_index::StrictLocal;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CallSiteKind {
  Render,
  Layout,
  Declaration,
}

impl CallSiteKind {
  pub fn as_str(&self) -> &'static str {
    match self {
      CallSiteKind::Render => "render",
      CallSiteKind::Layout => "layout",
      CallSiteKind::Declaration => "declaration",
    }
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CallSiteLocation {
  pub line: u32,
  pub column: u32,
}

#[derive(Clone, Debug)]
pub struct PartialCallSite {
  pub caller: String,
  pub locals: Vec<String>,
  pub ancestors: Vec<String>,
  pub via: Option<CallSiteKind>,
  pub location: Option<CallSiteLocation>,
}

#[derive(Clone, Debug)]
pub struct InferredSignature {
  pub locals: Vec<StrictLocal>,
  pub call_site_count: usize,
  pub keyword_rest: bool,
}

#[derive(Clone, Debug)]
pub struct CallFrame {
  pub file: String,
  pub ancestors: Vec<String>,
  pub via: CallSiteKind,
  pub location: Option<CallSiteLocation>,
}

#[derive(Clone, Debug, Default)]
pub struct AncestorChain {
  pub tags: Vec<String>,
  pub frames: Vec<CallFrame>,
  pub occurrences: usize,
}

#[derive(Clone, Debug, Default)]
pub struct PartialContext {
  pub chains: Vec<AncestorChain>,
  pub resolved: bool,
}

pub const MAX_ANCESTOR_CHAINS: usize = 32;

pub fn empty_chain() -> AncestorChain {
  AncestorChain {
    tags: Vec::new(),
    frames: Vec::new(),
    occurrences: 1,
  }
}

fn unresolved_context() -> PartialContext {
  PartialContext {
    chains: Vec::new(),
    resolved: false,
  }
}

fn document_root_context() -> PartialContext {
  PartialContext {
    chains: vec![empty_chain()],
    resolved: true,
  }
}

#[derive(Debug, Default)]
pub struct PartialCallerIndex {
  call_sites: HashMap<String, Vec<PartialCallSite>>,
  document_roots: HashSet<String>,
  unresolved_renders: HashMap<String, usize>,
  skipped_files: HashSet<String>,
  contexts: Mutex<HashMap<String, PartialContext>>,
}

impl Clone for PartialCallerIndex {
  fn clone(&self) -> Self {
    Self {
      call_sites: self.call_sites.clone(),
      document_roots: self.document_roots.clone(),
      unresolved_renders: self.unresolved_renders.clone(),
      skipped_files: self.skipped_files.clone(),
      contexts: Mutex::new(HashMap::new()),
    }
  }
}

impl PartialCallerIndex {
  pub fn new(
    call_sites: HashMap<String, Vec<PartialCallSite>>,
    document_roots: HashSet<String>,
    unresolved_renders: HashMap<String, usize>,
    skipped_files: HashSet<String>,
  ) -> Self {
    Self {
      call_sites,
      document_roots,
      unresolved_renders,
      skipped_files,
      contexts: Mutex::new(HashMap::new()),
    }
  }

  pub fn unresolved_render_count(&self) -> usize {
    self.unresolved_renders.values().sum()
  }

  pub fn skipped_file_count(&self) -> usize {
    self.skipped_files.len()
  }

  pub fn is_complete(&self) -> bool {
    self.unresolved_renders.is_empty() && self.skipped_files.is_empty()
  }

  pub fn callers_of(&self, partial_file: &str) -> &[PartialCallSite] {
    match self.call_sites.get(partial_file) {
      Some(call_sites) => call_sites,
      None => &[],
    }
  }

  pub fn replace_calls_from(&mut self, caller: &str, sites: HashMap<String, Vec<PartialCallSite>>, unresolved: usize) -> bool {
    let mut changed = self.replace_unresolved_from(caller, unresolved);

    let partial_files: Vec<String> = self.call_sites.keys().cloned().collect();

    for partial_file in partial_files {
      let call_sites = &self.call_sites[&partial_file];
      let remaining: Vec<PartialCallSite> = call_sites.iter().filter(|call_site| call_site.caller != caller).cloned().collect();

      if remaining.len() == call_sites.len() {
        continue;
      }

      changed = true;

      if remaining.is_empty() {
        self.call_sites.remove(&partial_file);
      } else {
        self.call_sites.insert(partial_file, remaining);
      }
    }

    for (partial_file, call_sites) in sites {
      if call_sites.is_empty() {
        continue;
      }

      changed = true;
      self.call_sites.entry(partial_file).or_default().extend(call_sites);
    }

    if changed {
      self.contexts.lock().expect("context cache poisoned").clear();
    }

    changed
  }

  fn replace_unresolved_from(&mut self, caller: &str, unresolved: usize) -> bool {
    let previous = self.unresolved_renders.get(caller).copied().unwrap_or(0);

    if previous == unresolved {
      return false;
    }

    if unresolved == 0 {
      self.unresolved_renders.remove(caller);
    } else {
      self.unresolved_renders.insert(caller.to_string(), unresolved);
    }

    true
  }

  pub fn remove_calls_to(&mut self, partial_file: &str) -> bool {
    if self.call_sites.remove(partial_file).is_none() {
      return false;
    }

    self.contexts.lock().expect("context cache poisoned").clear();

    true
  }

  pub fn infer_signature(&self, partial_file: &str) -> InferredSignature {
    let callers = self.callers_of(partial_file);
    let mut names: Vec<String> = Vec::new();

    for call_site in callers {
      for local in &call_site.locals {
        if !names.contains(local) {
          names.push(local.clone());
        }
      }
    }

    names.sort();

    InferredSignature {
      locals: names
        .into_iter()
        .map(|name| StrictLocal {
          name,
          required: false,
          default_source: None,
        })
        .collect(),
      call_site_count: callers.len(),
      keyword_rest: !self.is_complete(),
    }
  }

  pub fn context_of(&self, file: &str) -> PartialContext {
    if let Some(cached) = self.contexts.lock().expect("context cache poisoned").get(file) {
      return cached.clone();
    }

    let context = self.resolve_context(file, &mut HashSet::new());

    self.contexts.lock().expect("context cache poisoned").insert(file.to_string(), context.clone());

    context
  }

  fn resolve_context(&self, file: &str, visiting: &mut HashSet<String>) -> PartialContext {
    if self.document_roots.contains(file) {
      return document_root_context();
    }

    if visiting.contains(file) {
      return unresolved_context();
    }

    let call_sites = self.callers_of(file);

    if call_sites.is_empty() {
      return unresolved_context();
    }

    visiting.insert(file.to_string());

    let call_sites = call_sites.to_vec();
    let mut chains: Vec<AncestorChain> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut resolved = true;

    for call_site in &call_sites {
      let parent = self.resolve_context(&call_site.caller, visiting);

      if !parent.resolved {
        resolved = false;
      }

      let frame = frame_for(call_site);
      let prefixes = if parent.chains.is_empty() { vec![empty_chain()] } else { parent.chains };

      for prefix in prefixes {
        let mut tags = prefix.tags.clone();
        tags.extend(call_site.ancestors.iter().cloned());

        let key = tags.join(">");

        if let Some(&index) = by_key.get(&key) {
          chains[index].occurrences += prefix.occurrences;

          continue;
        }

        if chains.len() >= MAX_ANCESTOR_CHAINS {
          resolved = false;

          break;
        }

        let mut frames = prefix.frames.clone();
        frames.push(frame.clone());

        by_key.insert(key, chains.len());
        chains.push(AncestorChain {
          tags,
          frames,
          occurrences: prefix.occurrences,
        });
      }
    }

    visiting.remove(file);

    PartialContext { chains, resolved }
  }

  pub fn len(&self) -> usize {
    self.call_sites.len()
  }

  pub fn is_empty(&self) -> bool {
    self.call_sites.is_empty()
  }
}

fn frame_for(call_site: &PartialCallSite) -> CallFrame {
  CallFrame {
    file: call_site.caller.clone(),
    ancestors: call_site.ancestors.clone(),
    via: call_site.via.unwrap_or(CallSiteKind::Render),
    location: call_site.location,
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AncestorVerdict {
  Always,
  Never,
  Mixed,
  Unknown,
}

pub fn ancestor_verdict(context: &PartialContext, local_ancestors: &[String], tag_names: &[&str]) -> AncestorVerdict {
  let inside = |chain: &[String]| chain.iter().any(|tag| tag_names.contains(&tag.as_str()));

  if inside(local_ancestors) {
    return AncestorVerdict::Always;
  }

  if context.chains.is_empty() {
    return AncestorVerdict::Unknown;
  }

  let matches = context.chains.iter().filter(|chain| inside(&chain.tags)).count();

  if matches == context.chains.len() {
    return AncestorVerdict::Always;
  }

  if matches > 0 {
    return AncestorVerdict::Mixed;
  }

  if context.resolved {
    AncestorVerdict::Never
  } else {
    AncestorVerdict::Unknown
  }
}

pub fn closest_ancestor<'context>(context: &'context PartialContext, local_ancestors: &'context [String], tag_names: &[&str]) -> Option<&'context str> {
  let innermost = |chain: &'context [String]| chain.iter().rev().find(|tag| tag_names.contains(&tag.as_str())).map(|tag| tag.as_str());

  if let Some(local) = innermost(local_ancestors) {
    return Some(local);
  }

  context.chains.iter().find_map(|chain| innermost(&chain.tags))
}

pub fn strict_locals_declaration(signature: &InferredSignature) -> String {
  let mut parameters: Vec<String> = signature
    .locals
    .iter()
    .map(|local| {
      if local.required {
        format!("{}:", local.name)
      } else {
        format!("{}: nil", local.name)
      }
    })
    .collect();

  if signature.keyword_rest {
    parameters.push("**".to_string());
  }

  format!("<%# locals: ({}) %>", parameters.join(", "))
}
