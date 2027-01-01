#![cfg(feature = "yerba")]

use std::fs;

use herb_config::{apply_mutation_to_yaml_string, create_config_yaml_string, disable_rules, enable_rules, mutate_config_file, Config, HerbConfigOptions};

fn disable(rule_name: &str) -> HerbConfigOptions {
  serde_yaml::from_str(&format!("linter:\n  rules:\n    {}:\n      enabled: false\n", rule_name)).unwrap()
}

#[test]
fn create_config_yaml_string_substitutes_the_version() {
  let yaml = create_config_yaml_string(&HerbConfigOptions::default(), Some("99.0.0")).unwrap();

  assert!(yaml.contains("version: 99.0.0"));
  assert!(!yaml.contains("version: 0.12.0"));
}

#[test]
fn create_config_yaml_string_keeps_the_template_comments() {
  let yaml = create_config_yaml_string(&HerbConfigOptions::default(), None).unwrap();

  assert!(yaml.contains("# This file configures Herb for your project and team."));
  assert!(yaml.contains("# Website: https://herb-tools.dev"));
}

#[test]
fn disabling_a_rule_preserves_surrounding_comments_and_blank_lines() {
  let original = "# my project config\nversion: 0.12.0\n\nlinter:\n  enabled: true\n\n  # keep this note\n  rules:\n    html-tag-name-lowercase:\n      enabled: true\n\nformatter:\n  enabled: false\n";

  let updated = apply_mutation_to_yaml_string(original, &disable("html-tag-name-lowercase")).unwrap();

  assert!(updated.contains("# my project config"));
  assert!(updated.contains("# keep this note"));
  assert!(updated.contains("enabled: false"));
  assert!(updated.contains("formatter:"));
  assert_eq!(updated.matches("\n\n").count(), original.matches("\n\n").count());
}

#[test]
fn disabling_a_rule_creates_the_rules_map_when_absent() {
  let original = "version: 0.12.0\n\nlinter:\n  enabled: true\n";

  let updated = apply_mutation_to_yaml_string(original, &disable("html-img-require-alt")).unwrap();

  assert!(updated.contains("rules:"));
  assert!(updated.contains("html-img-require-alt:"));
  assert!(updated.contains("enabled: false"));
}

#[test]
fn mutate_config_file_writes_in_place_and_creates_when_missing() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  mutate_config_file(&config_path, &HerbConfigOptions::default(), Some("0.12.0")).unwrap();
  assert!(config_path.exists());

  let created = fs::read_to_string(&config_path).unwrap();
  assert!(created.contains("# This file configures Herb for your project and team."));

  mutate_config_file(&config_path, &disable("erb-no-empty-tags"), None).unwrap();

  let updated = fs::read_to_string(&config_path).unwrap();
  assert!(updated.contains("# This file configures Herb for your project and team."));
  assert!(updated.contains("erb-no-empty-tags:"));
}

#[test]
fn mutating_a_sequence_value_produces_loadable_yaml() {
  let original = "version: 0.12.0\n\nfiles:\n  include:\n    - \"**/*.custom.erb\"\n  exclude:\n    - \"**/*.old.erb\"\n";
  let mutation: HerbConfigOptions = serde_yaml::from_str("files:\n  include:\n    - \"**/*.new.erb\"\n").unwrap();

  let updated = apply_mutation_to_yaml_string(original, &mutation).unwrap();
  let parsed: serde_yaml::Value = serde_yaml::from_str(&updated).unwrap();

  let include = parsed["files"]["include"].as_sequence().unwrap();

  assert_eq!(include.len(), 1);
  assert_eq!(include[0].as_str().unwrap(), "**/*.new.erb");
  assert_eq!(parsed["files"]["exclude"][0].as_str().unwrap(), "**/*.old.erb");
}

#[test]
fn mutating_a_config_with_anchors_and_aliases_keeps_it_loadable() {
  let original = "version: 0.12.0\n\nlinter:\n  enabled: &flag true\n\nformatter:\n  enabled: *flag\n";
  let mutation: HerbConfigOptions = serde_yaml::from_str("linter:\n  enabled: false\n").unwrap();

  let updated = apply_mutation_to_yaml_string(original, &mutation).unwrap();

  serde_yaml::from_str::<serde_yaml::Value>(&updated).expect("mutated config must still load");
}

#[test]
fn a_mutation_that_would_produce_invalid_yaml_is_rejected() {
  let original = "version: 0.12.0\n\nfiles:\n  include: &patterns\n    - \"a.erb\"\n  exclude: *patterns\n";
  let mutation: HerbConfigOptions = serde_yaml::from_str("files:\n  include:\n    - \"b.erb\"\n").unwrap();

  match apply_mutation_to_yaml_string(original, &mutation) {
    Ok(updated) => {
      serde_yaml::from_str::<serde_yaml::Value>(&updated).expect("if the mutation is applied the result must load");
    }
    Err(error) => assert!(error.contains("invalid YAML"), "unexpected error: {}", error),
  }
}

