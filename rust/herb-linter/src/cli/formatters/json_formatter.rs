use crate::cli::argument_parser::CliArguments;
use crate::cli::file_processor::ProcessingResult;

pub(crate) fn format_json(result: &ProcessingResult, arguments: &CliArguments, duration: std::time::Duration) {
  let offenses: Vec<serde_json::Value> = result
    .all_offenses
    .iter()
    .map(|processed| {
      serde_json::json!({
        "filename": processed.filename,
        "message": processed.offense.message,
        "location": {
          "start": {
            "line": processed.offense.location.start.line,
            "column": processed.offense.location.start.column,
          },
          "end": {
            "line": processed.offense.location.end.line,
            "column": processed.offense.location.end.column,
          }
        },
        "severity": format!("{}", processed.offense.severity),
        "code": processed.offense.rule,
        "source": processed.offense.source,
      })
    })
    .collect();

  let timing = if arguments.show_timing {
    Some(serde_json::json!({
      "duration": duration.as_millis(),
    }))
  } else {
    None
  };

  let output = serde_json::json!({
    "offenses": offenses,
    "summary": {
      "filesChecked": result.files.len(),
      "filesWithOffenses": result.files_with_offenses,
      "totalErrors": result.total_errors,
      "totalWarnings": result.total_warnings,
      "totalInfo": result.total_info,
      "totalHints": result.total_hints,
      "totalIgnored": result.total_ignored,
      "totalOffenses": result.total_errors + result.total_warnings,
      "totalNotReported": 0,
      "ruleCount": result.rule_count,
    },
    "timing": timing,
    "completed": true,
    "clean": result.total_errors == 0 && result.total_warnings == 0,
    "message": serde_json::Value::Null,
  });

  println!("{}", serde_json::to_string_pretty(&output).unwrap());
}
