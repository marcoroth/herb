use std::path::{Path, PathBuf};

pub const PARTIAL_PREFIX: &str = "_";
pub const VARIANT_SEPARATOR: &str = "+";
pub const FORMATS: [&str; 7] = ["html", "text", "js", "css", "xml", "json", "turbo_stream"];
pub const VIEW_ROOT: &str = "app/views";
pub const LAYOUTS_DIRECTORY: &str = "layouts";
pub const APPLICATION_LAYOUT: &str = "application";
pub const MAILER_LAYOUT: &str = "mailer";
pub const MAILER_SUFFIX: &str = "_mailer";
pub const APPLICATION_DIRECTORY: &str = "application";

pub const EXTENSIONS: [&str; 6] = [".html.erb", ".html.herb", ".erb", ".herb", ".turbo_stream.erb", ".turbo_stream.herb"];

pub fn template_glob_pattern() -> String {
  let alternatives: Vec<&str> = EXTENSIONS.iter().map(|extension| &extension[1..]).collect();

  format!("*.{{{}}}", alternatives.join(","))
}

pub fn partial_glob_pattern() -> String {
  format!("{}{}", PARTIAL_PREFIX, template_glob_pattern())
}

pub fn view_root_for(project_path: &Path) -> PathBuf {
  let candidate = project_path.join(VIEW_ROOT);

  if candidate.is_dir() {
    candidate
  } else {
    project_path.to_path_buf()
  }
}

fn basename(path: &str) -> &str {
  match path.rfind('/') {
    Some(index) => &path[index + 1..],
    None => path,
  }
}

fn dirname(path: &str) -> &str {
  match path.rfind('/') {
    Some(0) => "/",
    Some(index) => &path[..index],
    None => ".",
  }
}

fn normalize(path: &str) -> String {
  let separated = path.replace('\\', "/");
  let trimmed = separated.trim_end_matches('/');

  if trimmed.is_empty() && separated.starts_with('/') {
    "/".to_string()
  } else {
    trimmed.to_string()
  }
}

pub fn format_of(file: &str) -> Option<String> {
  let normalized = normalize(file);
  let base = basename(&normalized);
  let dot = base.find('.')?;
  let extension = &base[dot..];

  let stripped = extension.strip_suffix(".erb").or_else(|| extension.strip_suffix(".herb"))?;
  let segments = stripped.strip_prefix('.')?;
  let format = segments.rsplit('.').next().unwrap_or(segments);
  let format = format.split('+').next().unwrap_or(format);

  FORMATS.contains(&format).then(|| format.to_string())
}

pub fn has_locale(file: &str) -> bool {
  let normalized = normalize(file);
  let base = basename(&normalized);

  let Some(dot) = base.find('.') else {
    return false;
  };

  let extension = &base[dot..];

  let Some(stripped) = extension.strip_suffix(".erb").or_else(|| extension.strip_suffix(".herb")) else {
    return false;
  };

  let Some(segments) = stripped.strip_prefix('.') else {
    return false;
  };

  let mut segments: Vec<&str> = segments.split('.').collect();
  let last = segments.last().map(|segment| segment.split('+').next().unwrap_or(segment));

  if last.is_some_and(|last| FORMATS.contains(&last)) {
    segments.pop();
  }

  !segments.is_empty()
}

pub fn variant_of(file: &str) -> Option<String> {
  let normalized = normalize(file);
  let base = basename(&normalized);
  let dot = base.find('.')?;
  let extension = &base[dot..];

  let stripped = extension.strip_suffix(".erb").or_else(|| extension.strip_suffix(".herb"))?;
  let (_, variant) = stripped.rsplit_once('+')?;

  (!variant.is_empty()).then(|| variant.to_string())
}

pub fn without_template_extension(partial_name: &str) -> &str {
  EXTENSIONS
    .iter()
    .filter(|extension| partial_name.ends_with(*extension))
    .max_by_key(|extension| extension.len())
    .and_then(|extension| partial_name.strip_suffix(extension))
    .unwrap_or(partial_name)
}

pub fn template_path(file: &str) -> bool {
  let normalized = normalize(file);
  let name = basename(&normalized);

  EXTENSIONS.iter().any(|extension| name.ends_with(extension))
}

pub fn partial_path(file: &str) -> bool {
  let normalized = normalize(file);
  let name = basename(&normalized);

  name.starts_with(PARTIAL_PREFIX) && EXTENSIONS.iter().any(|extension| name.ends_with(extension))
}

pub fn relative_to_view_roots(path: &str, view_roots: &[String]) -> Option<(usize, String)> {
  view_roots
    .iter()
    .enumerate()
    .find_map(|(index, root)| relative_to_view_root(path, root).map(|relative| (index, relative)))
}

fn relative_to_view_root(path: &str, view_root: &str) -> Option<String> {
  let normalized_path = normalize(path);
  let normalized_root = normalize(view_root);

  if normalized_root.is_empty() || normalized_root == "." {
    return Some(normalized_path);
  }

  if normalized_path == normalized_root {
    return Some(".".to_string());
  }

  let prefix = format!("{}/", normalized_root);

  normalized_path.strip_prefix(&prefix).map(|rest| rest.to_string())
}

fn without_extension(name: &str) -> &str {
  match name.find('.') {
    Some(index) => &name[..index],
    None => name,
  }
}

pub fn partial_name_for_roots(file: &str, view_roots: &[String]) -> Option<String> {
  view_roots.iter().find_map(|root| partial_name_for(file, root))
}

