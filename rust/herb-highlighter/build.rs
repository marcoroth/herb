use std::env;
use std::path::PathBuf;

const THEMES: &[(&str, &str)] = &[
  ("HERB_HIGHLIGHTER_THEME_ONEDARK", "onedark.json"),
  ("HERB_HIGHLIGHTER_THEME_GITHUB_LIGHT", "github-light.json"),
  ("HERB_HIGHLIGHTER_THEME_DRACULA", "dracula.json"),
  ("HERB_HIGHLIGHTER_THEME_TOKYO_NIGHT", "tokyo-night.json"),
  ("HERB_HIGHLIGHTER_THEME_SIMPLE", "simple.json"),
];

fn main() {
  let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
  let vendored_dir = manifest_dir.join("vendor/themes");
  let repository_dir = manifest_dir.join("../../javascript/packages/highlighter/themes");

  for (variable, file) in THEMES {
    let repository_path = repository_dir.join(file);
    let path = if repository_path.exists() { repository_path } else { vendored_dir.join(file) };

    if !path.exists() {
      panic!("{} not found, run `make vendor` in rust/ before packaging", path.display());
    }

    println!("cargo:rerun-if-changed={}", path.display());
    println!("cargo:rustc-env={}={}", variable, path.display());
  }
}