#[test]
fn a_rejected_mutation_leaves_the_config_file_untouched() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");
  let original = "version: 0.12.0\n\nfiles:\n  include: &patterns\n    - \"a.erb\"\n  exclude: *patterns\n";

  fs::write(&config_path, original).unwrap();

  let mutation: HerbConfigOptions = serde_yaml::from_str("files:\n  include:\n    - \"b.erb\"\n").unwrap();

  if mutate_config_file(&config_path, &mutation, None).is_err() {
    assert_eq!(fs::read_to_string(&config_path).unwrap(), original);
  }

  serde_yaml::from_str::<serde_yaml::Value>(&fs::read_to_string(&config_path).unwrap()).expect("config file must still load");
}

#[test]
fn enable_rules_enables_rules_and_keeps_the_rest_of_the_file() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  fs::write(
    &config_path,
    "# project config\nversion: 0.8.0\n\nlinter:\n  rules:\n    # keep this note\n    existing-rule:\n      enabled: false\n      severity: warning\n",
  )
  .unwrap();

  let result = enable_rules(&config_path, &["existing-rule", "new-rule", "new-rule"], None).unwrap();

  assert_eq!(result.enabled, ["existing-rule", "new-rule"]);
  assert!(result.already_enabled.is_empty());
  assert!(!result.created);

  assert_eq!(
    fs::read_to_string(&config_path).unwrap(),
    "# project config\nversion: 0.8.0\n\nlinter:\n  rules:\n    # keep this note\n    existing-rule:\n      enabled: true\n      severity: warning\n    new-rule:\n      enabled: true\n"
  );
}

#[test]
fn enable_rules_leaves_the_file_untouched_when_every_rule_is_already_enabled() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");
  let original = "version: 0.8.0\nlinter:\n  rules:\n    some-rule: { enabled: true }   # inline\n";

  fs::write(&config_path, original).unwrap();

  let result = enable_rules(&config_path, &["some-rule"], None).unwrap();

  assert!(result.enabled.is_empty());
  assert_eq!(result.already_enabled, ["some-rule"]);
  assert_eq!(fs::read_to_string(&config_path).unwrap(), original);
}

#[test]
fn enable_rules_creates_a_missing_config_file_from_the_template() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  let result = enable_rules(&config_path, &["some-rule", "other-rule"], Some("0.12.0")).unwrap();
  let contents = fs::read_to_string(&config_path).unwrap();
  let parsed: serde_yaml::Value = serde_yaml::from_str(&contents).unwrap();

  assert!(result.created);
  assert!(contents.contains("# This file configures Herb for your project and team."));
  assert!(contents.contains("version: 0.12.0"));
  assert_eq!(parsed["linter"]["rules"]["some-rule"]["enabled"].as_bool(), Some(true));
  assert_eq!(parsed["linter"]["rules"]["other-rule"]["enabled"].as_bool(), Some(true));
}

fn assert_enables_target(original: &str, expected: &str) {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  fs::write(&config_path, original).unwrap();

  let result = enable_rules(&config_path, &["target"], None).unwrap();

  assert_eq!(result.enabled, ["target"]);
  assert_eq!(fs::read_to_string(&config_path).unwrap(), expected);
}

#[test]
fn enable_rules_keeps_the_options_of_an_aliased_rule() {
  assert_enables_target("version: 0.11.3\nlinter:\n  rules:\n    other: &disabled\n      enabled: false\n      severity: warning\n    target: *disabled\n", "version: 0.11.3\nlinter:\n  rules:\n    other: &disabled\n      enabled: false\n      severity: warning\n    target:\n      <<: *disabled\n      enabled: true\n");
}

#[test]
fn enable_rules_supports_anchor_definitions() {
  assert_enables_target(
    "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target: *off\n",
    "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target:\n      <<: *off\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_supports_empty_rules() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules:\n",
    "version: 0.11.3\nlinter:\n  rules:\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_keeps_the_options_of_a_flow_mapping() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules:\n    target: { severity: warning } # note\n",
    "version: 0.11.3\nlinter:\n  rules:\n    target:\n      severity: warning # note\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_adds_a_rule_to_a_flow_mapping() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules: { other: { enabled: false } }\n",
    "version: 0.11.3\nlinter:\n  rules:\n    other: { enabled: false }\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_supports_an_empty_flow_mapping() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules: {}\n",
    "version: 0.11.3\nlinter:\n  rules:\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_supports_a_file_with_only_comments() {
  assert_enables_target("# hi\n", "# hi\nlinter:\n  rules:\n    target:\n      enabled: true\n");
}

#[test]
fn load_for_cli_creates_a_missing_explicit_config_file() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join("config/.herb.yml");

  Config::load_for_cli(&config_path, None, true).unwrap();

  assert!(fs::read_to_string(&config_path)
    .unwrap()
    .contains("# This file configures Herb for your project and team."));
}

