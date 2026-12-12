use std::path::PathBuf;

use herb::nodes::AnyNode;
use herb::ParserOptions;
use herb_printer::{IdentityPrinter, PrintInput, PrintOptions, Printer};

use crate::ast_rewriter::ASTRewriter;
use crate::context::RewriteContext;
use crate::error::RewriteError;
use crate::string_rewriter::StringRewriter;

pub enum Rewriter {
  AST(Box<dyn ASTRewriter>),
  String(Box<dyn StringRewriter>),
}

impl Rewriter {
  pub fn ast(rewriter: impl ASTRewriter + 'static) -> Self {
    Rewriter::AST(Box::new(rewriter))
  }

  pub fn string(rewriter: impl StringRewriter + 'static) -> Self {
    Rewriter::String(Box::new(rewriter))
  }

  pub fn name(&self) -> &str {
    match self {
      Rewriter::AST(rewriter) => rewriter.name(),
      Rewriter::String(rewriter) => rewriter.name(),
    }
  }

  pub fn description(&self) -> &str {
    match self {
      Rewriter::AST(rewriter) => rewriter.description(),
      Rewriter::String(rewriter) => rewriter.description(),
    }
  }

  pub fn initialize(&mut self, context: &RewriteContext) -> Result<(), RewriteError> {
    match self {
      Rewriter::AST(rewriter) => rewriter.initialize(context),
      Rewriter::String(rewriter) => rewriter.initialize(context),
    }
  }
}

#[derive(Debug, Clone, Default)]
pub struct RewriteOptions {
  pub base_dir: Option<PathBuf>,

  pub file_path: Option<PathBuf>,
}

impl RewriteOptions {
  pub fn new() -> Self {
    Self::default()
  }

  pub fn with_base_dir(mut self, base_dir: impl Into<PathBuf>) -> Self {
    self.base_dir = Some(base_dir.into());

    self
  }

  pub fn with_file_path(mut self, file_path: impl Into<PathBuf>) -> Self {
    self.file_path = Some(file_path.into());

    self
  }

  pub fn context(&self) -> RewriteContext {
    let base_dir = self
      .base_dir
      .clone()
      .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));

    RewriteContext {
      base_dir,
      file_path: self.file_path.clone(),
      data: Default::default(),
    }
  }
}

pub struct RewriteResult {
  pub output: String,

  pub node: AnyNode,
}

pub fn rewrite(node: AnyNode, rewriters: &mut [Rewriter], options: &RewriteOptions) -> RewriteResult {
  let context = options.context();

  let mut current_node = node;

  for rewriter in rewriters.iter_mut() {
    if let Rewriter::AST(rewriter) = rewriter {
      if let Err(error) = rewriter.rewrite(&mut current_node, &context) {
        eprintln!("AST rewriter \"{}\" failed: {error}", rewriter.name());
      }
    }
  }

  let mut printer = IdentityPrinter::default();

  let mut result = printer
    .print(PrintInput::Node(&current_node), &PrintOptions { ignore_errors: true })
    .unwrap_or_default();

  for rewriter in rewriters.iter_mut() {
    if let Rewriter::String(rewriter) = rewriter {
      match rewriter.rewrite(&result, &context) {
        Ok(rewritten) => result = rewritten,
        Err(error) => eprintln!("String rewriter \"{}\" failed: {error}", rewriter.name()),
      }
    }
  }

  RewriteResult {
    output: result,
    node: current_node,
  }
}

pub fn rewrite_string(template: &str, rewriters: &mut [Rewriter], options: &RewriteOptions) -> String {
  let parser_options = ParserOptions {
    track_whitespace: true,
    ..Default::default()
  };

  let parse_result = match herb::parse_with_options(template, &parser_options) {
    Ok(parse_result) => parse_result,
    Err(_) => return template.to_string(),
  };

  if !parse_result.recursive_errors().is_empty() {
    return template.to_string();
  }

  let node = AnyNode::DocumentNode(Box::new(parse_result.value));

  rewrite(node, rewriters, options).output
}