pub fn template_name_for_roots(file: &str, view_roots: &[String]) -> Option<String> {
  view_roots.iter().find_map(|root| template_name_for(file, root))
}

pub fn root_index_for(file: &str, view_roots: &[String]) -> usize {
  relative_to_view_roots(file, view_roots).map(|(index, _)| index).unwrap_or(view_roots.len())
}

pub fn partial_name_for(file: &str, view_root: &str) -> Option<String> {
  if !partial_path(file) {
    return None;
  }

  let relative = relative_to_view_root(file, view_root)?;

  if relative == "." {
    return None;
  }

  let directory = dirname(&relative);
  let name = basename(&relative);

  let stripped = name.strip_prefix(PARTIAL_PREFIX)?;
  let without = without_extension(stripped);

  if without.is_empty() {
    return None;
  }

  if directory == "." {
    Some(without.to_string())
  } else {
    Some(format!("{}/{}", directory, without))
  }
}

pub fn template_name_for(file: &str, view_root: &str) -> Option<String> {
  if partial_path(file) {
    return None;
  }

  let relative = relative_to_view_root(file, view_root)?;

  if relative == "." {
    return None;
  }

  let directory = dirname(&relative);
  let name = basename(&relative);
  let without = without_extension(name);

  if without.is_empty() {
    return None;
  }

  if directory == "." {
    Some(without.to_string())
  } else {
    Some(format!("{}/{}", directory, without))
  }
}

pub fn layout_candidates_for_roots(template_file: &str, view_roots: &[String]) -> Vec<String> {
  view_roots
    .iter()
    .map(|root| layout_candidates_for(template_file, root))
    .find(|candidates| !candidates.is_empty())
    .unwrap_or_default()
}

pub fn layout_candidates_for(template_file: &str, view_root: &str) -> Vec<String> {
  let Some(relative) = relative_to_view_root(template_file, view_root) else {
    return Vec::new();
  };

  if relative == "." || basename(&relative).starts_with(PARTIAL_PREFIX) {
    return Vec::new();
  }

  let directory = dirname(&relative);

  if directory == LAYOUTS_DIRECTORY || directory.starts_with(&format!("{}/", LAYOUTS_DIRECTORY)) {
    return Vec::new();
  }

  if directory == "." || directory == "/" {
    return vec![format!("{}/{}", LAYOUTS_DIRECTORY, APPLICATION_LAYOUT)];
  }

  let mut segments: Vec<&str> = directory.split('/').collect();
  let is_mailer = segments.last().map(|last| last.ends_with(MAILER_SUFFIX)).unwrap_or(false);
  let mut candidates = Vec::new();

  while !segments.is_empty() {
    candidates.push(format!("{}/{}", LAYOUTS_DIRECTORY, segments.join("/")));
    segments.pop();
  }

  candidates.push(format!("{}/{}", LAYOUTS_DIRECTORY, if is_mailer { MAILER_LAYOUT } else { APPLICATION_LAYOUT }));

  candidates
}

pub fn template_rank(file: &str) -> usize {
  let normalized = normalize(file);
  let base = basename(&normalized);

  let Some(dot) = base.find('.') else {
    return EXTENSIONS.len();
  };

  EXTENSIONS.iter().position(|extension| *extension == &base[dot..]).unwrap_or(EXTENSIONS.len())
}

pub fn outranks_template(candidate: &str, incumbent: &str) -> bool {
  let candidate_rank = template_rank(candidate);
  let incumbent_rank = template_rank(incumbent);

  if candidate_rank != incumbent_rank {
    return candidate_rank < incumbent_rank;
  }

  candidate < incumbent
}

pub fn template_variant(file: &str) -> Option<String> {
  let normalized = normalize(file);
  let base = basename(&normalized);
  let (_, rest) = base.split_once(VARIANT_SEPARATOR)?;
  let variant = without_extension(rest);

  if variant.is_empty() {
    None
  } else {
    Some(variant.to_string())
  }
}

pub fn without_variant(file: &str) -> String {
  let base = basename(&normalize(file)).to_string();

  match template_variant(file) {
    Some(variant) => base.replacen(&format!("{}{}", VARIANT_SEPARATOR, variant), "", 1),
    None => base,
  }
}

pub fn format_compatible(file: &str, source_file: Option<&str>) -> bool {
  let Some(caller_format) = source_file.and_then(format_of) else {
    return true;
  };

  match format_of(file) {
    None => true,
    Some(candidate) => candidate == caller_format,
  }
}

pub fn candidate_rank(file: &str, source_file: Option<&str>, view_roots: &[String]) -> (usize, usize, usize, usize) {
  let caller_format = source_file.and_then(format_of);
  let caller_variant = source_file.and_then(template_variant);

  let format = match &caller_format {
    Some(caller_format) => match format_of(file) {
      Some(candidate) if &candidate == caller_format => 0,
      None => 1,
      Some(_) => 2,
    },
    None => template_rank(&without_variant(file)),
  };

  let variant = match (&caller_variant, template_variant(file)) {
    (Some(caller), Some(candidate)) if caller == &candidate => 0,
    (_, None) => 1,
    (_, Some(_)) => 2,
  };

  (root_index_for(file, view_roots), format, variant, usize::from(has_locale(file)))
}

pub fn by_precedence(files: &mut [String]) {
  files.sort_by(|a, b| {
    if outranks_template(a, b) {
      std::cmp::Ordering::Less
    } else {
      std::cmp::Ordering::Greater
    }
  });
}
