use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::location::RequiredLocation;
use crate::rules::prism_rule_utils::render_partial_expression;
use crate::utils::erb_utils::is_output_render;
use crate::utils::tag_utils::get_tag_local_name;

use herb::action_view_partial_callers::{CallSiteKind, CallSiteLocation, PartialCallSite, PartialCallerIndex};
use herb::action_view_partial_index::outranks_template;
use herb::action_view_partial_index::PartialIndex;
use herb::action_view_partial_resolution::{layout_candidates_for, template_name_for_file, TEMPLATE_GLOB_PATTERN};
use herb::nodes::{AnyNode, ERBRenderNode, ERBYieldNode, HTMLElementNode};
use herb::Visitor;

const RENDER_MARKER: &str = "render";
const YIELD_MARKER: &str = "yield";
const YIELD_KEYWORD: &str = "yield";
const PROJECT_ROOT: &str = ".";

fn parser_options() -> herb::ParserOptions {
  herb::ParserOptions {
    render_nodes: true,
    prism_nodes: true,
    action_view_helpers: true,
    ..Default::default()
  }
}

fn template_patterns(view_root: &str, include: &[String]) -> Vec<String> {
  let base = if view_root == PROJECT_ROOT {
    format!("**/{TEMPLATE_GLOB_PATTERN}")
  } else {
    format!("{view_root}/**/{TEMPLATE_GLOB_PATTERN}")
  };

  std::iter::once(base).chain(include.iter().cloned()).collect()
}

fn templates_in(project_path: &Path, view_root: &str, include: &[String]) -> Vec<String> {
  herb_config::glob::glob(&template_patterns(view_root, include), project_path, &[] as &[String])
}

struct RenderSite {
  node: ERBRenderNode,
  ancestors: Vec<String>,
}

pub struct YieldSite {
  pub ancestors: Vec<String>,
  pub location: Option<CallSiteLocation>,
}

#[derive(Default)]
struct TemplateScanner {
  sites: Vec<RenderSite>,
  yields: Vec<YieldSite>,
  stack: Vec<String>,
  is_document_root: bool,
}

fn is_bare_yield(node: &ERBYieldNode) -> bool {
  node.content.as_ref().is_some_and(|content| content.value.trim() == YIELD_KEYWORD)
}

fn call_site_location(location: &herb::Location) -> CallSiteLocation {
  CallSiteLocation {
    line: location.start.line,
    column: location.start.column,
  }
}

impl Visitor for TemplateScanner {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let tag_name = get_tag_local_name(node);

    if tag_name.as_deref() == Some("html") {
      self.is_document_root = true;
    }

    match tag_name {
      Some(tag_name) => {
        self.stack.push(tag_name);
        self.walk_html_element_node(node);
        self.stack.pop();
      }
      None => self.walk_html_element_node(node),
    }
  }

  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    self.sites.push(RenderSite {
      node: node.clone(),
      ancestors: self.stack.clone(),
    });

    self.walk_erb_render_node(node);
  }

  fn visit_erb_yield_node(&mut self, node: &ERBYieldNode) {
    if is_bare_yield(node) {
      self.yields.push(YieldSite {
        ancestors: self.stack.clone(),
        location: Some(call_site_location(node.location.required_ref())),
      });
    }

    self.walk_erb_yield_node(node);
  }
}

fn locals_passed_by(node: &ERBRenderNode) -> Vec<String> {
  let keywords = match node.keywords.as_ref() {
    Some(keywords) => keywords,
    None => return Vec::new(),
  };

  keywords
    .locals
    .iter()
    .filter_map(|local| match local {
      AnyNode::RubyRenderLocalNode(local) => local.name.as_ref().map(|name| name.value.clone()).filter(|name| !name.is_empty()),
      _ => None,
    })
    .collect()
}

fn partial_name_rendered_by(node: &ERBRenderNode) -> Option<String> {
  let call = node.prism()?;

  if !is_output_render(node) {
    return None;
  }

  let expression = render_partial_expression(call)?;

  if !expression.node.is("StringNode") {
    return None;
  }

  expression.node.unescaped.clone()
}

pub struct CollectedCallSites {
  pub unresolved: usize,
  pub is_document_root: bool,
  pub yields: Vec<YieldSite>,
}

fn nothing_collected() -> CollectedCallSites {
  CollectedCallSites {
    unresolved: 0,
    is_document_root: false,
    yields: Vec::new(),
  }
}

