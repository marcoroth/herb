use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use herb_analysis::partial_index::PartialIndex;
use herb_analysis::render_graph::{RenderGraph, Verdict};
use herb_analysis::render_graph_builder::Builder;

struct Project {
  root: PathBuf,
}

impl Project {
  fn new(name: &str) -> Self {
    let root = std::env::temp_dir().join(format!("herb_graph_builder_{}_{}", name, std::process::id()));

    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join("app/views/posts")).expect("create project");

    Self { root }
  }

  fn write(&self, path: &str, source: &str) -> String {
    let full = self.root.join(path);

    fs::create_dir_all(full.parent().expect("parent")).expect("create dir");
    fs::write(&full, source).expect("write");

    full.to_str().expect("utf8").to_string()
  }

  fn graph(&self, resolve_layouts: bool) -> RenderGraph {
    let mut index = PartialIndex::build(&self.root);
    let templates = index.templates().to_vec();

    Builder::with_layouts(&mut index, resolve_layouts).build(&templates)
  }
}

impl Drop for Project {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.root);
  }
}

fn collect(project: &Project, file: &str, source: &str) -> (BTreeMap<String, Vec<herb_analysis::render_graph::PartialCallSite>>, usize) {
  let mut index = PartialIndex::build(&project.root);
  let mut builder = Builder::new(&mut index);
  let mut sites = BTreeMap::new();
  let collected = builder.collect_call_sites(file, source, &mut sites);

  (sites, collected.unresolved)
}

#[test]
fn records_a_call_site_of_a_variant_template_against_the_partial_of_the_same_variant() {
  let project = Project::new("variant_call_site");
  project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  let phone = project.write("app/views/posts/_row.html+phone.erb", "<tr></tr>");
  let source = r#"<%= render "posts/row" %>"#;
  let entry = project.write("app/views/posts/index.html+phone.erb", source);

  let (sites, _) = collect(&project, &entry, source);

  assert_eq!(sites.keys().collect::<Vec<_>>(), vec![&phone]);
}

#[test]
fn records_the_ancestors_a_partial_is_rendered_under() {
  let project = Project::new("ancestors");
  project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  let entry = project.write("app/views/posts/index.html.erb", r#"<table><tbody><%= render "posts/row" %></tbody></table>"#);

  let (sites, _) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));
  let call_site = sites.values().next().expect("site").first().expect("first");

  assert_eq!(call_site.ancestors, vec!["table", "tbody"]);
}

#[test]
fn records_the_locals_a_call_site_passes() {
  let project = Project::new("locals");
  project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  let entry = project.write("app/views/posts/index.html.erb", r#"<%= render "posts/row", post: post, index: index %>"#);

  let (sites, _) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));
  let call_site = sites.values().next().expect("site").first().expect("first");

  assert_eq!(call_site.locals, vec!["post", "index"]);
}

#[test]
fn captures_a_static_class_attribute_from_an_ancestor() {
  let project = Project::new("attributes");
  project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  let entry = project.write("app/views/posts/index.html.erb", r#"<table class="grid"><%= render "posts/row" %></table>"#);

  let (sites, _) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));
  let call_site = sites.values().next().expect("site").first().expect("first");
  let attributes = call_site.ancestor_attributes.as_ref().expect("attributes");

  assert_eq!(attributes[0].get("class"), Some(&"grid".to_string()));
}

#[test]
fn captures_a_static_encoding_attribute_from_an_ancestor() {
  let project = Project::new("encoding");
  project.write("app/views/posts/_row.html.erb", "<p></p>");
  let entry = project.write(
    "app/views/posts/index.html.erb",
    r#"<math><annotation-xml encoding="text/html" id="note"><%= render "posts/row" %></annotation-xml></math>"#,
  );

  let (sites, _) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));
  let call_site = sites.values().next().expect("site").first().expect("first");
  let attributes = call_site.ancestor_attributes.as_ref().expect("attributes");

  assert!(attributes[0].is_empty());
  assert_eq!(attributes[1].len(), 1);
  assert_eq!(attributes[1].get("encoding"), Some(&"text/html".to_string()));
}

#[test]
fn counts_a_render_it_cannot_resolve_to_a_partial() {
  let project = Project::new("unresolved");
  let entry = project.write("app/views/posts/index.html.erb", r#"<%= render "posts/missing" %>"#);

  let (sites, unresolved) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));

  assert!(sites.is_empty());
  assert_eq!(unresolved, 1);
}

