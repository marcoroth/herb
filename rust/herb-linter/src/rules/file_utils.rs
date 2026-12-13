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
