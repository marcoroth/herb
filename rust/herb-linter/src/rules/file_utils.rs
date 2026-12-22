pub fn is_partial_file(file_name: &str) -> bool {
  let basename = file_name.rsplit('/').next().or_else(|| file_name.rsplit('\\').next()).unwrap_or(file_name);

  basename.starts_with('_')
}

pub fn get_basename(file_path: &str) -> String {
  match file_path.rfind(['/', '\\']) {
    Some(index) => file_path[index + 1..].to_string(),
    None => file_path.to_string(),
  }
}

/// A template under `app/components/` belongs to a component, not to a partial.
pub fn is_component_template(file_name: Option<&str>) -> bool {
  let file_name = match file_name {
    Some(file_name) => file_name,
    None => return false,
  };

  format!("/{}", file_name.replace('\\', "/")).contains("/app/components/")
}
