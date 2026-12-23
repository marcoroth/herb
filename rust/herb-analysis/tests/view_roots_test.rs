use std::fs;
use std::ops::Deref;
use std::path::{Path, PathBuf};

use herb_analysis::partial_index::PartialIndex;

struct Scratch(PathBuf);

impl Deref for Scratch {
  type Target = Path;

  fn deref(&self) -> &Path {
    &self.0
  }
}

impl Drop for Scratch {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.0);
  }
}

fn scratch(name: &str) -> Scratch {
  let root = std::env::temp_dir().join(format!("herb-view-roots-{name}-{}", std::process::id()));

  let _ = fs::remove_dir_all(&root);

  Scratch(root)
}

fn write(path: &PathBuf, body: &str) {
  fs::create_dir_all(path.parent().unwrap()).unwrap();
  fs::write(path, body).unwrap();
}

#[test]
fn names_a_partial_from_a_secondary_view_root() {
  let root = scratch("secondary");
  let app = root.join("app/views");
  let engine = root.join("engines/billing/app/views");

  write(&app.join("home/index.html.erb"), "<div></div>\n");
  write(&engine.join("billing/_invoice.html.erb"), "<div></div>\n");

  let templates = vec![
    app.join("home/index.html.erb").to_str().unwrap().to_string(),
    engine.join("billing/_invoice.html.erb").to_str().unwrap().to_string(),
  ];

  let index = PartialIndex::new(&[app.clone(), engine.clone()], templates);

  assert_eq!(vec!["billing/invoice"], index.names());
}

#[test]
fn an_earlier_view_root_shadows_a_later_one() {
  let root = scratch("shadow");
  let app = root.join("app/views");
  let engine = root.join("engines/billing/app/views");

  write(&app.join("billing/_invoice.html.erb"), "<div>app</div>\n");
  write(&engine.join("billing/_invoice.html.erb"), "<div>engine</div>\n");

  let templates = vec![
    engine.join("billing/_invoice.html.erb").to_str().unwrap().to_string(),
    app.join("billing/_invoice.html.erb").to_str().unwrap().to_string(),
  ];

  let index = PartialIndex::new(&[app.clone(), engine.clone()], templates);
  let resolved = index.resolve("billing/invoice", None);

  assert_eq!(2, resolved.len());
  assert!(resolved[0].starts_with(app.to_str().unwrap()), "app view path should win, got {}", resolved[0]);
}

#[test]
fn resolves_a_sibling_within_the_root_that_owns_the_caller() {
  let root = scratch("sibling");
  let app = root.join("app/views");
  let engine = root.join("engines/billing/app/views");

  write(&engine.join("billing/index.html.erb"), "<div></div>\n");
  write(&engine.join("billing/_row.html.erb"), "<div></div>\n");

  let templates = vec![
    engine.join("billing/index.html.erb").to_str().unwrap().to_string(),
    engine.join("billing/_row.html.erb").to_str().unwrap().to_string(),
  ];

  let index = PartialIndex::new(&[app, engine.clone()], templates);
  let caller = engine.join("billing/index.html.erb").to_str().unwrap().to_string();

  assert_eq!(1, index.resolve("row", Some(&caller)).len());
}

#[test]
fn a_single_root_still_resolves() {
  let root = scratch("single");
  let app = root.join("app/views");

  write(&app.join("shared/_header.html.erb"), "<div></div>\n");

  let templates = vec![app.join("shared/_header.html.erb").to_str().unwrap().to_string()];
  let index = PartialIndex::new(std::slice::from_ref(&app), templates);

  assert_eq!(vec!["shared/header"], index.names());
  assert_eq!(1, index.resolve("shared/header", None).len());
}

#[test]
fn a_variant_does_not_cross_into_a_later_view_root() {
  let root = scratch("variant-root");
  let app = root.join("app/views");
  let engine = root.join("engines/billing/app/views");

  write(&app.join("billing/_row.html.erb"), "<div>app</div>\n");
  write(&engine.join("billing/_row.html+phone.erb"), "<div>engine</div>\n");

  let templates = vec![
    app.join("billing/_row.html.erb").to_str().unwrap().to_string(),
    engine.join("billing/_row.html+phone.erb").to_str().unwrap().to_string(),
  ];

  let index = PartialIndex::new(&[app.clone(), engine], templates);
  let caller = app.join("billing/index.html+phone.erb").to_str().unwrap().to_string();
  let resolved = index.resolve_for_caller("billing/row", Some(&caller)).unwrap();

  assert_eq!(app.join("billing/_row.html.erb").to_str().unwrap(), resolved);
}

#[test]
fn a_root_is_matched_on_a_path_boundary() {
  let root = scratch("boundary");
  let views = root.join("views");
  let admin = root.join("views_admin");

  write(&admin.join("posts/index.html.erb"), "<div></div>\n");
  write(&admin.join("posts/_row.html.erb"), "<div></div>\n");

  let templates = vec![
    admin.join("posts/index.html.erb").to_str().unwrap().to_string(),
    admin.join("posts/_row.html.erb").to_str().unwrap().to_string(),
  ];

  let index = PartialIndex::new(&[views, admin.clone()], templates);
  let caller = admin.join("posts/index.html.erb").to_str().unwrap().to_string();
  let resolved = index.resolve_for_caller("row", Some(&caller)).unwrap();

  assert_eq!(admin.join("posts/_row.html.erb").to_str().unwrap(), resolved);
}
