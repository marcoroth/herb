use crate::cli::file_processor::ProcessingResult;

pub(crate) fn format_simple(result: &ProcessingResult) {
  if result.all_offenses.is_empty() {
    return;
  }

  let no_color = std::env::var("NO_COLOR").is_ok();
  let mut current_file = String::new();

  for processed in &result.all_offenses {
    if processed.filename != current_file {
      current_file = processed.filename.clone();
      println!();
      if no_color {
        println!("{}:", current_file);
      } else {
        println!("\x1b[36m{}\x1b[0m:", current_file);
      }
    }

    let offense = &processed.offense;
    let location = format!("{}:{}", offense.location.start.line, offense.location.start.column);

    let padded_location = format!("{:<8}", location);
    let severity_string = format!("{}", offense.severity);
    let is_error = severity_string == "error";

    let (severity_symbol, message_line) = if no_color {
      let symbol = if is_error { "x" } else { "!" };
      (
        symbol.to_string(),
        format!("  {} {} {} ({})", padded_location, symbol, offense.message, offense.rule),
      )
    } else {
      let symbol = if is_error {
        "\x1b[91m\u{2717}\x1b[0m" // bright red ✗
      } else {
        "\x1b[93m\u{26a0}\x1b[0m" // bright yellow ⚠
      };

      (
        symbol.to_string(),
        format!("  \x1b[90m{}\x1b[0m {} {} ({})", padded_location, symbol, offense.message, offense.rule),
      )
    };

    let _ = severity_symbol;
    println!("{}", message_line);
  }
}
