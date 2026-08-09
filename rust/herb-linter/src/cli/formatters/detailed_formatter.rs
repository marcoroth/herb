use crate::cli::argument_parser::CliArguments;
use crate::cli::file_processor::{ProcessedFile, ProcessingResult};
use crate::cli::formatters::base_formatter::BaseFormatter;
use crate::cli::summary_reporter::{hyperlink, Paint};
use herb_linter::offense::Offense;

use herb_config::Severity;
use herb_highlighter::{
  Diagnostic, DiagnosticSeverity, DiffRenderOptions, HighlightDiagnosticOptions, HighlightOptions, Highlighter, LineWrapper, SerializedLocation,
};

use herb::action_view_partial_callers::{AncestorChain, CallSiteKind};

const INDENT: &str = "        ";

fn frame_verb(via: CallSiteKind) -> &'static str {
  match via {
    CallSiteKind::Render => "rendered from",
    CallSiteKind::Layout => "rendered into",
    CallSiteKind::Declaration => "declared at",
  }
}

fn diagnostic_severity(severity: &Severity) -> DiagnosticSeverity {
  match severity {
    Severity::Error => DiagnosticSeverity::Error,
    Severity::Warning => DiagnosticSeverity::Warning,
    Severity::Info => DiagnosticSeverity::Info,
    Severity::Hint => DiagnosticSeverity::Hint,
  }
}

fn diagnostic_for(offense: &Offense) -> Diagnostic {
  let mut diagnostic = Diagnostic::new(
    offense.message.clone(),
    SerializedLocation::from(
      offense.location.start.line as usize,
      offense.location.start.column as usize,
      offense.location.end.line as usize,
      offense.location.end.column as usize,
    ),
    diagnostic_severity(&offense.severity),
  );

  diagnostic.code = Some(offense.rule.clone());
  diagnostic.source = Some(offense.source.clone());

  diagnostic
}

fn file_url(path: &std::path::Path) -> String {
  format!("file://{}", path.display())
}

pub(crate) struct DetailedFormatter {
  base: BaseFormatter,
  highlighter: Highlighter,
  paint: Paint,
  wrap_lines: bool,
  truncate_lines: bool,
  show_fix_diff: bool,
  previews_rendered: bool,
  frame_sources: std::collections::HashMap<String, String>,
}

impl DetailedFormatter {
  pub(crate) fn new(arguments: &CliArguments, project_path: Option<std::path::PathBuf>, previews_rendered: bool) -> Option<Self> {
    let highlighter = match Highlighter::new(&arguments.theme) {
      Ok(highlighter) => highlighter,
      Err(error) => {
        eprintln!("Error: {error}");

        return None;
      }
    };

    Some(Self {
      base: BaseFormatter::new(project_path),
      highlighter,
      paint: Paint::new(),
      wrap_lines: arguments.wrap_lines,
      truncate_lines: arguments.truncate_lines,
      show_fix_diff: arguments.show_fix_diff,
      previews_rendered,
      frame_sources: std::collections::HashMap::new(),
    })
  }

  fn offense_separator(&self, position: usize, total: usize) -> String {
    let progress = format!("[{position}/{total}]");
    let right_padding = 16;
    let width = LineWrapper::get_terminal_width();
    let separator_length = width.saturating_sub(progress.chars().count() + 1 + right_padding);

    format!("{}  {} {}", "⎯".repeat(separator_length), progress, "⎯".repeat(4))
  }

  fn correctable_tag(&self, processed: &ProcessedFile) -> Option<String> {
    if processed.autocorrectable {
      return Some(self.paint.bold(&self.paint.green("[Correctable]")));
    }

    if processed.unsafe_autocorrectable {
      return Some(self.paint.bold(&self.paint.code("33", "[Correctable with --fix-unsafely]")));
    }

    None
  }

  fn fix_diff_hint_for(&self, processed: &ProcessedFile) -> Option<String> {
    if self.show_fix_diff || self.previews_rendered {
      return None;
    }

    if !processed.autocorrectable && !processed.unsafe_autocorrectable {
      return None;
    }

    Some(format!(
      "\n{INDENT}{}{}{}\n",
      self.paint.gray("Tip: run with "),
      self.paint.bold("--show-fix-diff"),
      self.paint.gray(" to preview the correction")
    ))
  }

  fn source_of(&mut self, file: &str) -> Option<String> {
    if let Some(cached) = self.frame_sources.get(file) {
      return if cached.is_empty() { None } else { Some(cached.clone()) };
    }

    let source = std::fs::read_to_string(self.base.absolute_path(file)).unwrap_or_default();

    self.frame_sources.insert(file.to_string(), source.clone());

    if source.is_empty() {
      None
    } else {
      Some(source)
    }
  }

