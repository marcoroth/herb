/// The `data-herb-*` attributes and the action grammar, mirroring the client's
/// `HERB_ATTRIBUTES` and `ACTION_SCHEMA`.
pub const BY_ATTRIBUTE: &str = "data-herb-by";
pub const INTO_ATTRIBUTE: &str = "data-herb-into";
pub const SLOT_ATTRIBUTE: &str = "data-herb-slot";
pub const NAME_ATTRIBUTE: &str = "data-herb-name";

pub struct ActionSchema {
  pub attribute: &'static str,
  pub operation: &'static str,
  pub needs: Option<&'static str>,
  pub step: Option<i32>,
  pub bare: bool,
}

pub const ACTION_SCHEMA: &[ActionSchema] = &[
  ActionSchema {
    attribute: "data-herb-action",
    operation: "action",
    needs: None,
    step: None,
    bare: false,
  },
  ActionSchema {
    attribute: "data-herb-set",
    operation: "set",
    needs: None,
    step: None,
    bare: false,
  },
  ActionSchema {
    attribute: "data-herb-toggle",
    operation: "toggle",
    needs: Some("boolean"),
    step: None,
    bare: false,
  },
  ActionSchema {
    attribute: "data-herb-increment",
    operation: "count",
    needs: Some("integer"),
    step: Some(1),
    bare: false,
  },
  ActionSchema {
    attribute: "data-herb-decrement",
    operation: "count",
    needs: Some("integer"),
    step: Some(-1),
    bare: false,
  },
  ActionSchema {
    attribute: "data-herb-reset",
    operation: "reset",
    needs: None,
    step: None,
    bare: true,
  },
];

pub fn action_schema_for(name: &str) -> Option<&'static ActionSchema> {
  ACTION_SCHEMA.iter().find(|schema| schema.attribute == name)
}

pub fn is_action_attribute(name: &str) -> bool {
  action_schema_for(name).is_some()
}