#[test]
fn enable_rules_keeps_inherited_rules_of_an_aliased_section() {
  assert_enables_target("version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter: *base\n", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: true\n      severity: warning\n");
}

#[test]
fn enable_rules_keeps_inherited_rules_of_a_merged_section() {
  assert_enables_target("version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  enabled: true\n", "version: 0.11.3\nx-base: &base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: false\n      severity: warning\nlinter:\n  <<: *base\n  enabled: true\n  rules:\n    other:\n      enabled: false\n    target:\n      enabled: true\n      severity: warning\n");
}

#[test]
fn enable_rules_keeps_the_anchor_of_an_empty_rule() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules:\n    target: &empty {}\n    other: *empty\n",
    "version: 0.11.3\nlinter:\n  rules:\n    target: &empty\n      enabled: true\n    other: *empty\n",
  );
}

#[test]
fn enable_rules_keeps_aliases_in_a_flow_mapping() {
  assert_enables_target("version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules: { other: *off, \"quoted\": { severity: 'error' } }\n", "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    other: *off\n    \"quoted\": { severity: 'error' }\n    target:\n      enabled: true\n");
}

#[test]
fn enable_rules_adds_a_rule_to_nested_flow_mappings() {
  assert_enables_target(
    "version: 0.11.3\nlinter: { enabled: true, rules: { other: { enabled: false } } }\n",
    "version: 0.11.3\nlinter:\n  enabled: true\n  rules:\n    other: { enabled: false }\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_supports_a_sibling_named_like_a_replacement() {
  assert_enables_target("version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target: *off\n    target-replacement:\n      enabled: false\n", "version: 0.11.3\nx-off: &off\n  enabled: false\nlinter:\n  rules:\n    target:\n      <<: *off\n      enabled: true\n    target-replacement:\n      enabled: false\n");
}

#[test]
fn enable_rules_replaces_an_explicit_null() {
  assert_enables_target("null\n", "linter:\n  rules:\n    target:\n      enabled: true\n");
}

#[test]
fn enable_rules_replaces_a_commented_null() {
  assert_enables_target(
    "# project config\n~\n",
    "# project config\nlinter:\n  rules:\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_keeps_a_config_with_chained_merges_loadable() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  fs::write(
    &config_path,
    "version: 0.11.3\nx-a: &a\n  rules:\n    other:\n      enabled: false\nx-b: &b\n  <<: *a\nlinter: *b\n",
  )
  .unwrap();

  enable_rules(&config_path, &["target"], None).unwrap();

  let config = Config::load(dir.path(), None).unwrap();
  let rules = config.config.linter.unwrap().rules.unwrap();

  assert_eq!(rules["other"].enabled, Some(false));
  assert_eq!(rules["target"].enabled, Some(true));
}

#[test]
fn enable_rules_keeps_the_comments_of_a_flow_mapping() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules: { # first\n    # second\n    other: { enabled: false }, # third, still third\n    # fourth\n    another: { severity: '#x' } # fifth\n    # sixth\n  } # last\n",
    "version: 0.11.3\nlinter:\n  rules: # first\n    # second\n    other: { enabled: false } # third, still third\n    # fourth\n    another: { severity: '#x' } # fifth\n    target:\n      enabled: true\n    # sixth # last\n",
  );
}

#[test]
fn enable_rules_keeps_the_comments_of_an_empty_flow_mapping() {
  assert_enables_target(
    "version: 0.11.3\nlinter:\n  rules: &rules { # first\n    # second\n  }\n",
    "version: 0.11.3\nlinter:\n  rules: &rules # first\n    # second\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_reports_values_that_are_aliased_elsewhere() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  fs::write(
    &config_path,
    "version: 0.11.3\nlinter:\n  rules:\n    scalar-anchor:\n      enabled: &flag false\n    block-anchor: &disabled\n      enabled: false\n    unused-anchor: &unused\n      enabled: false\n    scalar-alias:\n      enabled: *flag\n    block-alias:\n      <<: [*disabled]\n",
  )
  .unwrap();

  let result = enable_rules(&config_path, &["scalar-anchor", "block-anchor", "unused-anchor", "block-alias"], None).unwrap();

  assert_eq!(
    result.aliased_targets,
    ["linter.rules.scalar-anchor.enabled", "linter.rules.block-anchor.enabled"]
  );
}

