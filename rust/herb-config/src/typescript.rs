use std::path::Path;

pub const CONTENT_MAPPER_PACKAGE: &str = "@herb-tools/ts-content-mapper";
pub const HERB_TSCONFIG_FILE: &str = "tsconfig.herb.json";

const TSCONFIG_FILE: &str = "tsconfig.json";
const TYPESCRIPT_PACKAGES: &[&str] = &["typescript", "@typescript/native"];
const MINIMUM_TYPESCRIPT_VERSION: (u64, u64) = (7, 1);

const HERB_TSCONFIG: &str = r#"{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "declaration": true,
    "incremental": true,
    "noEmit": false,
    "emitDeclarationOnly": true,
    "rootDir": ".",
    "outDir": "node_modules/.cache/herb",
    "tsBuildInfoFile": "node_modules/.cache/herb/tsconfig.tsbuildinfo"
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

fn skip_trivia(text: &str) -> &str {
  let mut rest = text;

  loop {
    rest = rest.trim_start_matches(|character: char| character.is_whitespace() || character == '\u{feff}');

    if let Some(comment) = rest.strip_prefix("//") {
      rest = comment.find('\n').map_or("", |end| &comment[end..]);
    } else if let Some((_, after)) = rest.strip_prefix("/*").and_then(|comment| comment.split_once("*/")) {
      rest = after;
    } else {
      return rest;
    }
  }
}

/// Adds a reference to `tsconfig.herb.json` and keeps the comments and the formatting of the file.
/// Returns `None` for a file that already has `references`, since these have to be edited by hand.
fn add_herb_reference(tsconfig: &str) -> Option<String> {
  if tsconfig.contains("\"references\"") {
    return None;
  }

  let after = skip_trivia(skip_trivia(tsconfig).strip_prefix('{')?);
  let before = &tsconfig[..tsconfig.len() - after.len()];
  let reference = format!(r#""references": [{{ "path": "./{HERB_TSCONFIG_FILE}" }}]"#);

  if after.starts_with('}') {
    return Some(format!("{}\n  {reference}\n{after}", before.trim_end()));
  }

  if !after.starts_with('"') {
    return None;
  }

  let separator = match &before[before.trim_end().len()..] {
    "" => " ",
    whitespace => whitespace,
  };

  Some(format!("{before}{reference},{separator}{after}"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TypeScriptContentMapperSetup {
  /// Whether the `tsconfig.json` references the new config, which editors need to find it
  pub referenced: bool,
}

/// Creates a `tsconfig.herb.json` that type-checks the templates of a project with TypeScript 7.1 or later,
/// and references it in the `tsconfig.json`.
///
/// The content mapper gets its own config, because `tsc` fails without `--runExternalCode` as soon as
/// the `tsconfig.json` of the project has one. A referenced config has to be a composite project that
/// is allowed to emit, so the options that prevent this are overridden.
///
/// Returns `None` if the project doesn't need the file, already has it, or it can't be written.
pub fn add_typescript_content_mapper(project_path: &Path) -> Option<TypeScriptContentMapperSetup> {
  let tsconfig_path = project_path.join(TSCONFIG_FILE);
  let herb_tsconfig_path = project_path.join(HERB_TSCONFIG_FILE);

  if herb_tsconfig_path.exists() {
    return None;
  }

  let tsconfig = std::fs::read(&tsconfig_path).ok()?;

  if String::from_utf8_lossy(&tsconfig).contains(CONTENT_MAPPER_PACKAGE) || !has_supported_typescript(project_path) {
    return None;
  }

  std::fs::write(herb_tsconfig_path, HERB_TSCONFIG).ok()?;

  let referenced = std::str::from_utf8(&tsconfig)
    .ok()
    .and_then(add_herb_reference)
    .is_some_and(|contents| std::fs::write(tsconfig_path, contents).is_ok());

  Some(TypeScriptContentMapperSetup { referenced })
}
