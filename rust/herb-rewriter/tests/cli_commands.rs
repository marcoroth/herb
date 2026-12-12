#![cfg(feature = "cli")]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

const BINARY: &str = env!("CARGO_BIN_EXE_herb-rewrite");

struct Fixture {
  directory: PathBuf,
}

impl Fixture {
  fn new(name: &str) -> Self {
    let directory = std::env::temp_dir().join(format!("herb-rewrite-{name}-{}", std::process::id()));

    let _ = fs::remove_dir_all(&directory);
    fs::create_dir_all(&directory).expect("failed to create fixture directory");

    Self { directory }
  }

  fn write(&self, name: &str, contents: &str) -> PathBuf {
    let path = self.directory.join(name);

    fs::write(&path, contents).expect("failed to write fixture file");

    path
  }

  fn read(&self, name: &str) -> String {
    fs::read_to_string(self.directory.join(name)).expect("failed to read fixture file")
  }

  fn path(&self) -> &Path {
    &self.directory
  }
}

impl Drop for Fixture {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.directory);
  }
}

fn run(arguments: &[&str], current_directory: &Path) -> Output {
  Command::new(BINARY)
    .args(arguments)
    .current_dir(current_directory)
    .env("NO_COLOR", "1")
    .output()
    .expect("failed to run herb-rewrite")
}

fn stdout(output: &Output) -> String {
  String::from_utf8_lossy(&output.stdout).to_string()
}

fn stderr(output: &Output) -> String {
  String::from_utf8_lossy(&output.stderr).to_string()
}

#[test]
fn help_is_shown_without_arguments() {
  let fixture = Fixture::new("help-without-arguments");
  let output = run(&[], fixture.path());

  assert!(output.status.success());
  assert!(stdout(&output).contains("herb-rewrite - Rewrite HTML+ERB templates"));
}

#[test]
fn help_flag_shows_usage() {
  let fixture = Fixture::new("help-flag");

  for flag in ["-h", "--help"] {
    let output = run(&[flag, "input.html.erb"], fixture.path());

    assert!(output.status.success());
    assert!(stdout(&output).contains("Usage:"));
    assert!(stdout(&output).contains("-r, --rewriter <name>"));
  }
}

#[test]
fn list_flag_lists_the_built_in_rewriters() {
  let fixture = Fixture::new("list");
  let output = run(&["--list"], fixture.path());

  assert!(output.status.success());

  let listing = stdout(&output);

  assert!(listing.contains("action-view-tag-helper-to-html"));
  assert!(listing.contains("erb-string-to-direct-output"));
  assert!(listing.contains("html-to-action-view-tag-helper"));
}

#[test]
fn missing_rewriter_reports_an_error() {
  let fixture = Fixture::new("missing-rewriter");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("no rewriter selected"));
}

#[test]
fn unknown_rewriter_reports_an_error() {
  let fixture = Fixture::new("unknown-rewriter");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb", "--rewriter", "does-not-exist"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("unknown rewriter \"does-not-exist\""));
}

#[test]
fn positional_input_is_rewritten_to_stdout() {
  let fixture = Fixture::new("positional-input");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert!(output.status.success());
  assert_eq!(stdout(&output).trim_end(), "<%= tag.div \"Hello\" %>");
}

#[test]
fn input_and_output_flags_write_to_a_file() {
  let fixture = Fixture::new("input-output-flags");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(
    &["-i", "input.html.erb", "-o", "output.html.erb", "-r", "html-to-action-view-tag-helper"],
    fixture.path(),
  );

  assert!(output.status.success());
  assert!(stdout(&output).contains("Output written to:"));
  assert_eq!(fixture.read("output.html.erb"), "<%= tag.div \"Hello\" %>");
}

#[test]
fn write_flag_rewrites_the_input_file_in_place() {
  let fixture = Fixture::new("write-flag");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb", "--write", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert!(output.status.success());
  assert_eq!(fixture.read("input.html.erb"), "<%= tag.div \"Hello\" %>");
}

#[test]
fn check_flag_fails_when_the_file_would_change() {
  let fixture = Fixture::new("check-changed");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb", "--check", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("Check failed"));
}

