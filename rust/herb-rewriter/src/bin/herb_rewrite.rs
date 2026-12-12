use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use colored::Colorize;
use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_config::{Config, Tool};
use herb_rewriter::{get_builtin_rewriter, get_builtin_rewriter_names, rewrite, RewriteOptions, Rewriter};
use rayon::prelude::*;

const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Default)]
struct CLIOptions {
  input: Option<String>,
  output: Option<String>,
  config_file: Option<String>,
  rewriters: Vec<String>,
  list: bool,
  check: bool,
  write: bool,
  stats: bool,
  help: bool,
  glob: bool,
  force: bool,
  verbose: bool,
}

enum Outcome {
  ReadError(String),
  RewriteError(String),
  Rewritten { changed: bool, bytes: usize },
}

fn main() {
  std::process::exit(run());
}

fn run() -> i32 {
  let options = parse_args(env::args().collect());

  if options.list {
    show_rewriters();
    return 0;
  }

  if options.help || (options.input.is_none() && !options.glob) {
    show_help();
    return 0;
  }

  if options.rewriters.is_empty() {
    eprintln!("Error: no rewriter selected. Pass at least one --rewriter, or use --list to see the available rewriters.");

    return 1;
  }

  for name in &options.rewriters {
    if get_builtin_rewriter(name).is_none() {
      eprintln!("Error: unknown rewriter \"{name}\". Use --list to see the available rewriters.");

      return 1;
    }
  }

  let current_directory = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
  let start_path = options.input.clone().unwrap_or_else(|| current_directory.to_string_lossy().to_string());
  let config_path = options.config_file.clone().unwrap_or(start_path);

  let config = match Config::load(Path::new(&config_path), Some(VERSION)) {
    Ok(config) => config,
    Err(error) => {
      eprintln!("Error: {error}");

      return 1;
    }
  };

  if options.glob {
    run_glob(&options, &config, &current_directory)
  } else {
    run_single(&options, &config, &current_directory)
  }
}

fn run_glob(options: &CLIOptions, config: &Config, current_directory: &Path) -> i32 {
  let files_config = config.get_files_config_for_tool(Tool::Linter);
  let exclude = files_config.exclude.clone().unwrap_or_default();

  let files = match &options.input {
    Some(input) => config.glob_files(std::slice::from_ref(input), current_directory, &exclude),
    None => config.find_files_for_linter(Some(current_directory)),
  };

  if files.is_empty() {
    let pattern = options.input.clone().unwrap_or_else(|| "configured patterns".to_string());
    eprintln!("No files found matching: {pattern}");
    return 1;
  }

  let mut total_files = 0;
  let mut failed_files = 0;
  let mut changed_files = 0;
  let mut total_bytes = 0;

  println!("Processing {} files...\n", files.len());

  let outcomes: Vec<Outcome> = files
    .par_iter()
    .map(|file| match fs::read_to_string(file) {
      Err(error) => Outcome::ReadError(error.to_string()),
      Ok(input) => match rewrite_source(&input, &options.rewriters, Some(file)) {
        Err(error) => Outcome::RewriteError(error),
        Ok(output) => {
          if options.write && input != output {
            if let Err(error) = fs::write(file, &output) {
              return Outcome::RewriteError(error.to_string());
            }
          }

          Outcome::Rewritten {
            changed: input != output,
            bytes: input.len(),
          }
        }
      },
    })
    .collect();

  for (file, outcome) in files.iter().zip(&outcomes) {
    match outcome {
      Outcome::ReadError(error) => {
        eprintln!("{} {}: {} - {error}", "✗".red(), file.bold(), "Error".red().bold());
        failed_files += 1;
      }

      Outcome::RewriteError(error) => {
        eprintln!("{} {}: {} - {error}", "✗".red(), file.bold(), "Failed".red().bold());
        failed_files += 1;
      }

      Outcome::Rewritten { changed, bytes } => {
        total_files += 1;
        total_bytes += bytes;

        if *changed {
          changed_files += 1;

          if options.check {
            eprintln!("{} {}: {} - would be rewritten", "✗".red(), file.bold(), "Check failed".red().bold());
          } else if options.verbose {
            println!("{} {}: {}", "✓".green(), file.bold(), "Rewritten".green());
          }
        } else if options.verbose {
          println!("{} {}: {}", "✓".green(), file.bold(), "Unchanged".green());
        }
      }
    }
  }

  println!("\nSummary:");
  println!("  Files processed: {total_files}");
  println!("  Files rewritten: {changed_files}");
  println!("  Files failed:    {failed_files}");

  if options.stats {
    println!("  Total bytes:      {total_bytes}");
  }

  if failed_files > 0 || (options.check && changed_files > 0) {
    1
  } else {
    0
  }
}

