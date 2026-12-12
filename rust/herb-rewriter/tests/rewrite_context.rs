use std::path::PathBuf;

use herb_rewriter::{ContextValue, RewriteContext, RewriteOptions};

#[test]
fn supports_custom_properties() {
  let context = RewriteContext::new("/test").with("shallow", true).with("indent", 2.0).with("mode", "strict");

  assert_eq!(context.base_dir, PathBuf::from("/test"));
  assert_eq!(context.boolean("shallow"), Some(true));
  assert_eq!(context.number("indent"), Some(2.0));
  assert_eq!(context.string("mode"), Some("strict"));
  assert_eq!(context.get("missing"), None);
}

#[test]
fn custom_properties_can_be_set_after_construction() {
  let mut context = RewriteContext::new("/test");

  context.set("include_body", false);

  assert_eq!(context.get("include_body"), Some(&ContextValue::Boolean(false)));
}

#[test]
fn typed_accessors_return_none_for_mismatched_types() {
  let context = RewriteContext::new("/test").with("shallow", true);

  assert_eq!(context.string("shallow"), None);
  assert_eq!(context.number("shallow"), None);
}

#[test]
fn file_path_is_optional() {
  let without_file_path = RewriteContext::new("/test");
  let with_file_path = RewriteContext::new("/test").with_file_path("/test/file.html.erb");

  assert_eq!(without_file_path.file_path, None);
  assert_eq!(with_file_path.file_path, Some(PathBuf::from("/test/file.html.erb")));
}

#[test]
fn options_build_a_context_with_the_configured_base_dir() {
  let context = RewriteOptions::new().with_base_dir("/custom/path").context();

  assert_eq!(context.base_dir, PathBuf::from("/custom/path"));
  assert_eq!(context.file_path, None);
}

#[test]
fn options_default_the_base_dir_to_the_current_directory() {
  let context = RewriteOptions::new().context();

  assert_eq!(context.base_dir, std::env::current_dir().unwrap());
}

#[test]
fn options_pass_the_file_path_through_to_the_context() {
  let context = RewriteOptions::new().with_file_path("/custom/path/file.html.erb").context();

  assert_eq!(context.file_path, Some(PathBuf::from("/custom/path/file.html.erb")));
}
