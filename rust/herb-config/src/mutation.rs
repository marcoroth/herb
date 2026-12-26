use std::path::Path;

use serde_yaml::Value;

use crate::config_schema::HerbConfigOptions;
use crate::defaults::{config_template, DEFAULT_VERSION};

fn apply_mutation_to_document(document: &mut yerba::Document, mutation: &Value, prefix: &str) -> Result<(), String> {
  let mapping = match mutation.as_mapping() {
    Some(mapping) => mapping,
    None => return Ok(()),
  };

  for (key, value) in mapping {
    let key = match key.as_str() {
      Some(key) => key,
      None => continue,
    };

    let path = if prefix.is_empty() { key.to_string() } else { format!("{}.{}", prefix, key) };

    if value.is_mapping() {
      if prepare_mapping(document, &path, value)? {
        apply_mutation_to_document(document, value, &path)?;
      } else {
        insert_value(document, &path, value)?;
      }

      continue;
    }

    if value.is_sequence() {
      replace_or_insert_value(document, &path, value)?;

      continue;
    }

    set_or_insert(document, &path, value)?;
  }

  Ok(())
}

/// Makes the mapping at `path` writable. An alias is turned into a mapping that
/// merges the aliased one, so its values are kept, and a flow mapping is written
/// in block style when the mutation adds keys to it. Returns whether there is a
/// mapping to write to.
fn prepare_mapping(document: &mut yerba::Document, path: &str, mutation: &Value) -> Result<bool, String> {
  if !document.exists(path) {
    return Ok(false);
  }

  let fail = |error: yerba::YerbaError| format!("failed to update `{}`: {}", path, error);
  let source = document.source(path).unwrap_or_default().trim().to_string();

  if source.starts_with('*') {
    replace_entry(document, path, &format!("<<: {}\n", source)).map_err(fail)?;

    return Ok(true);
  }

  if document.keys_at(path).is_empty() {
    replace_entry(document, path, &yaml_text(document, path, mutation)?).map_err(fail)?;

    return Ok(true);
  }

  let adds_keys = mutation.as_mapping().is_some_and(|mapping| {
    mapping
      .keys()
      .filter_map(Value::as_str)
      .any(|key| !document.exists(&format!("{}.{}", path, key)))
  });

  if adds_keys && document.get_collection_style(path) == Some("flow") {
    document.set_collection_style(path, "block").map_err(fail)?;
  }

  Ok(true)
}

/// Inserts the new entry before deleting the old one, since nothing can be
/// inserted into a parent that has no entries left.
fn replace_entry(document: &mut yerba::Document, path: &str, text: &str) -> Result<(), yerba::YerbaError> {
  let replacement = format!("{}-replacement", path);

  document.insert_into(&replacement, text, yerba::InsertPosition::Last)?;
  document.delete(path)?;
  document.rename(&replacement, path)
}

fn yaml_text(document: &yerba::Document, path: &str, value: &Value) -> Result<String, String> {
  let json: serde_json::Value = serde_json::to_value(value).map_err(|error| error.to_string())?;
  let quote_style = document.detect_sequence_quote_style(path);
  let mut text = yerba::json_to_yaml_text(&json, &quote_style, 0);

  if !text.ends_with('\n') {
    text.push('\n');
  }

  Ok(text)
}

fn insert_value(document: &mut yerba::Document, path: &str, value: &Value) -> Result<(), String> {
  let text = yaml_text(document, path, value)?;

  document
    .insert_into(path, &text, yerba::InsertPosition::Last)
    .map_err(|error| format!("failed to insert `{}`: {}", path, error))
}

fn replace_or_insert_value(document: &mut yerba::Document, path: &str, value: &Value) -> Result<(), String> {
  if document.is_valid_selector(path) {
    document.delete(path).map_err(|error| format!("failed to replace `{}`: {}", path, error))?;
  }

  insert_value(document, path, value)
}

fn set_or_insert(document: &mut yerba::Document, path: &str, value: &Value) -> Result<(), String> {
  let text = scalar_text(value);

  if document.is_valid_selector(path) {
    let result = match value {
      Value::Bool(_) | Value::Number(_) => document.set_plain(path, &text),
      _ => document.set(path, &text),
    };
    result.map_err(|error| format!("failed to set `{}`: {}", path, error))
  } else {
    document
      .insert_into(path, &text, yerba::InsertPosition::Last)
      .map_err(|error| format!("failed to insert `{}`: {}", path, error))
  }
}

fn scalar_text(value: &Value) -> String {
  match value {
    Value::Null => String::new(),
    Value::Bool(value) => value.to_string(),
    Value::Number(value) => value.to_string(),
    Value::String(value) => value.clone(),
    other => serde_yaml::to_string(other).unwrap_or_default().trim_end().to_string(),
  }
}

fn ensure_loadable(yaml: String) -> Result<String, String> {
  match serde_yaml::from_str::<serde_yaml::Value>(&yaml) {
    Ok(_) => Ok(yaml),
    Err(error) => Err(format!("the mutation produced invalid YAML and was not applied: {}", error)),
  }
}

