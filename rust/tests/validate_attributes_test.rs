use herb::{parse, parse_with_options, AnyWarning, Location, ParserOptions};
use serde_yaml::{Mapping, Value};

fn examples() -> Vec<Value> {
  let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test/fixtures/validate_attributes.yml");
  let fixture: Value = serde_yaml::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();

  fixture["examples"].as_sequence().unwrap().clone()
}

fn format_location(location: Location) -> String {
  format!(
    "{}:{}-{}:{}",
    location.start.line, location.start.column, location.end.line, location.end.column
  )
}

fn serialize(warning: &AnyWarning) -> Value {
  let fields: Vec<(&str, Option<&str>)> = match warning {
    AnyWarning::MissingRequiredClosingTagWarning(warning) => vec![("tag_name", Some(&warning.tag_name))],
    AnyWarning::UnknownAttributeWarning(warning) => vec![
      ("tag_name", Some(&warning.tag_name)),
      ("attribute_name", Some(&warning.attribute_name)),
      ("suggestion", warning.suggestion.as_deref()),
    ],
    AnyWarning::MisplacedAttributeWarning(warning) => vec![("tag_name", Some(&warning.tag_name)), ("attribute_name", Some(&warning.attribute_name))],
    AnyWarning::InvalidAttributeValueWarning(warning) => vec![
      ("tag_name", Some(&warning.tag_name)),
      ("attribute_name", Some(&warning.attribute_name)),
      ("attribute_value", Some(&warning.attribute_value)),
      ("suggestion", warning.suggestion.as_deref()),
    ],
  };

  let mut mapping = Mapping::new();
  mapping.insert("type".into(), warning.warning_type().into());
  mapping.insert("message".into(), warning.message().into());
  mapping.insert("location".into(), format_location(warning.location()).into());

  for (name, value) in fields {
    mapping.insert(name.into(), value.map_or(Value::Null, Value::from));
  }

  Value::Mapping(mapping)
}

#[test]
fn test_shared_template_examples() {
  for example in examples() {
    let options = ParserOptions {
      validate_attributes: true,
      action_view_helpers: example.get("action_view_helpers").and_then(Value::as_bool).unwrap_or(false),
      ..ParserOptions::default()
    };

    let result = parse_with_options(example["source"].as_str().unwrap(), &options).unwrap();
    let warnings = Value::Sequence(result.warnings().iter().map(serialize).collect());

    assert_eq!(example["warnings"], warnings, "{}", example["name"].as_str().unwrap());
  }
}

#[test]
fn test_attributes_are_not_checked_by_default() {
  let result = parse("<input plceholder=\"Name\">").unwrap();

  assert_eq!(result.warnings(), &[]);
  assert!(!result.options.validate_attributes);
}

#[test]
fn test_warnings_do_not_make_a_parse_fail() {
  let options = ParserOptions {
    validate_attributes: true,
    ..ParserOptions::default()
  };

  let result = parse_with_options("<input plceholder=\"Name\">", &options).unwrap();

  assert!(result.success());
  assert_eq!(result.warnings().len(), 1);
}
