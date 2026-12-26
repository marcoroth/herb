use std::collections::BTreeMap;
use std::fs;

use herb::herb::{parse_with_options, ParserOptions};
use herb::nodes::{
  AnyNode, ERBBlockNode, ERBCaseNode, ERBIfNode, ERBRenderNode, ERBUnlessNode, ERBYieldNode, HTMLConditionalElementNode, HTMLConditionalOpenTagNode,
  HTMLElementNode, HTMLOpenTagNode,
};
use herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode;
use herb::visitor::Visitor;
use herb::Token;

use crate::detached_block::is_detached_block;
use crate::partial_index::PartialIndex;
use crate::partial_resolution::{candidate_rank, format_compatible, layout_candidates_for_roots, partial_path, template_name_for_roots, LAYOUTS_DIRECTORY};
use crate::render_graph::{CallSiteLocation, PartialCallSite, RenderGraph, StaticAttributeMap, TemplateRoots};

const RENDER_MARKER: &str = "render";
const YIELD_MARKER: &str = "yield";
const DOCUMENT_ROOT_TAG: &str = "html";
const OUTPUT_TAGS: [&str; 2] = ["<%=", "<%=="];
const ANCESTOR_CONTEXT_ATTRIBUTES: [&str; 1] = ["class"];

pub struct CollectedCallSites {
  pub unresolved: usize,
  pub document_root: bool,
  pub roots: TemplateRoots,
  pub yields: Vec<YieldSite>,
}

#[derive(Debug, Clone)]
pub struct Placement {
  pub ancestors: Vec<String>,
  pub ancestor_attributes: Option<Vec<StaticAttributeMap>>,
  pub opaque_at: Option<usize>,
  pub detached: bool,
}

impl Placement {
  fn call_site(&self, caller: &str, locals: Vec<String>, via: &str, location: Option<CallSiteLocation>) -> PartialCallSite {
    PartialCallSite {
      caller: caller.to_string(),
      locals,
      ancestors: self.ancestors.clone(),
      ancestor_attributes: self.ancestor_attributes.clone(),
      opaque_at: self.opaque_at,
      detached: self.detached,
      via: via.to_string(),
      location,
    }
  }
}

#[derive(Debug, Clone)]
pub struct YieldSite {
  pub placement: Placement,
  pub location: Option<CallSiteLocation>,
}

impl YieldSite {
  pub fn call_site(&self, layout: &str) -> PartialCallSite {
    self.placement.call_site(layout, Vec::new(), "layout", self.location)
  }
}

struct StackEntry {
  tag_name: String,
  attributes: StaticAttributeMap,
}

#[derive(Default)]
struct ScanState {
  sites: Vec<RenderSite>,
  yields: Vec<YieldSite>,
  stack: Vec<StackEntry>,
  tags: Vec<String>,
  conditional_tags: Vec<String>,
  renders: Vec<String>,
  document_root: bool,
  conditional_depth: usize,
  roots_resolved: bool,
  opaque_at: Option<usize>,
  detached: bool,
  owns_open_tag: bool,
}

struct RenderSite {
  partial: Option<String>,
  locals: Vec<String>,
  placement: Placement,
  location: Option<CallSiteLocation>,
}

pub struct Builder<'a> {
  partials: &'a mut PartialIndex,
  resolve_layouts: bool,
}

impl<'a> Builder<'a> {
  pub fn new(partials: &'a mut PartialIndex) -> Self {
    Self {
      partials,
      resolve_layouts: true,
    }
  }

  pub fn with_layouts(partials: &'a mut PartialIndex, resolve_layouts: bool) -> Self {
    Self { partials, resolve_layouts }
  }

  pub fn collect_call_sites(&mut self, file: &str, source: &str, call_sites: &mut BTreeMap<String, Vec<PartialCallSite>>) -> CollectedCallSites {
    let renders_nothing = !source.contains(RENDER_MARKER) && !source.contains(YIELD_MARKER);

    if renders_nothing && !partial_path(file) {
      return CollectedCallSites {
        unresolved: 0,
        document_root: false,
        roots: TemplateRoots::default(),
        yields: Vec::new(),
      };
    }

    let Some(scanned) = scan_source(source) else {
      return CollectedCallSites {
        unresolved: 0,
        document_root: false,
        roots: TemplateRoots::default(),
        yields: Vec::new(),
      };
    };

    let mut unresolved = 0;

    for site in &scanned.sites {
      let Some(name) = &site.partial else {
        unresolved += 1;

        continue;
      };

      let Some(declaration) = self.partials.lookup(name, Some(file)) else {
        unresolved += 1;

        continue;
      };

      let target = declaration.file.clone();

      call_sites
        .entry(target)
        .or_default()
        .push(site.placement.call_site(file, site.locals.clone(), "render", site.location));
    }

    let mut root_renders = Vec::new();
    let mut roots_resolved = scanned.roots_resolved;

    for name in &scanned.renders {
      match self.partials.lookup(name, Some(file)) {
        Some(declaration) => root_renders.push(declaration.file.clone()),
        None => roots_resolved = false,
      }
    }

    CollectedCallSites {
      unresolved,
      document_root: scanned.document_root,
      roots: TemplateRoots {
        tags: scanned.tags.clone(),
        conditional_tags: scanned.conditional_tags.clone(),
        renders: root_renders,
        resolved: roots_resolved,
      },
      yields: scanned.yields.clone(),
    }
  }