#[test]
fn enable_rules_supports_a_config_written_as_a_flow_mapping() {
  assert_enables_target(
    "# project config\n{ version: 0.11.3, linter: { rules: {} } } # end\n",
    "# project config\nversion: 0.11.3\nlinter:\n  rules:\n    target:\n      enabled: true # end\n",
  );

  assert_enables_target(
    "{ version: 0.11.3 }\n",
    "version: 0.11.3\nlinter:\n  rules:\n    target:\n      enabled: true\n",
  );
}

#[test]
fn enable_rules_creates_nothing_when_no_rules_are_given() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  assert!(!enable_rules(&config_path, &[], None).unwrap().created);
  assert!(!config_path.exists());
}

#[test]
fn disable_rules_disables_rules_and_keeps_the_rest_of_the_file() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  fs::write(
    &config_path,
    "# project config\nversion: 0.8.0\n\nlinter:\n  rules:\n    existing-rule:\n      enabled: true # keep this note\n      severity: warning\n    disabled-rule:\n      enabled: false\n",
  )
  .unwrap();

  let result = disable_rules(&config_path, &["existing-rule", "disabled-rule", "new-rule", "new-rule"], None).unwrap();

  assert_eq!(result.disabled, ["existing-rule", "new-rule"]);
  assert_eq!(result.already_disabled, ["disabled-rule"]);
  assert!(result.aliased_targets.is_empty());
  assert!(!result.created);

  assert_eq!(
    fs::read_to_string(&config_path).unwrap(),
    "# project config\nversion: 0.8.0\n\nlinter:\n  rules:\n    existing-rule:\n      enabled: false # keep this note\n      severity: warning\n    disabled-rule:\n      enabled: false\n    new-rule:\n      enabled: false\n"
  );
}

#[test]
fn disable_rules_leaves_the_file_untouched_when_every_rule_is_already_disabled() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");
  let original = "version: 0.8.0\nlinter:\n  rules:\n    some-rule: { enabled: false }   # inline\n";

  fs::write(&config_path, original).unwrap();

  let result = disable_rules(&config_path, &["some-rule"], None).unwrap();

  assert!(result.disabled.is_empty());
  assert_eq!(result.already_disabled, ["some-rule"]);
  assert_eq!(fs::read_to_string(&config_path).unwrap(), original);
}

#[test]
fn disable_rules_reports_changes_to_an_anchored_rule() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");
  let original = "version: 0.11.3\nlinter:\n  rules:\n    target: &on\n      enabled: true\n      severity: warning\n    alias-rule: *on\n";

  fs::write(&config_path, original).unwrap();

  let result = disable_rules(&config_path, &["target"], None).unwrap();

  assert_eq!(result.disabled, ["target"]);
  assert_eq!(result.aliased_targets, ["linter.rules.target.enabled"]);
  assert_eq!(fs::read_to_string(&config_path).unwrap(), original.replace("enabled: true", "enabled: false"));
}

#[test]
fn disable_rules_overrides_a_rule_alias_and_keeps_its_inherited_options() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");
  let original = "version: 0.11.3\nlinter:\n  rules:\n    other: &on\n      enabled: true\n      severity: warning\n    target: *on\n";

  fs::write(&config_path, original).unwrap();

  let result = disable_rules(&config_path, &["target"], None).unwrap();

  assert_eq!(result.disabled, ["target"]);
  assert!(result.aliased_targets.is_empty());
  assert_eq!(
    fs::read_to_string(&config_path).unwrap(),
    original.replace("target: *on", "target:\n      <<: *on\n      enabled: false")
  );
}

#[test]
fn disable_rules_creates_a_missing_config_file_from_the_template() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  let result = disable_rules(&config_path, &["some-rule"], Some("0.12.0")).unwrap();
  let contents = fs::read_to_string(&config_path).unwrap();
  let parsed: serde_yaml::Value = serde_yaml::from_str(&contents).unwrap();

  assert!(result.created);
  assert!(contents.contains("# This file configures Herb for your project and team."));
  assert!(contents.contains("version: 0.12.0"));
  assert_eq!(parsed["linter"]["rules"]["some-rule"]["enabled"].as_bool(), Some(false));
}

#[test]
fn disable_rules_creates_nothing_when_no_rules_are_given() {
  let dir = tempfile::tempdir().unwrap();
  let config_path = dir.path().join(".herb.yml");

  assert!(!disable_rules(&config_path, &[], None).unwrap().created);
  assert!(!config_path.exists());
}