pub fn apply_mutation_to_yaml_string(yaml: &str, mutation: &HerbConfigOptions) -> Result<String, String> {
  let mut document = yerba::parse(yaml).map_err(|error| format!("failed to parse YAML: {}", error))?;
  let mutation = serde_yaml::to_value(mutation).map_err(|error| error.to_string())?;

  if matches!(serde_yaml::from_str(yaml), Ok(Value::Null)) {
    let separator = if yaml.is_empty() || yaml.ends_with('\n') { "" } else { "\n" };

    return ensure_loadable(format!("{}{}{}", yaml, separator, yaml_text(&document, "", &mutation)?));
  }

  apply_mutation_to_document(&mut document, &mutation, "")?;

  ensure_loadable(document.to_string())
}

pub fn create_config_yaml_string(mutation: &HerbConfigOptions, version: Option<&str>) -> Result<String, String> {
  let version = version.unwrap_or(DEFAULT_VERSION);

  let mut document = yerba::parse(config_template()).map_err(|error| format!("failed to parse config template: {}", error))?;

  document.set("version", version).map_err(|error| format!("failed to set version: {}", error))?;

  if mutation != &HerbConfigOptions::default() {
    let mutation = serde_yaml::to_value(mutation).map_err(|error| error.to_string())?;

    apply_mutation_to_document(&mut document, &mutation, "")?;
  }

  ensure_loadable(document.to_string())
}

pub fn mutate_config_file(config_path: &Path, mutation: &HerbConfigOptions, version: Option<&str>) -> Result<(), String> {
  let contents = match std::fs::read_to_string(config_path) {
    Ok(contents) => apply_mutation_to_yaml_string(&contents, mutation)?,
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => create_config_yaml_string(mutation, version)?,
    Err(error) => return Err(format!("failed to read {}: {}", config_path.display(), error)),
  };

  if let Some(parent) = config_path.parent() {
    std::fs::create_dir_all(parent).map_err(|error| format!("failed to create {}: {}", parent.display(), error))?;
  }

  std::fs::write(config_path, contents).map_err(|error| format!("failed to write {}: {}", config_path.display(), error))
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EnableRulesResult {
  pub enabled: Vec<String>,
  pub already_enabled: Vec<String>,
  pub created: bool,
}

fn explicitly_enabled_rules(yaml: &str) -> Result<Vec<String>, String> {
  let mut document: Value = serde_yaml::from_str(yaml).map_err(|error| format!("failed to parse YAML: {}", error))?;
  document.apply_merge().map_err(|error| format!("failed to parse YAML: {}", error))?;

  let rules = document
    .get("linter")
    .and_then(|linter| linter.get("rules"))
    .and_then(Value::as_mapping)
    .cloned()
    .unwrap_or_default();

  Ok(
    rules
      .iter()
      .filter(|(_, rule)| rule.get("enabled").and_then(Value::as_bool) == Some(true))
      .filter_map(|(name, _)| name.as_str().map(String::from))
      .collect(),
  )
}

/// Opts in to linter rules by setting `enabled: true` for each of them in the
/// given config file. A missing config file is created from the default template.
///
/// Rules that already set `enabled: true` are left alone. A rule that is only
/// enabled by default is still written, since the explicit value also opts it in
/// regardless of the configured `version` and `framework`.
pub fn enable_rules(config_path: &Path, rule_names: &[&str], version: Option<&str>) -> Result<EnableRulesResult, String> {
  let created = !config_path.exists();

  let existing = if created {
    Vec::new()
  } else {
    let contents = std::fs::read_to_string(config_path).map_err(|error| format!("failed to read {}: {}", config_path.display(), error))?;

    explicitly_enabled_rules(&contents)?
  };

  let mut result = EnableRulesResult { created, ..Default::default() };

  for rule_name in rule_names {
    let rule_name = rule_name.to_string();

    if result.enabled.contains(&rule_name) || result.already_enabled.contains(&rule_name) {
      continue;
    }

    if existing.contains(&rule_name) {
      result.already_enabled.push(rule_name);
    } else {
      result.enabled.push(rule_name);
    }
  }

  if !result.enabled.is_empty() {
    let rules: serde_json::Map<String, serde_json::Value> = result
      .enabled
      .iter()
      .map(|rule_name| (rule_name.clone(), serde_json::json!({ "enabled": true })))
      .collect();

    let mutation: HerbConfigOptions = serde_json::from_value(serde_json::json!({ "linter": { "rules": rules } })).map_err(|error| error.to_string())?;

    mutate_config_file(config_path, &mutation, version)?;
  }

  Ok(result)
}

pub fn add_yaml_spacing(yaml: &str) -> String {
  let lines: Vec<&str> = yaml.split('\n').collect();
  let mut result: Vec<String> = Vec::new();

  let is_top_level_key = |line: &str| {
    line.starts_with(|character: char| character.is_ascii_lowercase())
      && line
        .split(':')
        .next()
        .map(|key| key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
        .unwrap_or(false)
      && line.contains(':')
  };

  let is_nested_key =
    |line: &str| line.starts_with("    ") && line.trim_start().starts_with(|character: char| character.is_ascii_lowercase()) && line.contains(':');

  for (index, line) in lines.iter().enumerate() {
    let previous = if index > 0 { Some(lines[index - 1]) } else { None };

    if index > 0 {
      if let Some(previous) = previous {
        if is_top_level_key(line) && !previous.trim().starts_with("version:") && !previous.trim().is_empty() {
          result.push(String::new());
        }
      }
    }

    if is_nested_key(line) {
      if let Some(previous) = previous {
        if previous.starts_with("      ") {
          result.push(String::new());
        }
      }
    }

    result.push((*line).to_string());
  }

  result.join("\n")
}