  pub fn build(&mut self, templates: &[String]) -> RenderGraph {
    let mut graph = RenderGraph::new();
    let mut layout_yields: BTreeMap<String, Vec<YieldSite>> = BTreeMap::new();
    let mut scanned: Vec<String> = Vec::new();

    for file in templates {
      let Ok(source) = fs::read_to_string(file) else {
        graph.skip(file);

        continue;
      };

      let mut sites = BTreeMap::new();
      let collected = self.collect_call_sites(file, &source, &mut sites);

      graph.replace_calls_from(file, sites, collected.unresolved);
      graph.set_roots(file, collected.roots);

      if collected.document_root {
        graph.add_document_root(file);
      }

      if !collected.yields.is_empty() {
        layout_yields.insert(file.clone(), collected.yields);
      }

      scanned.push(file.clone());
    }

    if self.resolve_layouts {
      self.add_layout_call_sites(&scanned, &layout_yields, &mut graph);
    }

    graph
  }

  pub fn files_using_layout(&self, layout: &str, files: &[String]) -> Vec<String> {
    if !self.resolve_layouts || !is_layout_file(layout, &self.view_roots()) {
      return Vec::new();
    }

    self
      .layouts_by_file(files)
      .into_iter()
      .filter(|(_, assigned)| assigned == layout)
      .map(|(file, _)| file)
      .collect()
  }

  fn add_layout_call_sites(&self, files: &[String], layout_yields: &BTreeMap<String, Vec<YieldSite>>, graph: &mut RenderGraph) {
    for (file, layout) in self.layouts_by_file(files) {
      let Some(sites) = layout_yields.get(&layout) else {
        continue;
      };

      let mut additions = BTreeMap::new();

      additions.insert(file, sites.iter().map(|site| site.call_site(&layout)).collect());

      merge_call_sites(graph, additions);
    }
  }

  fn layouts_by_file(&self, files: &[String]) -> Vec<(String, String)> {
    let view_roots = self.view_roots();
    let mut layouts: BTreeMap<String, Vec<String>> = BTreeMap::new();

    for file in files.iter().filter(|file| is_layout_file(file, &view_roots)) {
      if let Some(name) = template_name_for_roots(file, &view_roots) {
        layouts.entry(name).or_default().push(file.clone());
      }
    }

    files
      .iter()
      .filter_map(|file| layout_for(file, &layouts, &view_roots).map(|layout| (file.clone(), layout)))
      .collect()
  }

  fn view_roots(&self) -> Vec<String> {
    self.partials.view_roots().iter().filter_map(|root| root.to_str().map(str::to_string)).collect()
  }
}

fn is_layout_file(file: &str, view_roots: &[String]) -> bool {
  template_name_for_roots(file, view_roots).is_some_and(|name| name.starts_with(&format!("{}/", LAYOUTS_DIRECTORY)))
}

fn layout_for(file: &str, layouts: &BTreeMap<String, Vec<String>>, view_roots: &[String]) -> Option<String> {
  layout_candidates_for_roots(file, view_roots).iter().find_map(|candidate| {
    layouts
      .get(candidate)?
      .iter()
      .filter(|layout| format_compatible(layout, Some(file)))
      .min_by_key(|layout| (candidate_rank(layout, Some(file), view_roots), (*layout).clone()))
      .filter(|layout| *layout != file)
      .cloned()
  })
}

fn merge_call_sites(graph: &mut RenderGraph, additions: BTreeMap<String, Vec<PartialCallSite>>) {
  for (partial_file, sites) in additions {
    let mut existing: Vec<PartialCallSite> = graph.callers_of(&partial_file).to_vec();
    existing.extend(sites);

    let mut map = BTreeMap::new();
    map.insert(partial_file.clone(), existing);

    graph.remove_calls_to(&partial_file);
    graph.replace_calls_from("__layout__", map, 0);
  }
}

