use std::path::Path;

use serde_yaml::Value;

use crate::config_schema::HerbConfigOptions;
use crate::defaults::{config_template, DEFAULT_VERSION};

/// Applies the mutation below `prefix`. `effective` holds the values at `prefix`
/// with merge keys resolved. A mapping that is only inherited through a merge key
/// is written out first, since a new key would hide everything it inherits.
fn apply_mutation_to_document(document: &mut yerba::Document, mutation: &Value, prefix: &str, effective: &Value) -> Result<(), String> {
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
      let inherited = effective.get(key).unwrap_or(&Value::Null);

      if !document.exists(&path) {
        if !inherited.is_mapping() {
          insert_value(document, &path, value)?;

          continue;
        }

        insert_value(document, &path, inherited)?;
      }

      prepare_mapping(document, &path, value)?;
      apply_mutation_to_document(document, value, &path, inherited)?;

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
/// in block style when the mutation has to add something inside of it.
fn prepare_mapping(document: &mut yerba::Document, path: &str, mutation: &Value) -> Result<(), String> {
  let source = document.source(path).unwrap_or_default().trim().to_string();

  if source.starts_with('*') {
    return replace_value(document, path, &format!("<<: {}", source));
  }

  let is_flow = document.get_collection_style(path) == Some("flow");

  if document.keys_at(path).is_empty() {
    let lines = if is_flow {
      flow_mapping_lines(document, path)?
    } else {
      vec![node_properties(&source)]
    };

    return replace_value(document, path, &format!("{}\n{}", lines.join("\n"), yaml_text(document, path, mutation)?));
  }

  if is_flow && adds_entries(document, path, mutation) {
    let lines = flow_mapping_lines(document, path)?;

    return replace_value(document, path, &lines.join("\n"));
  }

  Ok(())
}

fn adds_entries(document: &yerba::Document, path: &str, mutation: &Value) -> bool {
  mutation.as_mapping().into_iter().flatten().any(|(key, value)| {
    let Some(key) = key.as_str() else { return false };
    let path = if path.is_empty() { key.to_string() } else { format!("{}.{}", path, key) };

    !document.exists(&path) || (value.is_mapping() && (document.keys_at(&path).is_empty() || adds_entries(document, &path, value)))
  })
}

/// The anchor and tag in front of a value.
fn node_properties(source: &str) -> String {
  source
    .split_whitespace()
    .take_while(|token| token.starts_with('&') || token.starts_with('!'))
    .collect::<Vec<_>>()
    .join(" ")
}

/// The lines of the flow mapping at `path` in block style, starting with what
/// stays next to its key. Keys, values and comments are taken from the source, so
/// aliases, anchors and quotes are kept.
fn flow_mapping_lines(document: &yerba::Document, path: &str) -> Result<Vec<String>, String> {
  let fail = || format!("failed to update `{}`: could not read its entries", path);
  let source = document.to_string();
  let records = document.node_records();
  let index = records.iter().position(|record| record.selector == path).ok_or_else(fail)?;
  let mapping = &records[index].location;
  let text = source.get(mapping.start_offset..mapping.end_offset).ok_or_else(fail)?;

  let mut lines = vec![node_properties(text)];
  let mut position = mapping.start_offset + text.find('{').ok_or_else(fail)? + 1;

  for entry in records.iter().filter(|record| record.parent == Some(index)) {
    let (key, value) = (&entry.key_location, &entry.location);
    let name = source.get(key.start_offset..key.end_offset).ok_or_else(fail)?;

    push_comments(&mut lines, source.get(position..key.start_offset).ok_or_else(fail)?);

    if entry.has_value {
      let value = source.get(value.start_offset..value.end_offset).ok_or_else(fail)?;

      lines.push(format!("{}: {}", name, value.replace('\n', "\n  ")));
    } else {
      lines.push(format!("{}:", name));
    }

    position = value.end_offset;
  }

  push_comments(&mut lines, source.get(position..mapping.end_offset - 1).ok_or_else(fail)?);

  Ok(lines)
}

/// Adds the comments between two entries of a flow mapping. A comment on the same
/// line as the previous entry stays next to it.
fn push_comments(lines: &mut Vec<String>, separator: &str) {
  for (index, line) in separator.lines().enumerate() {
    let Some(start) = line.find('#') else { continue };
    let comment = line[start..].trim_end();

    match lines.last_mut() {
      Some(previous) if index == 0 => *previous = format!("{} {}", previous, comment).trim_start().to_string(),
      _ => lines.push(comment.to_string()),
    }
  }
}

/// Replaces the value at `path` in place. The first line of `value` holds the
/// anchor, tag and comment next to the key, the mapping follows on the lines after it.
fn replace_value(document: &mut yerba::Document, path: &str, value: &str) -> Result<(), String> {
  let source = document.to_string();
  let info = document.get_node_info(path);
  let key_end = info.key_location.end_offset;

  let colon = source
    .get(key_end..)
    .filter(|_| key_end > 0)
    .and_then(|rest| rest.find(':'))
    .map(|offset| key_end + offset + 1)
    .ok_or_else(|| format!("failed to update `{}`: could not locate its value", path))?;

  let value_end = info.location.end_offset.max(colon);
  let (properties, mapping) = value.split_once('\n').unwrap_or(("", value));
  let separator = if properties.is_empty() { "" } else { " " };
  let indent = " ".repeat(info.key_location.start_column + 2);
  let mapping: String = mapping.trim_end().lines().map(|line| format!("\n{}{}", indent, line)).collect();

  let updated = format!("{}{}{}{}{}", &source[..colon], separator, properties, mapping, &source[value_end..]);

  *document = yerba::parse(&updated).map_err(|error| format!("failed to update `{}`: {}", path, error))?;

  Ok(())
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

  let effective = resolve_merges(yaml)?;

  if effective.is_null() {
    let content = document.get_node_info("");
    let end = if content.value.is_some() { content.location.end_offset } else { yaml.len() };
    let start = if content.value.is_some() { content.location.start_offset } else { yaml.len() };
    let separator = if start == 0 || yaml[..start].ends_with('\n') { "" } else { "\n" };
    let text = yaml_text(&document, "", &mutation)?;
    let text = if end < yaml.len() { text.trim_end() } else { &text };

    return ensure_loadable(format!("{}{}{}{}", &yaml[..start], separator, text, &yaml[end..]));
  }

  if document.get_collection_style("") == Some("flow") && adds_entries(&document, "", &mutation) {
    document = unwrap_root_flow_mapping(&document)?;
  }

  apply_mutation_to_document(&mut document, &mutation, "", &effective)?;

  ensure_loadable(document.to_string())
}

/// Writes a config that is one flow mapping in block style, since block mappings
/// are not allowed inside of a flow mapping.
fn unwrap_root_flow_mapping(document: &yerba::Document) -> Result<yerba::Document, String> {
  let source = document.to_string();
  let location = document.get_node_info("").location;
  let lines = flow_mapping_lines(document, "")?;
  let content = lines.join("\n");

  let updated = format!("{}{}{}", &source[..location.start_offset], content.trim_start(), &source[location.end_offset..]);

  yerba::parse(&updated).map_err(|error| format!("failed to update the config: {}", error))
}

pub fn create_config_yaml_string(mutation: &HerbConfigOptions, version: Option<&str>) -> Result<String, String> {
  let version = version.unwrap_or(DEFAULT_VERSION);

  let mut document = yerba::parse(config_template()).map_err(|error| format!("failed to parse config template: {}", error))?;

  document.set("version", version).map_err(|error| format!("failed to set version: {}", error))?;

  if mutation != &HerbConfigOptions::default() {
    let mutation = serde_yaml::to_value(mutation).map_err(|error| error.to_string())?;

    let effective = resolve_merges(&document.to_string())?;

    apply_mutation_to_document(&mut document, &mutation, "", &effective)?;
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
  /// The written paths that are aliased elsewhere, so the keys using them changed too.
  pub aliased_targets: Vec<String>,
  pub created: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DisableRulesResult {
  pub disabled: Vec<String>,
  pub already_disabled: Vec<String>,
  /// The written paths that are aliased elsewhere, so the keys using them changed too.
  pub aliased_targets: Vec<String>,
  pub created: bool,
}

#[derive(Default)]
struct RulesUpdate {
  changed: Vec<String>,
  unchanged: Vec<String>,
  aliased_targets: Vec<String>,
  created: bool,
}

fn resolve_merges(yaml: &str) -> Result<Value, String> {
  let mut document: Value = serde_yaml::from_str(yaml).map_err(|error| format!("failed to parse YAML: {}", error))?;
  crate::merge::resolve_merge_keys(&mut document).map_err(|error| format!("failed to parse YAML: {}", error))?;

  Ok(document)
}

fn rules_explicitly_set_to(yaml: &str, enabled: bool) -> Result<Vec<String>, String> {
  let rules = resolve_merges(yaml)?
    .get("linter")
    .and_then(|linter| linter.get("rules"))
    .and_then(Value::as_mapping)
    .cloned()
    .unwrap_or_default();

  Ok(
    rules
      .iter()
      .filter(|(_, rule)| rule.get("enabled").and_then(Value::as_bool) == Some(enabled))
      .filter_map(|(name, _)| name.as_str().map(String::from))
      .collect(),
  )
}

/// The `enabled` paths of the given rules where the value, or a block containing
/// it, carries an anchor that is aliased elsewhere in the config.
fn aliased_rule_targets(yaml: &str, rule_names: &[String]) -> Result<Vec<String>, String> {
  let document = yerba::parse(yaml).map_err(|error| format!("failed to parse YAML: {}", error))?;
  let records = document.node_records();
  let source_of = |location: &yerba::Location| yaml.get(location.start_offset..location.end_offset).unwrap_or_default().trim();

  let aliased: Vec<&str> = records
    .iter()
    .filter(|record| record.node_type == yerba::NodeType::NotFound)
    .filter_map(|record| source_of(&record.location).strip_prefix('*'))
    .collect();

  let is_aliased = |path: &str| {
    records.iter().filter(|record| record.selector == path).any(|record| {
      node_properties(source_of(&record.location))
        .split(' ')
        .filter_map(|property| property.strip_prefix('&'))
        .any(|anchor| aliased.contains(&anchor))
    })
  };

  Ok(
    rule_names
      .iter()
      .filter(|rule_name| {
        let rule = format!("linter.rules.{}", rule_name);

        is_aliased("linter") || is_aliased("linter.rules") || is_aliased(&rule) || is_aliased(&format!("{}.enabled", rule))
      })
      .map(|rule_name| format!("linter.rules.{}.enabled", rule_name))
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
  let update = set_rules_enabled(config_path, rule_names, version, true)?;

  Ok(EnableRulesResult {
    enabled: update.changed,
    already_enabled: update.unchanged,
    aliased_targets: update.aliased_targets,
    created: update.created,
  })
}

/// Turns off linter rules by setting `enabled: false` for each of them in the
/// given config file. A missing config file is created from the default template.
///
/// Rules that already set `enabled: false` are left alone. A rule that is only
/// disabled by default is still written.
pub fn disable_rules(config_path: &Path, rule_names: &[&str], version: Option<&str>) -> Result<DisableRulesResult, String> {
  let update = set_rules_enabled(config_path, rule_names, version, false)?;

  Ok(DisableRulesResult {
    disabled: update.changed,
    already_disabled: update.unchanged,
    aliased_targets: update.aliased_targets,
    created: update.created,
  })
}

fn set_rules_enabled(config_path: &Path, rule_names: &[&str], version: Option<&str>, enabled: bool) -> Result<RulesUpdate, String> {
  let is_missing = !config_path.exists();

  let contents = if is_missing {
    String::new()
  } else {
    std::fs::read_to_string(config_path).map_err(|error| format!("failed to read {}: {}", config_path.display(), error))?
  };

  let existing = rules_explicitly_set_to(&contents, enabled)?;

  let mut update = RulesUpdate::default();

  for rule_name in rule_names {
    let rule_name = rule_name.to_string();

    if update.changed.contains(&rule_name) || update.unchanged.contains(&rule_name) {
      continue;
    }

    if existing.contains(&rule_name) {
      update.unchanged.push(rule_name);
    } else {
      update.changed.push(rule_name);
    }
  }

  if !update.changed.is_empty() {
    let rules: serde_json::Map<String, serde_json::Value> = update
      .changed
      .iter()
      .map(|rule_name| (rule_name.clone(), serde_json::json!({ "enabled": enabled })))
      .collect();

    let mutation: HerbConfigOptions = serde_json::from_value(serde_json::json!({ "linter": { "rules": rules } })).map_err(|error| error.to_string())?;

    update.aliased_targets = aliased_rule_targets(&contents, &update.changed)?;

    mutate_config_file(config_path, &mutation, version)?;

    update.created = is_missing;
  }

  Ok(update)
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
