use herb_rewriter::{builtin_rewriters, get_builtin_rewriter, get_builtin_rewriter_names};

#[test]
fn builtin_rewriters_returns_all_built_in_rewriters() {
  let rewriters = builtin_rewriters();

  assert_eq!(rewriters.len(), 3);
  assert!(rewriters.iter().all(|rewriter| rewriter.is_ast_rewriter()));
}

#[test]
fn get_builtin_rewriter_names_returns_the_names_in_registration_order() {
  assert_eq!(
    get_builtin_rewriter_names(),
    vec![
      "action-view-tag-helper-to-html".to_string(),
      "erb-string-to-direct-output".to_string(),
      "html-to-action-view-tag-helper".to_string(),
    ]
  );
}

#[test]
fn get_builtin_rewriter_finds_a_rewriter_by_name() {
  let rewriter = get_builtin_rewriter("html-to-action-view-tag-helper").expect("rewriter should exist");

  assert_eq!(rewriter.name(), "html-to-action-view-tag-helper");
  assert!(rewriter.description().contains("ActionView"));
}

#[test]
fn get_builtin_rewriter_returns_none_for_an_unknown_name() {
  assert!(get_builtin_rewriter("does-not-exist").is_none());
}

#[test]
fn every_built_in_rewriter_has_a_description() {
  for rewriter in builtin_rewriters() {
    assert!(!rewriter.description().is_empty(), "{} has no description", rewriter.name());
  }
}