fn scan_source(source: &str) -> Option<ScanState> {
  let options = ParserOptions {
    render_nodes: true,
    prism_nodes: true,
    action_view_helpers: true,
    ..Default::default()
  };

  let result = parse_with_options(source, &options).ok()?;

  let mut scanner = Scanner {
    state: ScanState {
      roots_resolved: true,
      ..Default::default()
    },
  };
  scanner.visit_document_node(&result.value);

  Some(scanner.state)
}

struct Scanner {
  state: ScanState,
}

impl Scanner {
  fn placement(&self) -> Placement {
    Placement {
      ancestors: self.state.stack.iter().map(|entry| entry.tag_name.clone()).collect(),
      ancestor_attributes: self.ancestor_attributes(),
      opaque_at: self.state.opaque_at,
      detached: self.state.detached,
    }
  }

  fn at_root(&self) -> bool {
    self.state.stack.is_empty() && !self.state.detached
  }

  fn collects_roots(&self) -> bool {
    self.at_root() && self.state.opaque_at.is_none()
  }

  fn mark_opaque(&mut self) {
    if self.at_root() {
      self.state.roots_resolved = false;
    }

    self.state.opaque_at = Some(self.state.stack.len());
  }

  fn restoring_opaque(&mut self, walk: impl FnOnce(&mut Self)) {
    let outer = self.state.opaque_at;

    walk(self);

    self.state.opaque_at = outer;
  }

  fn within_unknown_wrapper(&mut self, walk: impl FnOnce(&mut Self)) {
    self.restoring_opaque(|scanner| {
      scanner.mark_opaque();
      walk(scanner);
    });
  }

  fn within_detached_block(&mut self, walk: impl FnOnce(&mut Self)) {
    let stack = std::mem::take(&mut self.state.stack);
    let opaque_at = self.state.opaque_at.take();
    let detached = std::mem::replace(&mut self.state.detached, true);

    walk(self);

    self.state.stack = stack;
    self.state.opaque_at = opaque_at;
    self.state.detached = detached;
  }

  fn collect_render(&mut self, node: &ERBRenderNode) {
    let partial = partial_name_rendered_by(node);

    if self.collects_roots() {
      match &partial {
        Some(rendered) => self.state.renders.push(rendered.clone()),
        None => self.state.roots_resolved = false,
      }
    }

    self.state.sites.push(RenderSite {
      partial,
      locals: locals_passed_by(node),
      placement: self.placement(),
      location: node.location.map(|location| CallSiteLocation {
        line: location.start.line as usize,
        column: location.start.column as usize,
      }),
    });

    if has_block_contents(node) {
      self.within_unknown_wrapper(|scanner| scanner.walk_erb_render_node(node));
    } else {
      self.walk_erb_render_node(node);
    }
  }

  fn ancestor_attributes(&self) -> Option<Vec<StaticAttributeMap>> {
    let attributes: Vec<StaticAttributeMap> = self.state.stack.iter().map(|entry| entry.attributes.clone()).collect();

    if attributes.iter().any(|attribute| !attribute.is_empty()) {
      Some(attributes)
    } else {
      None
    }
  }
}

impl Visitor for Scanner {
  fn visit_all(&mut self, nodes: &[AnyNode]) {
    for (index, node) in nodes.iter().enumerate() {
      if opens_dynamic_tag(node, nodes.get(index + 1)) {
        self.mark_opaque();
      }

      self.visit(node);
    }
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    if !std::mem::take(&mut self.state.owns_open_tag) {
      self.mark_opaque();
    }

    self.walk_html_open_tag_node(node);
  }

  fn visit_html_conditional_open_tag_node(&mut self, node: &HTMLConditionalOpenTagNode) {
    self.restoring_opaque(|scanner| scanner.walk_html_conditional_open_tag_node(node));
  }

  fn visit_html_conditional_element_node(&mut self, node: &HTMLConditionalElementNode) {
    self.within_unknown_wrapper(|scanner| scanner.walk_html_conditional_element_node(node));
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let output = is_output_tag(node.tag_opening.as_ref());
    let content = node.content.as_ref().map(|token| token.value.as_str()).unwrap_or_default();

    if is_detached_block(content, output) {
      self.within_detached_block(|scanner| scanner.walk_erb_block_node(node));
    } else if output {
      self.within_unknown_wrapper(|scanner| scanner.walk_erb_block_node(node));
    } else {
      self.walk_erb_block_node(node);
    }
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.state.owns_open_tag = matches!(
      node.open_tag,
      Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(_))
    );

    let Some(tag_name) = node.tag_name.as_ref().map(|token| token.value.clone()) else {
      self.within_unknown_wrapper(|scanner| scanner.walk_html_element_node(node));

      return;
    };