fn run_single(options: &CLIOptions, config: &Config, current_directory: &Path) -> i32 {
  let input_arg = options.input.clone().expect("input is present in single-file mode");
  let input_path = PathBuf::from(&input_arg);

  let files_config = config.get_files_config_for_tool(Tool::Linter);
  let exclude = files_config.exclude.clone().unwrap_or_default();
  let matched = config.glob_files(std::slice::from_ref(&input_arg), current_directory, &exclude);

  if matched.is_empty() && input_path.exists() {
    if !options.force {
      eprintln!("⚠️  File {input_arg} is excluded by configuration patterns.");
      eprintln!("   Use --force to rewrite it anyway.\n");
      return 0;
    }

    eprintln!("⚠️  Forcing rewriter on excluded file: {input_arg}");
    eprintln!();
  }

  let input = match fs::read_to_string(&input_path) {
    Ok(input) => input,
    Err(error) => {
      eprintln!("Error: {error}");
      return 1;
    }
  };

  let parse_result = match herb::parse_with_options(&input, &parser_options_for(&options.rewriters)) {
    Ok(parse_result) => parse_result,
    Err(error) => {
      eprintln!("Error: {error}");
      return 1;
    }
  };

  if !parse_result.recursive_errors().is_empty() {
    let messages: Vec<String> = parse_result.recursive_errors().iter().map(|error| error.message().to_string()).collect();

    eprintln!("Parse errors: {}", messages.join(", "));

    return 1;
  }

  let output = rewrite_node(parse_result, &options.rewriters, Some(&input_arg));

  if options.write {
    if let Err(error) = fs::write(&input_path, &output) {
      eprintln!("Error: {error}");
      return 1;
    }

    println!("Rewrote: {}", input_path.display());
  } else if let Some(output_arg) = &options.output {
    let output_path = PathBuf::from(output_arg);

    if let Err(error) = fs::write(&output_path, &output) {
      eprintln!("Error: {error}");
      return 1;
    }

    println!("Output written to: {}", output_path.display());
  } else {
    println!("{output}");
  }

  if options.stats {
    let changed = if input == output { "No changes" } else { "Changes applied" };

    eprintln!("Rewriting Statistics:");
    eprintln!("  Input size:     {} bytes", input.len());
    eprintln!("  Output size:    {} bytes", output.len());
    eprintln!("  Rewriters:      {}", options.rewriters.join(", "));
    eprintln!("  Result:         {changed}");
  }

  if options.check && input != output {
    eprintln!("{} - file would be rewritten", "✗ Check failed".red());

    return 1;
  }

  0
}

fn rewrite_source(input: &str, rewriter_names: &[String], file_path: Option<&str>) -> Result<String, String> {
  let parse_result = herb::parse_with_options(input, &parser_options_for(rewriter_names)).map_err(|error| error.to_string())?;

  if !parse_result.recursive_errors().is_empty() {
    return Err("to parse".to_string());
  }

  Ok(rewrite_node(parse_result, rewriter_names, file_path))
}