pub fn collect_call_sites(partials: &PartialIndex, file: &str, source: &str, call_sites: &mut HashMap<String, Vec<PartialCallSite>>) -> CollectedCallSites {
  if !source.contains(RENDER_MARKER) && !source.contains(YIELD_MARKER) {
    return nothing_collected();
  }

  let result = match herb::parse_with_options(source, &parser_options()) {
    Ok(result) => result,
    Err(_) => return nothing_collected(),
  };

  let mut scanner = TemplateScanner::default();
  scanner.visit_document_node(&result.value);

  let mut unresolved = 0;

  for site in &scanner.sites {
    let name = match partial_name_rendered_by(&site.node) {
      Some(name) => name,
      None => {
        unresolved += 1;
        continue;
      }
    };

    let declaration = match partials.lookup(&name, Some(file)) {
      Some(declaration) => declaration,
      None => {
        unresolved += 1;
        continue;
      }
    };

    call_sites.entry(declaration.file.clone()).or_default().push(PartialCallSite {
      caller: file.to_string(),
      locals: locals_passed_by(&site.node),
      ancestors: site.ancestors.clone(),
      via: Some(CallSiteKind::Render),
      location: Some(call_site_location(site.node.location.required_ref())),
    });
  }

  CollectedCallSites {
    unresolved,
    is_document_root: scanner.is_document_root,
    yields: scanner.yields,
  }
}

fn add_layout_call_sites(
  files: &[String],
  layout_yields: &HashMap<String, Vec<YieldSite>>,
  view_root: &str,
  call_sites: &mut HashMap<String, Vec<PartialCallSite>>,
) {
  let mut layouts: HashMap<String, String> = HashMap::new();

  for file in files {
    let name = match template_name_for_file(file, view_root) {
      Some(name) if layout_yields.contains_key(file) => name,
      _ => continue,
    };

    if let Some(existing) = layouts.get(&name) {
      if !outranks_template(file, existing) {
        continue;
      }
    }

    layouts.insert(name, file.clone());
  }

  for file in files {
    for candidate in layout_candidates_for(file, view_root) {
      let layout = match layouts.get(&candidate) {
        Some(layout) if layout != file => layout.clone(),
        _ => continue,
      };

      let existing = call_sites.entry(file.clone()).or_default();

      for yield_site in layout_yields.get(&layout).map(|sites| sites.as_slice()).unwrap_or(&[]) {
        existing.push(PartialCallSite {
          caller: layout.clone(),
          locals: Vec::new(),
          ancestors: yield_site.ancestors.clone(),
          via: Some(CallSiteKind::Layout),
          location: yield_site.location,
        });
      }

      break;
    }
  }
}

#[derive(Default)]
pub struct PartialCallerIndexOptions {
  pub include: Vec<String>,
  pub exclude: Vec<String>,
  pub resolve_layouts: Option<bool>,
}

pub fn build_partial_caller_index(project_path: &Path, partials: &PartialIndex, options: &PartialCallerIndexOptions) -> PartialCallerIndex {
  let mut files = templates_in(project_path, &partials.view_root, &options.include);
  let mut call_sites: HashMap<String, Vec<PartialCallSite>> = HashMap::new();
  let mut document_roots: HashSet<String> = HashSet::new();
  let mut layout_yields: HashMap<String, Vec<YieldSite>> = HashMap::new();
  let mut scanned: Vec<String> = Vec::new();

  let mut unresolved_renders: HashMap<String, usize> = HashMap::new();
  let mut skipped_files: HashSet<String> = HashSet::new();

  files.sort();

  for file in files {
    if !options.exclude.is_empty() && herb_config::is_path_matching(&file, &options.exclude) {
      skipped_files.insert(file);
      continue;
    }

    let source = match std::fs::read_to_string(project_path.join(&file)) {
      Ok(source) => source,
      Err(_) => continue,
    };

    let collected = collect_call_sites(partials, &file, &source, &mut call_sites);

    if collected.unresolved > 0 {
      unresolved_renders.insert(file.clone(), collected.unresolved);
    }

    if collected.is_document_root {
      document_roots.insert(file.clone());
    }

    if !collected.yields.is_empty() {
      layout_yields.insert(file.clone(), collected.yields);
    }

    scanned.push(file);
  }

  if options.resolve_layouts != Some(false) {
    add_layout_call_sites(&scanned, &layout_yields, &partials.view_root, &mut call_sites);
  }

  PartialCallerIndex::new(call_sites, document_roots, unresolved_renders, skipped_files)
}
