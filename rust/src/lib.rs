pub mod action_view_helpers;
pub mod action_view_partial_callers;
pub mod action_view_partial_index;
pub mod action_view_partial_resolution;
pub mod ast;
pub mod bindings;
pub mod convert;
pub mod errors;
pub mod ffi;
pub mod herb;
pub mod lex_result;
pub mod locate;
pub mod location;
pub mod nodes;
pub mod parse_result;
pub mod parser_options;
pub mod position;
pub mod prism;
pub mod range;
pub mod ruby_keywords;
pub mod ruby_reference_collector;
pub mod source_path;
pub mod token;
pub mod union_types;
pub mod visitor;

pub(crate) mod style;

pub use lex_result::LexResult;
pub use locate::{locatable, locate, LocateResult, LocateSource, NodeLocate};
pub use location::Location;
pub use nodes::{AnyNode, ERBNode, Node};
pub use parse_result::ParseResult;
pub use position::Position;
pub use range::Range;
pub use source_path::SourcePath;
pub use token::Token;
pub use visitor::Visitor;

pub use errors::{AnyError, ErrorNode, ErrorType};

pub use herb::{
  diff, diff_with_options, extract_html, extract_ruby, extract_ruby_with_options, herb_version, lex, parse, parse_ruby, parse_with_options, prism_version,
  version, DiffOperation, DiffOptions, DiffResult, ExtractRubyOptions, ParserOptions, RubyParseResult,
};

pub const VERSION: &str = "0.11.3";
