use std::fs;
use std::path::Path;

use herb_config::{add_typescript_content_mapper, HERB_TSCONFIG_FILE};

fn install_typescript(project_path: &Path, name: &str, version: &str) {
  let directory = project_path.join("node_modules").join(name);

  fs::create_dir_all(&directory).unwrap();
  fs::write(directory.join("package.json"), format!(r#"{{ "version": "{version}" }}"#)).unwrap();
}

fn write_tsconfig(project_path: &Path, content: &str) {
  fs::write(project_path.join("tsconfig.json"), content).unwrap();
}

fn herb_tsconfig(project_path: &Path) -> Option<String> {
  fs::read_to_string(project_path.join(HERB_TSCONFIG_FILE)).ok()
}

#[test]
fn creates_a_config_that_extends_the_one_of_the_project() {
  let dir = tempfile::tempdir().unwrap();

  install_typescript(dir.path(), "typescript", "7.1.2");
  write_tsconfig(dir.path(), "{ // ours\n}");

  assert!(add_typescript_content_mapper(dir.path()));

  assert_eq!(
    herb_tsconfig(dir.path()).unwrap(),
    r#"{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": true
  },
  "contentMappers": [
    {
      "package": "@herb-tools/ts-content-mapper"
    }
  ],
  "files": [],
  "include": [
    "**/*.html.erb",
    "**/*.html.herb"
  ]
}
"#
  );

  assert_eq!(fs::read_to_string(dir.path().join("tsconfig.json")).unwrap(), "{ // ours\n}");
}

#[test]
fn supports_typescript_7_1_and_later() {
  for version in ["7.1.0", "7.10.0", "8.0.0-beta"] {
    let dir = tempfile::tempdir().unwrap();

    install_typescript(dir.path(), "typescript", version);
    write_tsconfig(dir.path(), "{}");

    assert!(add_typescript_content_mapper(dir.path()), "expected TypeScript {version} to be supported");
  }
}

#[test]
fn skips_older_and_invalid_typescript_versions() {
  for version in ["5.9.3", "6.0.2", "7.0.4", "7", "next"] {
    let dir = tempfile::tempdir().unwrap();

    install_typescript(dir.path(), "typescript", version);
    write_tsconfig(dir.path(), "{}");

    assert!(!add_typescript_content_mapper(dir.path()), "expected TypeScript {version} to be skipped");
    assert_eq!(herb_tsconfig(dir.path()), None);
  }
}

#[test]
fn finds_typescript_7_next_to_an_older_version() {
  let dir = tempfile::tempdir().unwrap();

  install_typescript(dir.path(), "typescript", "6.0.2");
  install_typescript(dir.path(), "@typescript/native", "7.1.2");
  write_tsconfig(dir.path(), "{}");

  assert!(add_typescript_content_mapper(dir.path()));
}

#[test]
fn finds_typescript_in_the_root_of_a_workspace() {
  let dir = tempfile::tempdir().unwrap();
  let package = dir.path().join("packages/web");

  install_typescript(dir.path(), "typescript", "7.1.2");
  fs::create_dir_all(&package).unwrap();
  write_tsconfig(&package, "{}");

  assert!(add_typescript_content_mapper(&package));
  assert!(herb_tsconfig(&package).is_some());
}

#[test]
fn skips_a_project_without_typescript() {
  let dir = tempfile::tempdir().unwrap();

  write_tsconfig(dir.path(), "{}");

  assert!(!add_typescript_content_mapper(dir.path()));
}

#[test]
fn skips_a_project_without_a_tsconfig() {
  let dir = tempfile::tempdir().unwrap();

  install_typescript(dir.path(), "typescript", "7.1.2");

  assert!(!add_typescript_content_mapper(dir.path()));
  assert_eq!(herb_tsconfig(dir.path()), None);
}

#[test]
fn skips_a_project_that_already_uses_the_content_mapper() {
  let dir = tempfile::tempdir().unwrap();

  install_typescript(dir.path(), "typescript", "7.1.2");
  write_tsconfig(dir.path(), r#"{ "contentMappers": [{ "package": "@herb-tools/ts-content-mapper" }] }"#);

  assert!(!add_typescript_content_mapper(dir.path()));
}

#[test]
fn does_not_overwrite_an_existing_config() {
  let dir = tempfile::tempdir().unwrap();

  install_typescript(dir.path(), "typescript", "7.1.2");
  write_tsconfig(dir.path(), "{}");
  fs::write(dir.path().join(HERB_TSCONFIG_FILE), "{}").unwrap();

  assert!(!add_typescript_content_mapper(dir.path()));
  assert_eq!(herb_tsconfig(dir.path()).unwrap(), "{}");
}