#[test]
fn counts_a_dynamic_render_as_unresolved() {
  let project = Project::new("dynamic");
  let entry = project.write("app/views/posts/index.html.erb", "<%= render @post %>");

  let (_, unresolved) = collect(&project, &entry, &fs::read_to_string(&entry).expect("read"));

  assert_eq!(unresolved, 1);
}

#[test]
fn builds_a_graph_over_every_template() {
  let project = Project::new("build");
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  project.write("app/views/posts/index.html.erb", r#"<html><table><%= render "posts/row" %></table></html>"#);

  let graph = project.graph(true);

  assert_eq!(graph.size(), 1);
  assert_eq!(graph.context_of(&row).ancestor_verdict(&[], &["table"]), Verdict::Always);
}

#[test]
fn prefixes_a_partial_context_with_the_ancestors_from_its_layout() {
  let project = Project::new("layout_chain");
  project.write("app/views/layouts/application.html.erb", "<html><body><main><%= yield %></main></body></html>");
  project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let context = project.graph(true).context_of(&row);

  assert_eq!(context.chains.len(), 1);
  assert_eq!(context.chains[0].tags, vec!["html", "body", "main", "table"]);
}

#[test]
fn resolves_the_context_once_a_layout_supplies_the_document_root() {
  let project = Project::new("layout_resolved");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let context = project.graph(true).context_of(&row);

  assert!(context.resolved);
  assert_eq!(context.ancestor_verdict(&[], &["form"]), Verdict::Never);
}

#[test]
fn leaves_the_context_unresolved_when_layouts_are_not_resolved() {
  let project = Project::new("layout_off");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let context = project.graph(false).context_of(&row);

  assert!(!context.resolved);
  assert_eq!(context.ancestor_verdict(&[], &["form"]), Verdict::Unknown);
}

#[test]
fn ignores_a_yield_that_names_a_content_area() {
  let project = Project::new("named_yield");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield :sidebar %></body></html>");
  let entry = project.write("app/views/posts/index.html.erb", "<p>hello</p>");

  assert!(project.graph(true).callers_of(&entry).is_empty());
}

#[test]
fn a_layout_without_a_yield_contributes_no_call_sites() {
  let project = Project::new("layout_without_yield");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  project.write("app/views/layouts/posts.html.erb", "<html><section></section></html>");
  let entry = project.write("app/views/posts/index.html.erb", "<p>hello</p>");

  assert!(project.graph(true).callers_of(&entry).is_empty());
}

#[test]
fn records_the_layout_as_the_caller() {
  let project = Project::new("layout_caller");
  let layout = project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  let entry = project.write("app/views/posts/index.html.erb", "<p>hello</p>");

  let graph = project.graph(true);
  let call_site = graph.callers_of(&entry).first().expect("call site");

  assert_eq!(call_site.via, "layout");
  assert_eq!(call_site.caller, layout);
}

#[test]
fn does_not_give_a_partial_a_layout() {
  let project = Project::new("partial_no_layout");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  assert!(project.graph(true).callers_of(&row).is_empty());
}

#[test]
fn separates_root_tags_that_sit_behind_a_conditional() {
  let project = Project::new("conditional_roots");
  let entry = project.write("app/views/posts/_row.html.erb", "<tr></tr><% if admin? %><td></td><% end %>");

  let mut index = PartialIndex::build(&project.root);
  let mut builder = Builder::new(&mut index);
  let mut sites = BTreeMap::new();
  let collected = builder.collect_call_sites(&entry, &fs::read_to_string(&entry).expect("read"), &mut sites);

  assert_eq!(collected.roots.tags, vec!["tr"]);
  assert_eq!(collected.roots.conditional_tags, vec!["td"]);
}

#[test]
fn records_a_template_it_could_not_read_as_skipped() {
  let project = Project::new("skipped");
  let mut index = PartialIndex::build(&project.root);
  let missing = project.root.join("app/views/posts/missing.html.erb").to_str().expect("utf8").to_string();

  let graph = Builder::new(&mut index).build(&[missing]);

  assert_eq!(graph.skipped_file_count(), 1);
  assert!(!graph.is_complete());
}

#[test]
fn a_layout_of_another_format_does_not_block_the_fallback() {
  let project = Project::new("layout_format");
  let layout = project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  project.write("app/views/layouts/posts.turbo_stream.erb", "<turbo-stream></turbo-stream>");
  let entry = project.write("app/views/posts/index.html.erb", "<p>hello</p>");

  let graph = project.graph(true);
  let call_site = graph.callers_of(&entry).first().expect("call site");

  assert_eq!(call_site.caller, layout);
}

#[test]
fn a_layout_matching_the_caller_format_wins_its_name() {
  let project = Project::new("layout_format_match");
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  let turbo = project.write("app/views/layouts/posts.turbo_stream.erb", "<turbo-stream><%= yield %></turbo-stream>");
  let entry = project.write("app/views/posts/index.turbo_stream.erb", "<p>hello</p>");

  let graph = project.graph(true);
  let call_site = graph.callers_of(&entry).first().expect("call site");

  assert_eq!(call_site.caller, turbo);
}

#[test]
fn a_locale_only_layout_still_contributes_its_yields() {
  let project = Project::new("layout_locale");
  let layout = project.write("app/views/layouts/application.en.erb", "<html><body><%= yield %></body></html>");
  let entry = project.write("app/views/posts/index.html.erb", "<p>hello</p>");

  let graph = project.graph(true);
  let call_site = graph.callers_of(&entry).first().expect("call site");

  assert_eq!(call_site.caller, layout);
}

type Chains = Vec<(Vec<String>, Vec<String>)>;

fn chains_for(name: &str, source: &str) -> (bool, Chains) {
  let project = Project::new(name);
  project.write("app/views/layouts/application.html.erb", "<html><body><%= yield %></body></html>");
  project.write("app/views/posts/index.html.erb", source);
  let row = project.write("app/views/posts/_row.html.erb", "<li></li>");
  let context = project.graph(true).context_of(&row);

  (
    context.resolved,
    context
      .chains
      .iter()
      .map(|chain| (chain.tags.clone(), chain.known_ancestors().to_vec()))
      .collect(),
  )
}

fn chain(tags: &[&str], known: &[&str]) -> (Vec<String>, Vec<String>) {
  let owned = |tags: &[&str]| tags.iter().map(|tag| tag.to_string()).collect();

  (owned(tags), owned(known))
}

#[test]
fn stops_the_known_ancestors_at_an_output_block_helper() {
  let source = r#"<ul><%= sortable do %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_an_output_block_helper", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_an_output_block_helper_with_braces() {
  let source = r#"<ul><%= sortable { %><%= render "posts/row" %><% } %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_an_output_block_helper_with_braces", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_component_block() {
  let source = r#"<ul><%= render ListComponent.new do %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_component_block", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_render_layout_block() {
  let source = r#"<ul><%= render layout: "posts/wrap" do %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_render_layout_block", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_content_tag_with_a_dynamic_name() {
  let source = r#"<ul><%= content_tag @tag do %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_content_tag_with_a_dynamic_name", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_tag_with_a_dynamic_name() {
  let source = r#"<ul><<%= @tag %>><%= render "posts/row" %></<%= @tag %>></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_tag_with_a_dynamic_name", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_tag_named_by_a_yield() {
  let source = r#"<ul><<%= yield :tag %>><%= render "posts/row" %></<%= yield :tag %>></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_tag_named_by_a_yield", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_a_conditional_element() {
  let source = r#"<ul><% if link? %><a href="/"><% end %><%= render "posts/row" %><% if link? %></a><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_a_conditional_element", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_branches_opening_different_elements() {
  let source = r#"<ul><% if a? %><div><% else %><span><% end %><%= render "posts/row" %><% if a? %></div><% else %></span><% end %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_branches_opening_different_elements", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn stops_the_known_ancestors_at_an_unclosed_element() {
  let source = r#"<ul><section><%= render "posts/row" %></ul>"#;

  assert_eq!(
    chains_for("stops_the_known_ancestors_at_an_unclosed_element", source),
    (true, vec![chain(&["html", "body", "ul"], &[])])
  );
}

#[test]
fn keeps_the_known_ancestors_through_an_iteration_block() {
  let source = r#"<ul><% @posts.each do |post| %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("keeps_the_known_ancestors_through_an_iteration_block", source),
    (true, vec![chain(&["html", "body", "ul"], &["html", "body", "ul"])])
  );
}

