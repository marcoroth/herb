use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq)]
pub enum ContextValue {
  Boolean(bool),
  Number(f64),
  String(String),
}

impl From<bool> for ContextValue {
  fn from(value: bool) -> Self {
    ContextValue::Boolean(value)
  }
}

impl From<f64> for ContextValue {
  fn from(value: f64) -> Self {
    ContextValue::Number(value)
  }
}

impl From<&str> for ContextValue {
  fn from(value: &str) -> Self {
    ContextValue::String(value.to_string())
  }
}

impl From<String> for ContextValue {
  fn from(value: String) -> Self {
    ContextValue::String(value)
  }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RewriteContext {
  pub base_dir: PathBuf,

  pub file_path: Option<PathBuf>,

  pub data: HashMap<String, ContextValue>,
}

impl RewriteContext {
  pub fn new(base_dir: impl Into<PathBuf>) -> Self {
    Self {
      base_dir: base_dir.into(),
      file_path: None,
      data: HashMap::new(),
    }
  }

  pub fn with_file_path(mut self, file_path: impl Into<PathBuf>) -> Self {
    self.file_path = Some(file_path.into());

    self
  }

  pub fn with(mut self, key: &str, value: impl Into<ContextValue>) -> Self {
    self.set(key, value);

    self
  }

  pub fn set(&mut self, key: &str, value: impl Into<ContextValue>) {
    self.data.insert(key.to_string(), value.into());
  }

  pub fn get(&self, key: &str) -> Option<&ContextValue> {
    self.data.get(key)
  }

  pub fn boolean(&self, key: &str) -> Option<bool> {
    match self.get(key) {
      Some(ContextValue::Boolean(value)) => Some(*value),
      _ => None,
    }
  }

  pub fn number(&self, key: &str) -> Option<f64> {
    match self.get(key) {
      Some(ContextValue::Number(value)) => Some(*value),
      _ => None,
    }
  }

  pub fn string(&self, key: &str) -> Option<&str> {
    match self.get(key) {
      Some(ContextValue::String(value)) => Some(value),
      _ => None,
    }
  }

  pub fn base_dir(&self) -> &Path {
    &self.base_dir
  }
}