  fn call_chain_for(&mut self, chain: &AncestorChain) -> Option<String> {
    if chain.frames.is_empty() {
      return None;
    }

    let mut sections: Vec<String> = Vec::new();

    for frame in chain.frames.iter().rev() {
      let location = match &frame.location {
        Some(location) => location,
        None => continue,
      };

      let nesting = if frame.ancestors.is_empty() {
        String::new()
      } else {
        self.paint.gray(&format!(
          "  {}",
          frame.ancestors.iter().map(|tag| format!("<{tag}>")).collect::<Vec<_>>().join(" › ")
        ))
      };

      let label = format!("{}:{}:{}", frame.file, location.line, location.column);
      let target = self.paint.cyan(&hyperlink(&label, &file_url(&self.base.absolute_path(&frame.file))));
      let heading = format!("{} {}{}", self.paint.gray(frame_verb(frame.via)), target, nesting);

      let source = match self.source_of(&frame.file) {
        Some(source) => source,
        None => continue,
      };

      let rendered = self.highlighter.highlight(
        &frame.file,
        &source,
        &HighlightOptions {
          focus_line: Some(location.line as usize),
          context_lines: 0,
          wrap_lines: self.wrap_lines,
          truncate_lines: self.truncate_lines,
          ..Default::default()
        },
      );

      let gutter_lines: Vec<String> = rendered
        .lines()
        .filter(|line| line.contains('│'))
        .map(|line| format!("{INDENT}{line}"))
        .collect();

      if gutter_lines.is_empty() {
        continue;
      }

      sections.push(format!("{INDENT}{heading}\n{}", gutter_lines.join("\n")));
    }

    if sections.is_empty() {
      return None;
    }

    let others = chain.occurrences.saturating_sub(1);

    let footer = if others > 0 {
      format!(
        "\n{INDENT}{}",
        self.paint.gray(&format!(
          "and {others} other call site{} nesting it the same way",
          if others == 1 { "" } else { "s" }
        ))
      )
    } else {
      String::new()
    };

    Some(format!("\n{}{}\n", sections.join("\n\n"), footer))
  }

  fn fix_diff_for(&mut self, processed: &ProcessedFile) -> Option<String> {
    let fixed_content = processed.fixed_content.as_ref()?;
    let content = self.base.content_for(processed);

    if content.is_empty() {
      return None;
    }

    let diff = self.highlighter.highlight_diff(
      &self.base.display_path(&processed.filename),
      &content,
      fixed_content,
      &DiffRenderOptions {
        context_lines: 1,
        wrap_lines: self.wrap_lines,
        truncate_lines: self.truncate_lines,
        indent: INDENT.to_string(),
        ..Default::default()
      },
    );

    if diff.is_empty() {
      return None;
    }

    let flag = if processed.unsafe_autocorrectable { "--fix-unsafely" } else { "--fix" };

    let heading = format!(
      "{}{}{}",
      self.paint.gray("Running "),
      self.paint.bold(flag),
      self.paint.gray(" would correct this to:")
    );

    Some(format!("\n{INDENT}{heading}\n\n{diff}\n"))
  }

  fn render(&mut self, processed: &ProcessedFile, content: &str) -> String {
    let diagnostic = diagnostic_for(&processed.offense);

    self.highlighter.highlight_diagnostic(
      &self.base.display_path(&processed.filename),
      &diagnostic,
      content,
      &HighlightDiagnosticOptions {
        context_lines: 2,
        wrap_lines: self.wrap_lines,
        truncate_lines: self.truncate_lines,
        code_url: Some(herb_linter::urls::rule_documentation_url(&processed.offense.rule)),
        file_url: Some(file_url(&self.base.absolute_path(&processed.filename))),
        suffix: self.correctable_tag(processed),
        ..Default::default()
      },
    )
  }

  fn trailer_for(&mut self, processed: &ProcessedFile) -> String {
    let call_chain = processed
      .offense
      .rendered_from
      .clone()
      .and_then(|chain| self.call_chain_for(&chain))
      .unwrap_or_default();

    let addition = self.fix_diff_for(processed).or_else(|| self.fix_diff_hint_for(processed)).unwrap_or_default();

    format!("{call_chain}{addition}")
  }

  pub(crate) fn format(&mut self, all_offenses: &[ProcessedFile], is_single_file: bool) {
    if all_offenses.is_empty() {
      return;
    }

    if is_single_file {
      let content = self.base.content_for(&all_offenses[0]);
      let mut sections: Vec<String> = Vec::new();

      for (index, processed) in all_offenses.iter().enumerate() {
        let rendered = self.render(processed, &content);
        let trailer = self.trailer_for(processed);

        sections.push(if trailer.is_empty() { rendered } else { format!("{rendered}{trailer}") });

        if index < all_offenses.len() - 1 {
          sections.push(self.offense_separator(index + 1, all_offenses.len()));
        }
      }

      println!("\n{}", sections.join("\n\n"));

      return;
    }

    let total = all_offenses.len();

    for (index, processed) in all_offenses.iter().enumerate() {
      let content = self.base.content_for(processed);
      let formatted = self.render(processed, &content);

      println!("\n{formatted}");

      if let Some(chain) = processed.offense.rendered_from.clone() {
        if let Some(call_chain) = self.call_chain_for(&chain) {
          println!("{call_chain}");
        }
      }

      if let Some(fix_diff) = self.fix_diff_for(processed).or_else(|| self.fix_diff_hint_for(processed)) {
        println!("{fix_diff}");
      }

      let width = LineWrapper::get_terminal_width();
      let progress_text = format!("[{}/{}]", index + 1, total);
      let right_padding = 16;
      let separator_length = width.saturating_sub(progress_text.chars().count() + 1 + right_padding);
      let left_separator = self.paint.gray(&"⎯".repeat(separator_length));
      let right_separator = self.paint.gray(&"⎯".repeat(4));
      let progress = self.paint.gray(&progress_text);

      println!(
        "{}{}",
        self.paint.code("2", &format!("{left_separator}  {progress}")),
        self.paint.code("2", &format!(" {right_separator}\n"))
      );
    }
  }
}

pub(crate) fn format_detailed(result: &ProcessingResult, arguments: &CliArguments, project_path: Option<std::path::PathBuf>) {
  if result.all_offenses.is_empty() {
    return;
  }

  let previews_rendered = result.all_offenses.iter().any(|processed| processed.fixed_content.is_some());

  let mut formatter = match DetailedFormatter::new(arguments, project_path, previews_rendered) {
    Some(formatter) => formatter,
    None => return,
  };

  let is_single_file = result.files.len() == 1;

  formatter.format(&result.all_offenses, is_single_file);
}