#[test]
fn keeps_the_known_ancestors_through_a_conditional() {
  let source = r#"<ul><% if any? %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("keeps_the_known_ancestors_through_a_conditional", source),
    (true, vec![chain(&["html", "body", "ul"], &["html", "body", "ul"])])
  );
}

#[test]
fn keeps_the_known_ancestors_through_a_closed_wrapper() {
  let source = r#"<ul><%= sortable do %><b></b><% end %><%= render "posts/row" %></ul>"#;

  assert_eq!(
    chains_for("keeps_the_known_ancestors_through_a_closed_wrapper", source),
    (true, vec![chain(&["html", "body", "ul"], &["html", "body", "ul"])])
  );
}

#[test]
fn keeps_the_known_ancestors_through_a_conditional_open_tag() {
  let source = r#"<% if a? %><ul class="a"><% else %><ul><% end %><%= render "posts/row" %></ul>"#;

  assert_eq!(
    chains_for("keeps_the_known_ancestors_through_a_conditional_open_tag", source),
    (true, vec![chain(&["html", "body", "ul"], &["html", "body", "ul"])])
  );
}

#[test]
fn drops_the_ancestors_around_content_for() {
  let source = r#"<div><% content_for :head do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(chains_for("drops_the_ancestors_around_content_for", source), (false, vec![chain(&[], &[])]));
}

