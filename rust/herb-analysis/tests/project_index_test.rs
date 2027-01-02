use std::fs;
use std::path::PathBuf;

use herb_analysis::project_index::ProjectIndex;
use herb_analysis::render_graph::Verdict;

struct Project {
  root: PathBuf,
}

impl Project {
  fn new(name: &str) -> Self {
    let root = std::env::temp_dir().join(format!("herb_project_index_rs_{}_{}", name, std::process::id()));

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

  fn indexed(&self) -> ProjectIndex {
    let mut project = ProjectIndex::new(&self.root);
    project.index_all();

    project
  }
}

impl Drop for Project {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.root);
  }
}

#[test]
fn indexes_partials_and_call_sites() {
  let project = Project::new("index_all");
  project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let indexed = project.indexed();

  assert_eq!(indexed.partials().expect("partials").size(), 1);
  assert_eq!(indexed.graph().expect("graph").size(), 1);
  assert_eq!(
    indexed.graph().expect("graph").context_of(&row).ancestor_verdict(&[], &["table"]),
    Verdict::Always
  );
}

#[test]
fn re_analyzes_only_the_changed_template() {
  let project = Project::new("change");
  let entry = project.write(
    "app/views/posts/index.html.erb",
    r#"<html><body><table><%= render "posts/row" %></table></body></html>"#,
  );
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  fs::write(&entry, r#"<html><body><form><%= render "posts/row" %></form></body></html>"#).expect("rewrite");

  assert!(indexed.handle_change(&entry, None));

  let graph = indexed.graph().expect("graph");

  assert_eq!(graph.context_of(&row).ancestor_verdict(&[], &["table"]), Verdict::Never);
  assert_eq!(graph.context_of(&row).ancestor_verdict(&[], &["form"]), Verdict::Always);
}

#[test]
fn reports_a_change_when_only_the_root_tags_of_a_template_changed() {
  let project = Project::new("root_tags_only");
  let entry = project.write("app/views/posts/index.html.erb", "<div><%= yield :aside %></div>");

  let mut indexed = project.indexed();

  assert!(indexed.handle_change(&entry, Some("<section><%= yield :aside %></section>")));
  assert!(!indexed.handle_change(&entry, Some(r#"<section class="wide"><%= yield :aside %></section>"#)));
  assert!(indexed.remove(&entry));
  assert!(!indexed.remove(&entry));
}

#[test]
fn refreshes_the_root_tags_of_a_changed_template() {
  let project = Project::new("roots");
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  assert_eq!(indexed.graph().expect("graph").roots_of(&row).tags, vec!["tr".to_string()]);

  indexed.handle_change(&row, Some("<% content_for :aside do %><tr></tr><% end %><section></section>"));

  assert_eq!(indexed.graph().expect("graph").roots_of(&row).tags, vec!["section".to_string()]);
}

#[test]
fn refreshes_the_document_root_of_a_changed_template() {
  let detached = "<% content_for :aside do %><html></html><% end %>";

  for (before, after, expected) in [
    ("<html></html>", detached, false),
    ("<html></html>", "<p></p>", false),
    ("<p></p>", "<html></html>", true),
  ] {
    let project = Project::new("document_root");
    let row = project.write("app/views/posts/_row.html.erb", before);

    project.write("app/views/posts/index.html.erb", r#"<div><%= render "posts/row" %></div>"#);

    let mut indexed = project.indexed();

    assert_eq!(indexed.graph().expect("graph").is_document_root(&row), !expected);

    indexed.handle_change(&row, Some(after));

    assert_eq!(indexed.graph().expect("graph").is_document_root(&row), expected);
  }
}

#[test]
fn reports_a_change_when_only_the_document_root_changed() {
  let before = "<html></html><%= yield %>";
  let after = "<span></span><%= yield %>";

  let project = Project::new("document_root_changed");
  let entry = project.write("app/views/posts/index.html.erb", before);
  let mut indexed = project.indexed();

  assert!(!indexed.handle_change(&entry, Some(before)));
  assert!(indexed.handle_change(&entry, Some(after)));
  assert!(!indexed.handle_change(&entry, Some(after)));
  assert!(indexed.handle_change(&entry, Some(before)));
}

#[test]
fn keeps_the_layout_call_sites_of_an_unchanged_layout() {
  let project = Project::new("layout_unchanged");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  let mut indexed = project.indexed();
  let before = indexed.graph().expect("graph").callers_of(&index).to_vec();

  assert_eq!(before.len(), 1);
  assert!(!indexed.handle_change(&layout, None));
  assert_eq!(indexed.graph().expect("graph").callers_of(&index), before);
}

#[test]
fn lands_in_the_same_state_as_a_full_reindex_when_a_layout_changed() {
  for after in [
    "<body><main><%= yield %></main></body>",
    r#"<body class="wide"><%= yield %></body>"#,
    "<body>\n  <%= yield %>\n</body>",
    "<body><%= content_tag wrapper do %><%= yield %><% end %></body>",
    "<body><% content_for :main do %><%= yield %><% end %></body>",
    "<body><%= yield %><main><%= yield %></main></body>",
    "<body></body>",
  ] {
    let project = Project::new("layout_changed");
    let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
    let index = project.write("app/views/posts/index.html.erb", "<p></p>");

    let mut indexed = project.indexed();

    fs::write(&layout, after).expect("rewrite");

    assert!(indexed.handle_change(&layout, None), "{after}");
    assert!(!indexed.handle_change(&layout, None), "{after}");

    let reindexed = project.indexed();
    let (graph, expected) = (indexed.graph().expect("graph"), reindexed.graph().expect("graph"));

    assert_eq!(graph.size(), expected.size(), "{after}");
    assert_eq!(graph.callers_of(&index), expected.callers_of(&index), "{after}");
    assert_eq!(graph.context_of(&index), expected.context_of(&index), "{after}");
    assert_eq!(graph.roots_of(&layout), expected.roots_of(&layout), "{after}");
  }
}

#[test]
fn keeps_the_layout_call_sites_when_the_partials_rendered_by_the_layout_changed() {
  let project = Project::new("layout_renders");
  let layout = project.write(
    "app/views/layouts/application.html.erb",
    r#"<body><%= render "posts/row" %><%= yield %></body>"#,
  );
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  assert!(indexed.handle_change(&layout, Some("<body><%= yield %></body>")));

  let graph = indexed.graph().expect("graph");

  assert_eq!(
    graph.callers_of(&index).iter().map(|call_site| &call_site.caller).collect::<Vec<_>>(),
    [&layout]
  );
  assert!(graph.callers_of(&row).is_empty());
}

#[test]
fn restores_the_layout_call_sites_when_a_layout_yields_again() {
  let project = Project::new("layout_yields_again");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  let mut indexed = project.indexed();
  let before = indexed.graph().expect("graph").callers_of(&index).to_vec();

  assert!(indexed.handle_change(&layout, Some("<body></body>")));
  assert!(indexed.graph().expect("graph").callers_of(&index).is_empty());

  assert!(indexed.handle_change(&layout, None));
  assert!(!indexed.handle_change(&layout, None));
  assert_eq!(indexed.graph().expect("graph").callers_of(&index), before);
}

#[test]
fn adds_layout_call_sites_only_to_the_views_using_the_layout_that_starts_to_yield() {
  let project = Project::new("layout_starts_to_yield");
  let application = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let posts = project.write("app/views/layouts/posts.html.erb", "<body></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let home = project.write("app/views/home/index.html.erb", "<p></p>");

  let mut indexed = project.indexed();

  assert!(indexed.graph().expect("graph").callers_of(&index).is_empty());
  assert!(indexed.handle_change(&posts, Some("<main><%= yield %></main>")));

  let graph = indexed.graph().expect("graph");

  assert_eq!(graph.callers_of(&index).iter().map(|call_site| &call_site.caller).collect::<Vec<_>>(), [&posts]);
  assert_eq!(
    graph.callers_of(&home).iter().map(|call_site| &call_site.caller).collect::<Vec<_>>(),
    [&application]
  );
}

#[test]
fn moves_views_to_a_more_specific_layout_added_after_the_initial_index() {
  let project = Project::new("layout_added");
  project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  let mut indexed = project.indexed();
  let posts = project.write("app/views/layouts/posts.html.erb", "<main><%= yield %></main>");

  assert!(indexed.handle_change(&posts, None));
  assert_eq!(
    indexed.graph().expect("graph").callers_of(&index),
    project.indexed().graph().expect("graph").callers_of(&index)
  );
}

fn assert_matches_a_full_reindex(project: &Project, indexed: &ProjectIndex, files: &[&str]) {
  let expected = project.indexed();

  for file in files {
    assert_eq!(
      indexed.graph().expect("graph").callers_of(file),
      expected.graph().expect("graph").callers_of(file)
    );
  }
}

#[test]
fn adds_the_layout_call_sites_of_a_view_added_after_the_initial_index() {
  let project = Project::new("layout_view_added");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let mut indexed = project.indexed();
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  assert!(indexed.handle_change(&index, None));
  assert!(!indexed.handle_change(&index, None));
  assert_eq!(indexed.graph().expect("graph").callers_of(&index)[0].caller, layout);
  assert_matches_a_full_reindex(&project, &indexed, &[&index]);

  assert!(indexed.remove(&index));
  assert!(indexed.handle_change(&index, None));
  assert_matches_a_full_reindex(&project, &indexed, &[&index]);
}

#[test]
fn adds_the_unsaved_yield_of_a_layout_to_a_view_added_after_the_initial_index() {
  let project = Project::new("layout_view_added_unsaved");
  let layout = project.write("app/views/layouts/application.html.erb", "<body></body>");
  let mut indexed = project.indexed();
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  indexed.handle_change(&layout, Some("<main><%= yield %></main>"));

  assert!(indexed.handle_change(&index, None));
  assert_eq!(indexed.graph().expect("graph").callers_of(&index)[0].ancestors, vec!["main"]);
}

#[test]
fn detaches_views_from_their_layout_when_a_more_specific_layout_without_a_yield_is_added() {
  let project = Project::new("layout_specific_without_yield");
  project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let mut indexed = project.indexed();
  let posts = project.write("app/views/layouts/posts.html.erb", "<main></main>");

  assert!(indexed.handle_change(&posts, None));
  assert!(!indexed.handle_change(&posts, None));
  assert!(indexed.graph().expect("graph").callers_of(&index).is_empty());
  assert_matches_a_full_reindex(&project, &indexed, &[&index]);
}

#[test]
fn reports_no_change_when_an_added_layout_is_not_used_by_any_view() {
  let project = Project::new("layout_unused");
  project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let mut indexed = project.indexed();
  let comments = project.write("app/views/layouts/comments.html.erb", "<body></body>");

  assert!(!indexed.handle_change(&comments, None));
  assert_matches_a_full_reindex(&project, &indexed, &[&index]);
}

#[test]
fn moves_views_to_the_next_matching_layout_when_their_layout_is_deleted() {
  let project = Project::new("layout_fallback");
  let application = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let posts = project.write("app/views/layouts/posts.html.erb", "<main><%= yield %></main>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let mut indexed = project.indexed();

  fs::remove_file(&posts).expect("remove");

  assert!(indexed.remove(&posts));
  assert!(!indexed.remove(&posts));
  assert_eq!(indexed.graph().expect("graph").callers_of(&index)[0].caller, application);
  assert_matches_a_full_reindex(&project, &indexed, &[&index]);
}

#[test]
fn reports_no_change_for_an_unchanged_template_that_renders_partials() {
  let project = Project::new("unchanged_renders");
  project.write("app/views/posts/show.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let entry = project.write(
    "app/views/posts/index.html.erb",
    r#"<table><%= render "posts/row" %></table><%= render "posts/missing" %>"#,
  );
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");
  let mut indexed = project.indexed();

  assert!(!indexed.handle_change(&entry, None));
  assert_matches_a_full_reindex(&project, &indexed, &[&row]);
}

#[test]
fn does_not_restore_the_layout_call_sites_of_a_deleted_view() {
  let project = Project::new("layout_deleted_view");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");
  let show = project.write("app/views/posts/show.html.erb", "<p></p>");

  let mut indexed = project.indexed();

  indexed.handle_change(&layout, Some("<body></body>"));
  indexed.remove(&index);
  indexed.handle_change(&layout, None);

  let graph = indexed.graph().expect("graph");

  assert!(graph.callers_of(&index).is_empty());
  assert_eq!(graph.callers_of(&show).len(), 1);
}

#[test]
fn does_not_add_layout_call_sites_when_layouts_are_not_resolved() {
  let project = Project::new("layouts_not_resolved");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  let mut indexed = ProjectIndex::with_layouts(&project.root, false);
  indexed.index_all();

  assert!(!indexed.handle_change(&layout, None));
  assert!(indexed.graph().expect("graph").callers_of(&index).is_empty());
}

#[test]
fn forgets_the_layout_call_sites_of_a_deleted_layout() {
  let project = Project::new("layout_removed");
  let layout = project.write("app/views/layouts/application.html.erb", "<body><%= yield %></body>");
  let index = project.write("app/views/posts/index.html.erb", "<p></p>");

  let mut indexed = project.indexed();

  assert!(indexed.remove(&layout));
  assert!(indexed.graph().expect("graph").callers_of(&index).is_empty());
}

#[test]
fn accepts_source_for_a_template_that_has_not_been_written_to_disk() {
  let project = Project::new("buffer");
  let entry = project.write("app/views/posts/index.html.erb", r#"<html><table><%= render "posts/row" %></table></html>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  indexed.handle_change(&entry, Some(r#"<html><form><%= render "posts/row" %></form></html>"#));

  assert_eq!(
    indexed.graph().expect("graph").context_of(&row).ancestor_verdict(&[], &["form"]),
    Verdict::Always
  );
}

#[test]
fn picks_up_a_partial_added_after_the_initial_index() {
  let project = Project::new("added");
  let entry = project.write("app/views/posts/index.html.erb", r#"<html><table><%= render "posts/row" %></table></html>"#);

  let mut indexed = project.indexed();
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  indexed.handle_change(&row, None);
  indexed.handle_change(&entry, None);

  assert_eq!(
    indexed.graph().expect("graph").context_of(&row).ancestor_verdict(&[], &["table"]),
    Verdict::Always
  );
}

#[test]
fn forgets_a_partial_that_was_deleted() {
  let project = Project::new("removed");
  project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  assert!(indexed.remove(&row));
  assert_eq!(indexed.partials().expect("partials").size(), 0);
}

#[test]
fn forgets_the_call_sites_of_a_deleted_template() {
  let project = Project::new("removed_caller");
  let entry = project.write("app/views/posts/index.html.erb", r#"<table><%= render "posts/row" %></table>"#);
  let row = project.write("app/views/posts/_row.html.erb", "<tr></tr>");

  let mut indexed = project.indexed();

  assert!(indexed.remove(&entry));
  assert!(indexed.graph().expect("graph").callers_of(&row).is_empty());
}

#[test]
fn forgets_the_document_root_and_the_root_tags_of_a_deleted_template() {
  let project = Project::new("removed_document_root");
  project.write("app/views/posts/index.html.erb", "<h1></h1>");
  let print = project.write("app/views/posts/print.html.erb", "<html><%= yield :title %></html>");

  let mut indexed = project.indexed();

  assert!(indexed.graph().expect("graph").is_document_root(&print));
  assert_eq!(indexed.graph().expect("graph").roots_of(&print).tags, ["html"]);

  assert!(indexed.remove(&print));
  assert!(!indexed.graph().expect("graph").is_document_root(&print));
  assert!(indexed.graph().expect("graph").roots_of(&print).tags.is_empty());
  assert!(!indexed.remove(&print));
}

#[test]
fn reports_no_change_for_a_file_that_is_not_a_template() {
  let project = Project::new("not_template");
  project.write("app/views/posts/index.html.erb", "<table></table>");

  let mut indexed = project.indexed();
  let readme = project.root.join("README.md").to_str().expect("utf8").to_string();

  assert!(!indexed.handle_change(&readme, None));
}

#[test]
fn exposes_the_view_root_it_resolved() {
  let project = Project::new("view_root");
  project.write("app/views/posts/index.html.erb", "<div></div>");

  assert_eq!(project.indexed().view_roots().expect("view roots"), [project.root.join("app/views")]);
}
