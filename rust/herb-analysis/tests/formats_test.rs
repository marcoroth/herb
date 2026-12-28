use std::fs;
use std::ops::Deref;
use std::path::{Path, PathBuf};

use herb_analysis::partial_index::PartialIndex;
use herb_analysis::partial_resolution::{format_of, has_locale, variant_of};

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
  let root = std::env::temp_dir().join(format!("herb-formats-{name}-{}", std::process::id()));

  let _ = fs::remove_dir_all(&root);

  Scratch(root)
}

fn write(path: &PathBuf) -> String {
  fs::create_dir_all(path.parent().unwrap()).unwrap();
  fs::write(path, "<div></div>\n").unwrap();

  path.to_str().unwrap().to_string()
}

#[test]
fn reads_the_format_out_of_a_filename() {
  assert_eq!(Some("html".to_string()), format_of("app/views/posts/_row.html.erb"));
  assert_eq!(Some("turbo_stream".to_string()), format_of("app/views/posts/_row.turbo_stream.erb"));
  assert_eq!(Some("html".to_string()), format_of("app/views/posts/_row.html.herb"));
  assert_eq!(None, format_of("app/views/posts/_row.erb"));
  assert_eq!(None, format_of("app/views/posts/_row.herb"));
  assert_eq!(Some("html".to_string()), format_of("app/views/posts/_row.en.html.erb"));
}

#[test]
fn a_caller_reaches_the_partial_matching_its_own_format() {
  let root = scratch("matching");
  let views = root.join("app/views");

  let html_caller = write(&views.join("posts/index.html.erb"));
  let turbo_caller = write(&views.join("posts/index.turbo_stream.erb"));
  let html_partial = write(&views.join("posts/_row.html.erb"));
  let turbo_partial = write(&views.join("posts/_row.turbo_stream.erb"));

  let index = PartialIndex::new(
    &[views],
    vec![html_caller.clone(), turbo_caller.clone(), html_partial.clone(), turbo_partial.clone()],
  );

  assert_eq!(html_partial, index.resolve("posts/row", Some(&html_caller))[0]);
  assert_eq!(turbo_partial, index.resolve("posts/row", Some(&turbo_caller))[0]);
}

#[test]
fn a_formatless_partial_serves_any_caller() {
  let root = scratch("formatless");
  let views = root.join("app/views");

  let turbo_caller = write(&views.join("posts/index.turbo_stream.erb"));
  let partial = write(&views.join("posts/_row.erb"));

  let index = PartialIndex::new(&[views], vec![turbo_caller.clone(), partial.clone()]);

  assert_eq!(partial, index.resolve("posts/row", Some(&turbo_caller))[0]);
}

#[test]
fn a_formatless_partial_loses_to_an_exact_format_match() {
  let root = scratch("exact-wins");
  let views = root.join("app/views");

  let turbo_caller = write(&views.join("posts/index.turbo_stream.erb"));
  let formatless = write(&views.join("posts/_row.erb"));
  let turbo_partial = write(&views.join("posts/_row.turbo_stream.erb"));

  let index = PartialIndex::new(&[views], vec![turbo_caller.clone(), formatless, turbo_partial.clone()]);

  assert_eq!(turbo_partial, index.resolve("posts/row", Some(&turbo_caller))[0]);
}

#[test]
fn extension_precedence_still_decides_when_no_format_matches() {
  let root = scratch("fallback");
  let views = root.join("app/views");

  let turbo_caller = write(&views.join("posts/index.turbo_stream.erb"));
  let html_partial = write(&views.join("posts/_row.html.erb"));

  let index = PartialIndex::new(&[views], vec![turbo_caller.clone(), html_partial.clone()]);

  assert_eq!(html_partial, index.resolve("posts/row", Some(&turbo_caller))[0]);
}