#[test]
fn drops_the_ancestors_around_content_for_with_parentheses() {
  let source = r#"<div><% content_for(:head) do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("drops_the_ancestors_around_content_for_with_parentheses", source),
    (false, vec![chain(&[], &[])])
  );
}

#[test]
fn drops_the_ancestors_around_provide() {
  let source = r#"<div><% provide :head do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(chains_for("drops_the_ancestors_around_provide", source), (false, vec![chain(&[], &[])]));
}

#[test]
fn drops_the_ancestors_around_provide_with_a_splat() {
  let source = r#"<div><% provide *arguments do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("drops_the_ancestors_around_provide_with_a_splat", source),
    (false, vec![chain(&[], &[])])
  );
}

#[test]
fn drops_the_ancestors_around_a_call_to_a_helper() {
  for call in [
    r#"title = "Posts"; content_for :head"#,
    "content_for :head, posts.each",
    r#"rows["posts"] = capture"#,
    "capture ! hidden",
    "content_for ! @hidden ? :head : :aside",
  ] {
    let source = format!(r#"<div><% {call} do %><%= render "posts/row" %><% end %></div>"#);

    assert_eq!(
      chains_for("drops_the_ancestors_around_a_call_to_a_helper", &source),
      (false, vec![chain(&[], &[])])
    );
  }
}

#[test]
fn drops_the_ancestors_around_a_block_opened_inside_a_block_of_a_helper() {
  let source = r#"<div><% content_for(:head) { posts.each do %><%= render "posts/row" %><% end } %></div>"#;

  assert_eq!(
    chains_for("drops_the_ancestors_around_a_block_opened_inside_a_block_of_a_helper", source),
    (false, vec![chain(&[], &[])])
  );
}

#[test]
fn drops_the_ancestors_around_an_assigned_capture() {
  let source = r#"<div><% row = capture do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("drops_the_ancestors_around_an_assigned_capture", source),
    (false, vec![chain(&[], &[])])
  );
}

#[test]
fn drops_the_ancestors_around_a_memoized_capture() {
  let source = r#"<div><% @row ||= capture do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("drops_the_ancestors_around_a_memoized_capture", source),
    (false, vec![chain(&[], &[])])
  );
}

#[test]
fn keeps_the_ancestors_around_a_helper_that_only_ends_in_the_name() {
  let source = r#"<div><% my_content_for :head do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("keeps_the_ancestors_around_a_helper_that_only_ends_in_the_name", source),
    (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
  );
}

#[test]
fn keeps_the_ancestors_around_a_call_on_a_receiver() {
  let source = r#"<div><% capture.each do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("keeps_the_ancestors_around_a_call_on_a_receiver", source),
    (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
  );
}

#[test]
fn keeps_the_ancestors_around_an_assignment_to_a_variable_named_like_a_helper() {
  let source = r#"<div><% capture = posts.each do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("keeps_the_ancestors_around_an_assignment_to_a_variable_named_like_a_helper", source),
    (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
  );
}