fn rewrite_node(parse_result: herb::ParseResult, rewriter_names: &[String], file_path: Option<&str>) -> String {
  let mut rewriters: Vec<Rewriter> = rewriter_names.iter().filter_map(|name| get_builtin_rewriter(name)).collect();

  let mut options = RewriteOptions::new();

  if let Some(file_path) = file_path {
    options = options.with_file_path(file_path);
  }

  let node = AnyNode::DocumentNode(Box::new(parse_result.value));

  rewrite(node, &mut rewriters, &options).output
}

fn parser_options_for(rewriter_names: &[String]) -> ParserOptions {
  let mut options = ParserOptions {
    track_whitespace: true,
    ..Default::default()
  };

  for name in rewriter_names {
    match name.as_str() {
      "action-view-tag-helper-to-html" => options.action_view_helpers = true,
      "erb-string-to-direct-output" => options.prism_nodes = true,
      _ => {}
    }
  }

  options
}

fn parse_args(args: Vec<String>) -> CLIOptions {
  let mut options = CLIOptions::default();
  let mut index = 1;

  while index < args.len() {
    let arg = &args[index];

    match arg.as_str() {
      "-i" | "--input" => {
        index += 1;
        options.input = args.get(index).cloned();
      }

      "-o" | "--output" => {
        index += 1;
        options.output = args.get(index).cloned();
      }

      "-r" | "--rewriter" => {
        index += 1;

        if let Some(name) = args.get(index) {
          options.rewriters.push(name.clone());
        }
      }

      "--config-file" => {
        index += 1;
        options.config_file = args.get(index).cloned();
      }

      "--list" => options.list = true,
      "--check" => options.check = true,
      "--write" => options.write = true,
      "--stats" => options.stats = true,
      "--glob" => options.glob = true,
      "--force" => options.force = true,
      "--verbose" => options.verbose = true,
      "-h" | "--help" => options.help = true,

      _ => {
        if !arg.starts_with('-') && options.input.is_none() {
          options.input = Some(arg.clone());
        }
      }
    }

    index += 1;
  }

  options
}

fn show_rewriters() {
  println!("Available rewriters:\n");

  for name in get_builtin_rewriter_names() {
    let description = get_builtin_rewriter(&name)
      .map(|rewriter| rewriter.description().to_string())
      .unwrap_or_default();

    println!("  {}", name.bold());
    println!("    {description}\n");
  }
}

fn show_help() {
  println!(
    "herb-rewrite - Rewrite HTML+ERB templates with AST and string rewriters

This tool parses HTML+ERB templates, applies the selected rewriters to the AST,
and prints the rewritten source back out.

Usage:
  herb-rewrite [options] <input-file-or-pattern> --rewriter <name>
  herb-rewrite -i <input-file> -o <output-file> --rewriter <name>

Options:
  -i, --input <file>           Input file path
  -o, --output <file>          Output file path (defaults to stdout)
  -r, --rewriter <name>        Rewriter to apply (repeatable, applied in order)
  --list                       List the available rewriters and exit
  --config-file <path>         Explicitly specify path to .herb.yml config file
  --check                      Exit with 1 when a file would be rewritten
  --write                      Write the result back to the input file
  --stats                      Show parsing and rewriting statistics
  --glob                       Treat input as glob pattern
  --force                      Process files even if excluded by configuration
  --verbose                    Print a line for every file, not just failures
  -h, --help                   Show this help message

Examples:
  # Single file
  herb-rewrite input.html.erb --rewriter html-to-action-view-tag-helper
  herb-rewrite -i input.html.erb -o output.html.erb -r action-view-tag-helper-to-html
  herb-rewrite input.html.erb -r erb-string-to-direct-output --stats

  # Glob patterns (batch rewriting)
  herb-rewrite --glob --check -r html-to-action-view-tag-helper
  herb-rewrite \"app/views/**/*.html.erb\" --glob --write -r erb-string-to-direct-output

  # The --check flag is useful in CI:
  herb-rewrite input.html.erb -r erb-string-to-direct-output --check"
  );
}