#[test]
fn check_flag_succeeds_when_the_file_would_not_change() {
  let fixture = Fixture::new("check-unchanged");
  fixture.write("input.html.erb", "<%= name %>");

  let output = run(&["input.html.erb", "--check", "-r", "erb-string-to-direct-output"], fixture.path());

  assert!(output.status.success());
}

#[test]
fn stats_flag_reports_statistics() {
  let fixture = Fixture::new("stats");
  fixture.write("input.html.erb", "<div>Hello</div>");

  let output = run(&["input.html.erb", "--stats", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert!(output.status.success());

  let statistics = stderr(&output);

  assert!(statistics.contains("Rewriting Statistics:"));
  assert!(statistics.contains("Input size:"));
  assert!(statistics.contains("Output size:"));
  assert!(statistics.contains("html-to-action-view-tag-helper"));
}

#[test]
fn multiple_rewriters_are_applied_in_order() {
  let fixture = Fixture::new("multiple-rewriters");
  fixture.write("input.html.erb", "<div><%= \"Hello\" %></div>");

  let output = run(
    &["input.html.erb", "-r", "erb-string-to-direct-output", "-r", "html-to-action-view-tag-helper"],
    fixture.path(),
  );

  assert!(output.status.success());
  assert_eq!(stdout(&output).trim_end(), "<%= tag.div do %>Hello<% end %>");
}

#[test]
fn parser_options_are_scoped_to_the_selected_rewriters() {
  let fixture = Fixture::new("scoped-parser-options");
  let template = "<time class=<%= current? ? \"now\" : \"then\" %>>x</time>";

  fixture.write("input.html.erb", template);

  let output = run(&["input.html.erb", "-r", "erb-string-to-direct-output"], fixture.path());

  assert!(output.status.success());
  assert_eq!(stdout(&output).trim_end(), template);
}

#[test]
fn parse_errors_are_reported() {
  let fixture = Fixture::new("parse-errors");
  fixture.write("input.html.erb", "<div class=\"unclosed");

  let output = run(&["input.html.erb", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("Parse errors:"));
}

#[test]
fn missing_input_file_is_reported() {
  let fixture = Fixture::new("missing-input");

  let output = run(&["does-not-exist.html.erb", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("Error:"));
}

#[test]
fn glob_flag_processes_every_matching_file() {
  let fixture = Fixture::new("glob");
  fixture.write("one.html.erb", "<div>One</div>");
  fixture.write("two.html.erb", "<div>Two</div>");

  let output = run(&["*.html.erb", "--glob", "--write", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert!(output.status.success());
  assert!(stdout(&output).contains("Processing 2 files..."));
  assert!(stdout(&output).contains("Files rewritten: 2"));
  assert_eq!(fixture.read("one.html.erb"), "<%= tag.div \"One\" %>");
  assert_eq!(fixture.read("two.html.erb"), "<%= tag.div \"Two\" %>");
}

#[test]
fn glob_flag_with_check_fails_when_files_would_change() {
  let fixture = Fixture::new("glob-check");
  fixture.write("one.html.erb", "<div>One</div>");

  let output = run(&["*.html.erb", "--glob", "--check", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert_eq!(fixture.read("one.html.erb"), "<div>One</div>");
}

#[test]
fn glob_flag_with_verbose_prints_a_line_per_file() {
  let fixture = Fixture::new("glob-verbose");
  fixture.write("one.html.erb", "<%= name %>");

  let output = run(&["*.html.erb", "--glob", "--verbose", "-r", "erb-string-to-direct-output"], fixture.path());

  assert!(output.status.success());
  assert!(stdout(&output).contains("Unchanged"));
}

#[test]
fn glob_flag_reports_when_no_files_match() {
  let fixture = Fixture::new("glob-no-match");

  let output = run(&["*.does-not-exist", "--glob", "-r", "html-to-action-view-tag-helper"], fixture.path());

  assert_eq!(output.status.code(), Some(1));
  assert!(stderr(&output).contains("No files found matching:"));
}