#[test]
fn reads_the_variant_out_of_a_filename() {
  assert_eq!(Some("mobile".to_string()), variant_of("app/views/posts/_row.html+mobile.erb"));
  assert_eq!(Some("tablet".to_string()), variant_of("app/views/posts/_row.html+tablet.herb"));
  assert_eq!(None, variant_of("app/views/posts/_row.html.erb"));
  assert_eq!(None, variant_of("app/views/posts/_row.erb"));
}

#[test]
fn a_variant_keeps_the_format_of_its_base_template() {
  assert_eq!(Some("html".to_string()), format_of("app/views/posts/_row.html+mobile.erb"));
  assert_eq!(Some("turbo_stream".to_string()), format_of("app/views/posts/_row.turbo_stream+mobile.erb"));
}

#[test]
fn the_plain_template_is_preferred_over_a_variant() {
  let root = scratch("variant");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index.html.erb"));
  let variant = write(&views.join("posts/_row.html+mobile.erb"));
  let plain = write(&views.join("posts/_row.html.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), variant.clone(), plain.clone()]);
  let resolved = index.resolve("posts/row", Some(&caller));

  assert_eq!(plain, resolved[0]);
  assert!(resolved.contains(&variant), "the variant is still reachable: {resolved:?}");
}

#[test]
fn a_variant_caller_keeps_its_own_format() {
  let root = scratch("variant-format");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index.html+phone.erb"));
  let json = write(&views.join("posts/_row.json+phone.erb"));
  let html = write(&views.join("posts/_row.html.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), json, html.clone()]);

  assert_eq!(Some(html), index.resolve_for_caller("posts/row", Some(&caller)));
}

#[test]
fn a_variant_caller_still_reaches_its_matching_variant() {
  let root = scratch("variant-match");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index.html+phone.erb"));
  let variant = write(&views.join("posts/_row.html+phone.erb"));
  let plain = write(&views.join("posts/_row.html.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), variant.clone(), plain]);

  assert_eq!(Some(variant), index.resolve_for_caller("posts/row", Some(&caller)));
}

#[test]
fn a_formatless_caller_still_reaches_its_matching_variant() {
  let root = scratch("formatless-variant");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index+phone.erb"));
  let variant = write(&views.join("posts/_row.html+phone.erb"));
  let plain = write(&views.join("posts/_row.html.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), variant.clone(), plain]);

  assert_eq!(Some(variant), index.resolve_for_caller("posts/row", Some(&caller)));
}

#[test]
fn a_variant_caller_reaches_the_variant_of_its_own_format() {
  let root = scratch("variant-of-format");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index.turbo_stream+phone.erb"));
  let html_variant = write(&views.join("posts/_row.html+phone.erb"));
  let turbo_base = write(&views.join("posts/_row.turbo_stream.erb"));
  let turbo_variant = write(&views.join("posts/_row.turbo_stream+phone.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), html_variant, turbo_base, turbo_variant.clone()]);

  assert_eq!(Some(turbo_variant), index.resolve_for_caller("posts/row", Some(&caller)));
}

#[test]
fn a_formatless_caller_prefers_a_variant_over_a_localised_base() {
  let root = scratch("formatless-locale");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index+phone.erb"));
  let localised = write(&views.join("posts/_row.en.html.erb"));
  let variant = write(&views.join("posts/_row.html+phone.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), localised, variant.clone()]);

  assert_eq!(Some(variant), index.resolve_for_caller("posts/row", Some(&caller)));
}

fn resolution_matrix(root: &Path) -> Vec<(String, Option<String>)> {
  let views = root.join("app/views");
  let engine = root.join("engine/views");

  let files = vec![
    write(&views.join("posts/_row.html.erb")),
    write(&views.join("posts/_row.erb")),
    write(&views.join("posts/_row.turbo_stream.erb")),
    write(&views.join("posts/_row.html+phone.erb")),
    write(&views.join("posts/_row.turbo_stream+phone.erb")),
    write(&views.join("posts/_row.en.html.erb")),
    write(&views.join("posts/_row.json+phone.erb")),
    write(&engine.join("posts/_row.html.erb")),
    write(&engine.join("posts/_row.html+phone.erb")),
  ];

  let callers = [
    write(&views.join("posts/index.html.erb")),
    write(&views.join("posts/index.turbo_stream.erb")),
    write(&views.join("posts/index.erb")),
    write(&views.join("posts/index.html+phone.erb")),
    write(&views.join("posts/index+phone.erb")),
    write(&views.join("posts/index.turbo_stream+phone.erb")),
    write(&engine.join("posts/index.html.erb")),
  ];

  let mut templates = files;
  templates.extend(callers.iter().cloned());

  let index = PartialIndex::new(&[views.clone(), engine], templates);

  callers
    .iter()
    .map(|caller| {
      let relative = caller.strip_prefix(root.to_str().unwrap()).unwrap().trim_start_matches('/').to_string();
      let resolved = index
        .resolve_for_caller("posts/row", Some(caller))
        .map(|file| file.strip_prefix(root.to_str().unwrap()).unwrap().trim_start_matches('/').to_string());

      (relative, resolved)
    })
    .collect()
}

#[test]
fn resolves_the_same_partial_as_the_other_implementations() {
  let root = scratch("matrix");
  let resolved = resolution_matrix(&root);

  let expected: Vec<(&str, &str)> = vec![
    ("app/views/posts/index.html.erb", "app/views/posts/_row.html.erb"),
    ("app/views/posts/index.turbo_stream.erb", "app/views/posts/_row.turbo_stream.erb"),
    ("app/views/posts/index.erb", "app/views/posts/_row.html.erb"),
    ("app/views/posts/index.html+phone.erb", "app/views/posts/_row.html+phone.erb"),
    ("app/views/posts/index+phone.erb", "app/views/posts/_row.html+phone.erb"),
    ("app/views/posts/index.turbo_stream+phone.erb", "app/views/posts/_row.turbo_stream+phone.erb"),
    ("engine/views/posts/index.html.erb", "app/views/posts/_row.html.erb"),
  ];

  let actual: Vec<(&str, &str)> = resolved
    .iter()
    .map(|(caller, target)| (caller.as_str(), target.as_deref().unwrap_or("<unresolved>")))
    .collect();

  assert_eq!(expected, actual);
}

#[test]
fn reads_a_locale_only_filename_as_formatless() {
  assert_eq!(None, format_of("app/views/layouts/application.en.erb"));
  assert_eq!(None, format_of("app/views/posts/_row.md.erb"));
  assert_eq!(Some("html".to_string()), format_of("app/views/layouts/application.en.html.erb"));
  assert_eq!(Some("js".to_string()), format_of("app/views/posts/_row.js.erb"));
}

#[test]
fn reads_a_locale_out_of_a_formatless_filename() {
  assert!(!has_locale("app/views/posts/_row.erb"));
  assert!(has_locale("app/views/posts/_row.en.erb"));
  assert!(!has_locale("app/views/posts/_row.html.erb"));
  assert!(has_locale("app/views/posts/_row.en.html.erb"));
  assert!(!has_locale("app/views/posts/_row.html+phone.erb"));
  assert!(has_locale("app/views/posts/_row.en.html+phone.erb"));
}

#[test]
fn a_localised_formatless_partial_loses_to_the_bare_one() {
  let root = scratch("locale-bare");
  let views = root.join("app/views");

  let caller = write(&views.join("posts/index.html.erb"));
  let localised = write(&views.join("posts/_row.en.erb"));
  let bare = write(&views.join("posts/_row.erb"));

  let index = PartialIndex::new(&[views], vec![caller.clone(), localised, bare.clone()]);

  assert_eq!(Some(bare), index.resolve_for_caller("posts/row", Some(&caller)));
}
