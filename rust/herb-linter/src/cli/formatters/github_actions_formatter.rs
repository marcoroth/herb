use crate::cli::file_processor::ProcessingResult;

pub(crate) fn format_github_actions(result: &ProcessingResult) {
  for processed in &result.all_offenses {
    let offense = &processed.offense;
    let severity_string = format!("{}", offense.severity);

    let level = match severity_string.as_str() {
      "error" => "error",
      "warning" => "warning",
      _ => "notice",
    };

    let escaped_filename = escape_github_param(&processed.filename);
    let mut message = offense.message.clone();
    message.push_str(&format!(" [{}]", offense.rule));
    let escaped_message = escape_github_message(&message);

    let title = format!("{} \u{2022} herb-lint@{}", offense.rule, env!("CARGO_PKG_VERSION"));
    let escaped_title = escape_github_param(&title);

    println!(
      "\n::{}  file={},line={},col={},title={}::{}",
      level, escaped_filename, offense.location.start.line, offense.location.start.column, escaped_title, escaped_message
    );
  }
}

pub(crate) fn escape_github_message(input: &str) -> String {
  input.replace('%', "%25").replace('\n', "%0A").replace('\r', "%0D")
}

pub(crate) fn escape_github_param(input: &str) -> String {
  input
    .replace('%', "%25")
    .replace('\n', "%0A")
    .replace('\r', "%0D")
    .replace(':', "%3A")
    .replace(',', "%2C")
}
