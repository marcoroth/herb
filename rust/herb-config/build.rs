use std::env;
use std::path::PathBuf;

const ASSETS: &[(&str, &str, &str)] = &[
  ("HERB_CONFIG_DEFAULTS_YAML", "defaults.yml", "../../lib/herb/defaults.yml"),
  (
    "HERB_CONFIG_TEMPLATE_YML",
    "config-template.yml",
    "../../javascript/packages/config/src/config-template.yml",
  ),
];

fn main() {
  let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());

  for (variable, vendored, repository) in ASSETS {
    let vendored_path = manifest_dir.join("vendor").join(vendored);
    let repository_path = manifest_dir.join(repository);

    let path = if repository_path.exists() { repository_path } else { vendored_path };

    if !path.exists() {
      panic!("{} not found, run `make vendor` in rust/ before packaging", path.display());
    }

    println!("cargo:rerun-if-changed={}", path.display());
    println!("cargo:rustc-env={}={}", variable, path.display());
  }
}
