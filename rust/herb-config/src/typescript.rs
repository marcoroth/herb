use std::path::Path;

pub const CONTENT_MAPPER_PACKAGE: &str = "@herb-tools/ts-content-mapper";
pub const HERB_TSCONFIG_FILE: &str = "tsconfig.herb.json";

const TSCONFIG_FILE: &str = "tsconfig.json";
const TYPESCRIPT_PACKAGES: &[&str] = &["typescript", "@typescript/native"];
const MINIMUM_TYPESCRIPT_VERSION: (u64, u64) = (7, 1);

const HERB_TSCONFIG: &str = r#"{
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
"#;

fn package_version(package_path: &Path) -> Option<String> {
  let contents = std::fs::read_to_string(package_path).ok()?;
  let package: serde_json::Value = serde_json::from_str(&contents).ok()?;

  package.get("version")?.as_str().map(str::to_string)
}

fn supports_content_mappers(version: &str) -> bool {
  let mut parts = version.split('.').map(|part| part.parse::<u64>().ok());
  let (minimum_major, minimum_minor) = MINIMUM_TYPESCRIPT_VERSION;

  let Some(major) = parts.next().flatten() else {
    return false;
  };

  let minor = parts.next().flatten();

  major > minimum_major || (major == minimum_major && minor.is_some_and(|minor| minor >= minimum_minor))
}

/// Looks for TypeScript everywhere Node.js can resolve it from the project, also in the root of a workspace.
/// A project can have TypeScript 7 as `@typescript/native` next to an older `typescript`.
fn has_supported_typescript(project_path: &Path) -> bool {
  let Ok(project_path) = std::path::absolute(project_path) else {
    return false;
  };

  project_path.ancestors().any(|directory| {
    TYPESCRIPT_PACKAGES.iter().any(|name| {
      let package_path = directory.join("node_modules").join(name).join("package.json");

      package_version(&package_path).is_some_and(|version| supports_content_mappers(&version))
    })
  })
}

/// Creates a `tsconfig.herb.json` that type-checks the templates of a project with TypeScript 7.1 or later.
///
/// The content mapper gets its own config, because `tsc` fails without `--runExternalCode` as soon as
/// the `tsconfig.json` of the project has one.
///
/// Returns true if the file was created, false if the project doesn't need it or already has it.
pub fn add_typescript_content_mapper(project_path: &Path) -> bool {
  let herb_tsconfig_path = project_path.join(HERB_TSCONFIG_FILE);

  if herb_tsconfig_path.exists() {
    return false;
  }

  let Ok(tsconfig) = std::fs::read(project_path.join(TSCONFIG_FILE)) else {
    return false;
  };

  if String::from_utf8_lossy(&tsconfig).contains(CONTENT_MAPPER_PACKAGE) {
    return false;
  }

  has_supported_typescript(project_path) && std::fs::write(herb_tsconfig_path, HERB_TSCONFIG).is_ok()
}
