use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RewriteError {
  pub message: String,
}

impl RewriteError {
  pub fn new(message: impl Into<String>) -> Self {
    Self { message: message.into() }
  }
}

impl fmt::Display for RewriteError {
  fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
    formatter.write_str(&self.message)
  }
}

impl std::error::Error for RewriteError {}

impl From<String> for RewriteError {
  fn from(message: String) -> Self {
    Self::new(message)
  }
}

impl From<&str> for RewriteError {
  fn from(message: &str) -> Self {
    Self::new(message)
  }
}
