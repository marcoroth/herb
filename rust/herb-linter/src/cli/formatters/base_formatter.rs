use std::path::{Path, PathBuf};

use crate::cli::file_processor::ProcessedFile;

/// The file reading the formatters share, remembering the last file it read so
/// a run of offenses in one file costs a single read.
pub(crate) struct BaseFormatter {
  pub(crate) project_path: Option<PathBuf>,
  last_read_filename: Option<String>,
  last_read_content: String,
}

impl BaseFormatter {
  pub(crate) fn new(project_path: Option<PathBuf>) -> Self {
    Self {
      project_path,
      last_read_filename: None,
      last_read_content: String::new(),
    }
  }

  pub(crate) fn content_for(&mut self, processed: &ProcessedFile) -> String {
    if let Some(content) = processed.content.as_ref() {
      return content.clone();
    }

    if self.last_read_filename.as_deref() != Some(processed.filename.as_str()) {
      self.last_read_filename = Some(processed.filename.clone());
      self.last_read_content = std::fs::read_to_string(self.absolute_path(&processed.filename)).unwrap_or_default();
    }

    self.last_read_content.clone()
  }

  pub(crate) fn absolute_path(&self, filename: &str) -> PathBuf {
    match &self.project_path {
      Some(project_path) => project_path.join(filename),
      None => Path::new(filename).to_path_buf(),
    }
  }

  pub(crate) fn display_path(&self, filename: &str) -> String {
    let project_path = match &self.project_path {
      Some(project_path) => project_path,
      None => return filename.to_string(),
    };

    match Path::new(filename).strip_prefix(project_path) {
      Ok(relative) => relative.to_string_lossy().to_string(),
      Err(_) => filename.to_string(),
    }
  }
}