#[test]
fn keeps_the_ancestors_around_an_operator_on_a_variable_named_like_a_helper() {
  for operation in [
    "- posts.each",
    "<< posts.map",
    "|| posts.each",
    "||posts.each",
    "&&posts.each",
    "!= posts.each",
    "!~ posts.each",
  ] {
    let source = format!(r#"<div><% capture {operation} do %><%= render "posts/row" %><% end %></div>"#);

    assert_eq!(
      chains_for("keeps_the_ancestors_around_an_operator_on_a_variable_named_like_a_helper", &source),
      (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
    );
  }
}

#[test]
fn keeps_the_ancestors_around_an_operator_assignment_to_a_variable_named_like_a_helper() {
  let source = r#"<div><% provide += posts.map do %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("keeps_the_ancestors_around_an_operator_assignment_to_a_variable_named_like_a_helper", source),
    (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
  );
}

#[test]
fn keeps_the_ancestors_around_a_block_that_belongs_to_another_call() {
  for call in [
    "capture or posts.each",
    "capture and posts.each",
    "content_for(:head).then",
    "wrap content_for(:head)",
    "field :provider, hint: ->",
  ] {
    let source = format!(r#"<div><% {call} do %><%= render "posts/row" %><% end %></div>"#);

    assert_eq!(
      chains_for("keeps_the_ancestors_around_a_block_that_belongs_to_another_call", &source),
      (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
    );
  }
}

#[test]
fn knows_the_elements_inside_a_wrapper_again() {
  let source = r#"<div><%= card do %><ul><%= render "posts/row" %></ul><% end %></div>"#;

  assert_eq!(
    chains_for("knows_the_elements_inside_a_wrapper_again", source),
    (true, vec![chain(&["html", "body", "div", "ul"], &["ul"])])
  );
}

#[test]
fn keeps_the_ancestors_inside_a_detached_block() {
  let source = r#"<div><% content_for :head do %><ul><%= render "posts/row" %></ul><% end %></div>"#;

  assert_eq!(
    chains_for("keeps_the_ancestors_inside_a_detached_block", source),
    (false, vec![chain(&["ul"], &["ul"])])
  );
}

#[test]
fn resumes_with_the_surrounding_ancestors_after_a_detached_block() {
  let source = r#"<div><% content_for :head do %><b></b><% end %><%= render "posts/row" %></div>"#;

  assert_eq!(
    chains_for("resumes_with_the_surrounding_ancestors_after_a_detached_block", source),
    (true, vec![chain(&["html", "body", "div"], &["html", "body", "div"])])
  );
}

#[test]
fn keeps_a_wrapped_and_a_direct_call_site_apart() {
  let source = r#"<ul><%= render "posts/row" %><%= sortable do %><%= render "posts/row" %><% end %></ul>"#;

  assert_eq!(
    chains_for("keeps_a_wrapped_and_a_direct_call_site_apart", source),
    (
      true,
      vec![chain(&["html", "body", "ul"], &["html", "body", "ul"]), chain(&["html", "body", "ul"], &[])]
    )
  );
}

#[test]
fn ignores_elements_inside_unknown_wrappers_and_detached_blocks_when_collecting_roots() {
  let project = Project::new("wrapped_roots");
  let wrapped = project.write("app/views/posts/_wrapped.html.erb", "<%= card do %><li></li><% end %>");
  let detached = project.write("app/views/posts/_detached.html.erb", "<% content_for :head do %><meta><% end %><p></p>");
  let graph = project.graph(false);

  assert_eq!((graph.roots_of(&wrapped).tags, graph.roots_of(&wrapped).resolved), (vec![], false));
  assert_eq!(
    (graph.roots_of(&detached).tags, graph.roots_of(&detached).resolved),
    (vec!["p".to_string()], true)
  );
}

type Placed = Vec<(Vec<String>, bool)>;

fn placements_for(name: &str, source: &str) -> (Placed, Placed, usize) {
  let project = Project::new(name);
  project.write("app/views/posts/index.html.erb", source);
  let row = project.write("app/views/posts/_row.html.erb", "<li></li>");
  let card = project.write("app/views/posts/_card.html.erb", "<b></b>");
  let graph = project.graph(true);

  let placements = |file: &str| graph.callers_of(file).iter().map(|site| (site.ancestors.clone(), site.detached)).collect();

  (placements(&row), placements(&card), graph.unresolved_render_count())
}

fn placed(ancestors: &[&str], detached: bool) -> (Vec<String>, bool) {
  (ancestors.iter().map(|tag| tag.to_string()).collect(), detached)
}

#[test]
fn a_positional_name_wins_over_a_local_called_partial() {
  let source = r#"<ul><%= render "posts/row", partial: "posts/card" %></ul>"#;

  assert_eq!(
    placements_for("a_positional_name_wins_over_a_local_called_partial", source),
    (vec![placed(&["ul"], false)], vec![], 0)
  );
}

#[test]
fn resolves_a_render_with_a_block_and_a_trailing_if() {
  let source = r#"<ul><%= render "posts/row" do %>x<% end if a? %></ul>"#;

  assert_eq!(
    placements_for("resolves_a_render_with_a_block_and_a_trailing_if", source),
    (vec![placed(&["ul"], false)], vec![], 0)
  );
}

#[test]
fn resolves_a_render_with_a_block_and_a_trailing_unless() {
  let source = r#"<ul><%= render partial: "posts/row" do %>x<% end unless a? %></ul>"#;

  assert_eq!(
    placements_for("resolves_a_render_with_a_block_and_a_trailing_unless", source),
    (vec![placed(&["ul"], false)], vec![], 0)
  );
}

#[test]
fn records_a_render_without_output_as_detached() {
  let source = r#"<ul><% render "posts/row" %></ul>"#;

  assert_eq!(
    placements_for("records_a_render_without_output_as_detached", source),
    (vec![placed(&[], true)], vec![], 0)
  );
}

#[test]
fn does_not_guess_a_partial_from_the_name_of_a_variable() {
  let source = r#"<ul><%= render partial: row %></ul>"#;

  assert_eq!(
    placements_for("does_not_guess_a_partial_from_the_name_of_a_variable", source),
    (vec![], vec![], 1)
  );
}

#[test]
fn resolves_a_partial_name_split_across_lines() {
  let source = "<ul><%= render \"posts/\\\nrow\" %></ul>";

  assert_eq!(
    placements_for("resolves_a_partial_name_split_across_lines", source),
    (vec![placed(&["ul"], false)], vec![], 0)
  );
}

#[test]
fn does_not_guess_a_partial_from_an_expression_split_across_lines() {
  let source = "<ul><%= render partial: row_for(\n  post\n) %></ul>";

  assert_eq!(
    placements_for("does_not_guess_a_partial_from_an_expression_split_across_lines", source),
    (vec![], vec![], 1)
  );
}

#[test]
fn treats_a_render_block_with_only_rescue_contents_as_an_unknown_wrapper() {
  let source = r#"<div><%= render layout: "posts/box" do %><% rescue %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("treats_a_render_block_with_only_rescue_contents_as_an_unknown_wrapper", source),
    (true, vec![chain(&["html", "body", "div"], &[])])
  );
}

#[test]
fn treats_a_render_block_with_only_else_contents_as_an_unknown_wrapper() {
  let source = r#"<div><%= render layout: "posts/box" do %><% else %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("treats_a_render_block_with_only_else_contents_as_an_unknown_wrapper", source),
    (true, vec![chain(&["html", "body", "div"], &[])])
  );
}

#[test]
fn treats_a_render_block_with_only_ensure_contents_as_an_unknown_wrapper() {
  let source = r#"<div><%= render layout: "posts/box" do %><% ensure %><%= render "posts/row" %><% end %></div>"#;

  assert_eq!(
    chains_for("treats_a_render_block_with_only_ensure_contents_as_an_unknown_wrapper", source),
    (true, vec![chain(&["html", "body", "div"], &[])])
  );
}

#[test]
fn does_not_take_a_partial_for_a_document_when_its_html_element_is_in_a_detached_block() {
  let project = Project::new("detached_document_root");
  project.write("app/views/posts/index.html.erb", r#"<ul><%= render "posts/row" %></ul>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<% content_for :frame do %><html></html><% end %><li></li>");
  let graph = project.graph(false);

  let chains: Vec<Vec<String>> = graph.context_of(&row).chains.iter().map(|chain| chain.tags.clone()).collect();

  assert_eq!(chains, vec![vec!["ul".to_string()]]);
}