    if self.collects_roots() {
      if self.state.conditional_depth > 0 {
        self.state.conditional_tags.push(tag_name.clone());
      } else {
        self.state.tags.push(tag_name.clone());
      }
    }

    if tag_name == DOCUMENT_ROOT_TAG && !self.state.detached {
      self.state.document_root = true;
    }

    self.state.stack.push(StackEntry {
      tag_name,
      attributes: static_ancestor_attributes(node),
    });
    self.restoring_opaque(|scanner| scanner.walk_html_element_node(node));
    self.state.stack.pop();
  }

  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    if is_output_tag(node.tag_opening.as_ref()) {
      self.collect_render(node);
    } else {
      self.within_detached_block(|scanner| scanner.collect_render(node));
    }
  }

  fn visit_erb_yield_node(&mut self, node: &ERBYieldNode) {
    let bare = node.content.as_ref().map(|token| token.value.trim() == YIELD_MARKER).unwrap_or(false);

    if bare {
      self.state.yields.push(YieldSite {
        placement: self.placement(),
        location: node.location.map(|location| CallSiteLocation {
          line: location.start.line as usize,
          column: location.start.column as usize,
        }),
      });
    }

    self.walk_erb_yield_node(node);
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    self.state.conditional_depth += 1;
    self.walk_erb_if_node(node);
    self.state.conditional_depth -= 1;
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    self.state.conditional_depth += 1;
    self.walk_erb_unless_node(node);
    self.state.conditional_depth -= 1;
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    self.state.conditional_depth += 1;
    self.walk_erb_case_node(node);
    self.state.conditional_depth -= 1;
  }
}

fn has_block_contents(node: &ERBRenderNode) -> bool {
  !node.body.is_empty() || node.rescue_clause.is_some() || node.else_clause.is_some() || node.ensure_clause.is_some()
}

fn is_output_tag(tag_opening: Option<&Token>) -> bool {
  tag_opening.is_some_and(|token| OUTPUT_TAGS.contains(&token.value.as_str()))
}

fn opens_dynamic_tag(node: &AnyNode, following: Option<&AnyNode>) -> bool {
  let AnyNode::HTMLTextNode(text) = node else {
    return false;
  };

  let tag_opening = match following {
    Some(AnyNode::ERBContentNode(node)) => node.tag_opening.as_ref(),
    _ => return false,
  };

  text.content.ends_with('<') && is_output_tag(tag_opening)
}

fn partial_name_rendered_by(node: &ERBRenderNode) -> Option<String> {
  let keywords = node.keywords.as_ref()?;
  let partial = keywords.partial.as_ref()?;

  if partial.value.is_empty() || crate::template_dependencies::is_interpolated_partial(&partial.value) || !is_literal(partial) {
    return None;
  }

  Some(partial.value.clone())
}

fn is_literal(token: &Token) -> bool {
  token.location.is_some_and(|location| {
    let (start, end) = (location.start, location.end);

    if start.line != end.line {
      return !token.value.contains('\n');
    }

    (end.column as usize).saturating_sub(start.column as usize) > token.value.chars().count()
  })
}

fn locals_passed_by(node: &ERBRenderNode) -> Vec<String> {
  let Some(keywords) = node.keywords.as_ref() else {
    return Vec::new();
  };

  keywords
    .locals
    .iter()
    .filter_map(|local| match local {
      AnyNode::RubyRenderLocalNode(node) => node.name.as_ref().map(|token| token.value.clone()),
      _ => None,
    })
    .collect()
}

fn static_ancestor_attributes(element: &HTMLElementNode) -> StaticAttributeMap {
  let mut attributes = StaticAttributeMap::new();

  let Some(open_tag) = element.open_tag.as_ref() else {
    return attributes;
  };

  let children = match open_tag {
    ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(node) => &node.children,
    _ => return attributes,
  };

  for child in children {
    let AnyNode::HTMLAttributeNode(attribute) = child else {
      continue;
    };

    let Some(name) = attribute.name.as_ref().and_then(|name| literal_content(&name.children)) else {
      continue;
    };

    if !ANCESTOR_CONTEXT_ATTRIBUTES.contains(&name.as_str()) {
      continue;
    }

    let value = attribute.value.as_ref().and_then(|value| literal_content(&value.children)).unwrap_or_default();

    attributes.insert(name, value);
  }

  attributes
}

fn literal_content(children: &[AnyNode]) -> Option<String> {
  let mut parts = String::new();

  for child in children {
    let AnyNode::LiteralNode(literal) = child else {
      return None;
    };

    parts.push_str(&literal.content);
  }

  Some(parts)
}

pub fn layouts_directory() -> &'static str {
  LAYOUTS_DIRECTORY
}
