use crate::bindings::{hb_array_T, hb_buffer_T, token_T, AST_NODE_T};
use crate::convert::token_from_c;
use crate::{LexResult, ParseResult};
use std::ffi::{CStr, CString};

pub use crate::parser_options::ParserOptions;

#[derive(Debug, Clone)]
pub struct ExtractRubyOptions {
  pub semicolons: bool,
  pub comments: bool,
  pub preserve_positions: bool,
  pub custom_tags: bool,
  pub erb_openers: Option<Vec<String>>,
}

impl Default for ExtractRubyOptions {
  fn default() -> Self {
    Self {
      semicolons: true,
      comments: false,
      preserve_positions: true,
      custom_tags: false,
      erb_openers: None,
    }
  }
}

pub fn lex(source: &str) -> Result<LexResult, String> {
  unsafe {
    let c_source = CString::new(source).map_err(|e| e.to_string())?;

    let mut allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();

    if !crate::ffi::hb_allocator_init(&mut allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      return Err("Failed to initialize allocator".to_string());
    }

    let c_tokens = crate::ffi::herb_lex(c_source.as_ptr(), &mut allocator);

    if c_tokens.is_null() {
      crate::ffi::hb_allocator_destroy(&mut allocator);
      return Err("Failed to lex source".to_string());
    }

    let array_size = crate::ffi::hb_array_size(c_tokens);
    let mut tokens = Vec::with_capacity(array_size);

    for index in 0..array_size {
      let token_pointer = crate::ffi::hb_array_pointer_get(c_tokens, index) as *const token_T;

      if !token_pointer.is_null() {
        tokens.push(token_from_c(token_pointer));
      }
    }

    let mut c_tokens_pointer = c_tokens;
    crate::ffi::herb_free_tokens(&mut c_tokens_pointer as *mut *mut hb_array_T, &mut allocator);
    crate::ffi::hb_allocator_destroy(&mut allocator);

    Ok(LexResult::new(tokens))
  }
}

fn ruby_version_buffer(ruby_version: Option<&str>) -> Result<[std::ffi::c_char; crate::bindings::HERB_PARSER_OPTIONS_STRING_CAPACITY as usize], String> {
  let mut buffer = [0; crate::bindings::HERB_PARSER_OPTIONS_STRING_CAPACITY as usize];
  let default_options = ParserOptions::default();

  let Some(version) = ruby_version.or(default_options.ruby_version.as_deref()) else {
    return Ok(buffer);
  };

  let supported = unsafe { crate::ffi::herb_ruby_version_supported(version.as_ptr() as *const std::ffi::c_char, version.len()) };

  if !supported {
    return Err(format!("ruby_version \"{version}\" is not supported"));
  }

  for (index, byte) in version.bytes().enumerate() {
    buffer[index] = byte as std::ffi::c_char;
  }

  Ok(buffer)
}

pub fn parse(source: &str) -> Result<ParseResult, String> {
  parse_with_options(source, &ParserOptions::default())
}

pub fn parse_with_options(source: &str, options: &ParserOptions) -> Result<ParseResult, String> {
  unsafe {
    let c_source = CString::new(source).map_err(|e| e.to_string())?;

    let mut allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();
    let mut error_count: u32 = 0;

    if !crate::ffi::hb_allocator_init(&mut allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      return Err("Failed to initialize allocator".to_string());
    }

    let ruby_version = ruby_version_buffer(options.ruby_version.as_deref()).inspect_err(|_| {
      crate::ffi::hb_allocator_destroy(&mut allocator);
    })?;

    let opener_strings: Vec<&str> = options
      .erb_openers
      .as_ref()
      .map(|openers| openers.iter().map(|opener| opener.as_str()).collect())
      .unwrap_or_default();

    let opener_items: Vec<crate::bindings::hb_string_T> = opener_strings
      .iter()
      .map(|opener| crate::bindings::hb_string_T {
        data: opener.as_ptr() as *mut std::ffi::c_char,
        length: opener.len() as u32,
      })
      .collect();

    let c_parser_options = crate::bindings::parser_options_T {
      track_whitespace: options.track_whitespace,
      track_locations: options.track_locations,
      analyze: options.analyze,
      strict: options.strict,
      action_view_helpers: options.action_view_helpers,
      transform_conditionals: options.transform_conditionals,
      render_nodes: options.render_nodes,
      strict_locals: options.strict_locals,
      herb_directives: options.herb_directives,
      iteration_nodes: options.iteration_nodes,
      prism_program: options.prism_program,
      prism_nodes: options.prism_nodes,
      prism_nodes_deep: options.prism_nodes_deep,
      dot_notation_tags: options.dot_notation_tags,
      html: options.html,
      start_line: 0,
      start_column: 0,
      timeout_ms: options.timeout,
      max_errors: options.max_errors.unwrap_or(0),
      error_count: &mut error_count,
      deadline_ms: 0,
      erb_openers: if options.erb_openers.is_some() {
        opener_items.as_ptr()
      } else {
        std::ptr::null()
      },
      erb_opener_count: opener_items.len(),
      ruby_version,
    };

    let ast = crate::ffi::herb_parse(c_source.as_ptr(), &c_parser_options, &mut allocator);

    if ast.is_null() {
      crate::ffi::hb_allocator_destroy(&mut allocator);
      return Err("Failed to parse source".to_string());
    }

    let shared_source: std::sync::Arc<str> = std::sync::Arc::from(source);

    let document_node = crate::ast::convert_document_node(
      ast as *const std::ffi::c_void,
      &crate::ast::ConvertContext::new(&shared_source, options.track_locations),
    )
    .ok_or_else(|| {
      crate::ffi::ast_node_free(ast as *mut crate::bindings::AST_NODE_T, &mut allocator);
      crate::ffi::hb_allocator_destroy(&mut allocator);
      "Failed to convert AST".to_string()
    })?;

    let result = ParseResult::with_error_count(document_node, source.to_string(), Vec::new(), options, Some(error_count));

    crate::ffi::ast_node_free(ast as *mut crate::bindings::AST_NODE_T, &mut allocator);
    crate::ffi::hb_allocator_destroy(&mut allocator);

    Ok(result)
  }
}

pub struct RubyParseResult {
  pointer: *mut crate::bindings::herb_ruby_parse_result_T,
  _source: CString,
}

impl RubyParseResult {
  /// The prism serialization of this parse, in the same format the other
  /// bindings deserialize.
  pub fn serialize(&self) -> Vec<u8> {
    unsafe {
      let buffer = crate::ffi::pm_buffer_new();

      crate::ffi::pm_serialize((*self.pointer).parser, (*self.pointer).root, buffer);

      let value = crate::ffi::pm_buffer_value(buffer);
      let length = crate::ffi::pm_buffer_length(buffer);

      let bytes = if !value.is_null() && length > 0 {
        std::slice::from_raw_parts(value as *const u8, length).to_vec()
      } else {
        Vec::new()
      };

      crate::ffi::pm_buffer_free(buffer);

      bytes
    }
  }

  pub fn prettyprint(&self) -> String {
    unsafe {
      let buffer = crate::ffi::pm_buffer_new();

      crate::ffi::pm_prettyprint(buffer, (*self.pointer).parser, (*self.pointer).root);

      let value = crate::ffi::pm_buffer_value(buffer);
      let length = crate::ffi::pm_buffer_length(buffer);

      let output = if !value.is_null() && length > 0 {
        let slice = std::slice::from_raw_parts(value as *const u8, length);
        String::from_utf8_lossy(slice).into_owned()
      } else {
        String::new()
      };

      crate::ffi::pm_buffer_free(buffer);

      crate::nodes::prettify_prism_tree(&output)
    }
  }
}

impl Drop for RubyParseResult {
  fn drop(&mut self) {
    if !self.pointer.is_null() {
      unsafe {
        crate::ffi::herb_free_ruby_parse_result(self.pointer);
      }
    }
  }
}

pub fn parse_ruby(source: &str) -> Result<RubyParseResult, String> {
  let c_source = CString::new(source).map_err(|e| e.to_string())?;

  unsafe {
    let result = crate::ffi::herb_parse_ruby(c_source.as_ptr(), source.len());

    if result.is_null() {
      return Err("Failed to parse Ruby source".to_string());
    }

    Ok(RubyParseResult {
      pointer: result,
      _source: c_source,
    })
  }
}

pub fn extract_ruby(source: &str) -> Result<String, String> {
  extract_ruby_with_options(source, &ExtractRubyOptions::default())
}

pub fn extract_ruby_with_options(source: &str, options: &ExtractRubyOptions) -> Result<String, String> {
  if source.len() > u32::MAX as usize {
    return Err(source_too_large_message(source));
  }

  unsafe {
    let c_source = CString::new(source).map_err(|e| e.to_string())?;

    let mut allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();

    if !crate::ffi::hb_allocator_init(&mut allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      return Err("Failed to initialize allocator".to_string());
    }

    let mut output: hb_buffer_T = std::mem::zeroed();

    if !crate::ffi::hb_buffer_init(&mut output, source.len(), &mut allocator) {
      crate::ffi::hb_allocator_destroy(&mut allocator);
      return Err("Failed to initialize buffer".to_string());
    }

    let opener_items: Vec<crate::bindings::hb_string_T> = options
      .erb_openers
      .as_ref()
      .map(|openers| {
        openers
          .iter()
          .map(|opener| crate::bindings::hb_string_T {
            data: opener.as_ptr() as *mut std::ffi::c_char,
            length: opener.len() as u32,
          })
          .collect()
      })
      .unwrap_or_default();

    let c_options = crate::bindings::herb_extract_ruby_options_T {
      semicolons: options.semicolons,
      comments: options.comments,
      preserve_positions: options.preserve_positions,
      close_trailing_comments: false,
      custom_tags: options.custom_tags,
      erb_openers: if options.erb_openers.is_some() {
        opener_items.as_ptr()
      } else {
        std::ptr::null()
      },
      erb_opener_count: opener_items.len(),
    };

    if !crate::ffi::herb_extract_ruby_to_buffer_with_options(c_source.as_ptr(), &mut output, &c_options, &mut allocator) {
      crate::ffi::hb_buffer_free(&mut output);
      crate::ffi::hb_allocator_destroy(&mut allocator);

      return Err(source_too_large_message(source));
    }

    let c_str = std::ffi::CStr::from_ptr(crate::ffi::hb_buffer_value(&output));
    let rust_str = c_str.to_string_lossy().into_owned();

    crate::ffi::hb_buffer_free(&mut output);
    crate::ffi::hb_allocator_destroy(&mut allocator);

    Ok(rust_str)
  }
}

fn source_too_large_message(source: &str) -> String {
  format!("Source is {} bytes, but Herb can extract at most {} bytes.", source.len(), u32::MAX)
}

pub fn extract_html(source: &str) -> Result<String, String> {
  if source.len() > u32::MAX as usize {
    return Err(source_too_large_message(source));
  }

  unsafe {
    let c_source = CString::new(source).map_err(|e| e.to_string())?;

    let mut allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();

    if !crate::ffi::hb_allocator_init(&mut allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      return Err("Failed to initialize allocator".to_string());
    }

    let result = crate::ffi::herb_extract(c_source.as_ptr(), crate::bindings::HERB_EXTRACT_LANGUAGE_HTML, &mut allocator);

    if result.is_null() {
      crate::ffi::hb_allocator_destroy(&mut allocator);
      return Err(source_too_large_message(source));
    }

    let c_str = std::ffi::CStr::from_ptr(result);
    let rust_str = c_str.to_string_lossy().into_owned();

    crate::ffi::hb_allocator_destroy(&mut allocator);

    Ok(rust_str)
  }
}

pub fn herb_version() -> String {
  unsafe {
    let c_str = std::ffi::CStr::from_ptr(crate::ffi::herb_version());
    c_str.to_string_lossy().into_owned()
  }
}

pub fn prism_version() -> String {
  unsafe {
    let c_str = std::ffi::CStr::from_ptr(crate::ffi::herb_prism_version());
    c_str.to_string_lossy().into_owned()
  }
}

pub fn version() -> String {
  format!(
    "herb rust v{}, libprism v{}, libherb v{} (Rust FFI)",
    herb_version(),
    prism_version(),
    herb_version()
  )
}

#[derive(Debug, Clone)]
pub struct DiffOperation {
  pub operation_type: String,
  pub path: Vec<u32>,
  pub old_node: Option<crate::nodes::AnyNode>,
  pub new_node: Option<crate::nodes::AnyNode>,
  pub old_index: u32,
  pub new_index: u32,
}

#[derive(Debug, Clone)]
pub struct DiffResult {
  pub identical: bool,
  pub operations: Vec<DiffOperation>,
}

#[derive(Debug, Clone, Default)]
pub struct DiffOptions {
  pub track_whitespace_changes: bool,
}

pub fn diff(old_source: &str, new_source: &str) -> Result<DiffResult, String> {
  diff_with_options(old_source, new_source, &DiffOptions::default())
}

pub fn diff_with_options(old_source: &str, new_source: &str, options: &DiffOptions) -> Result<DiffResult, String> {
  unsafe {
    let old_c_source = CString::new(old_source).map_err(|error| error.to_string())?;
    let new_c_source = CString::new(new_source).map_err(|error| error.to_string())?;

    let mut old_allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();
    let mut new_allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();
    let mut diff_allocator: crate::ffi::hb_allocator_T = std::mem::zeroed();

    if !crate::ffi::hb_allocator_init(&mut old_allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      return Err("Failed to initialize old allocator".to_string());
    }

    if !crate::ffi::hb_allocator_init(&mut new_allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      crate::ffi::hb_allocator_destroy(&mut old_allocator);
      return Err("Failed to initialize new allocator".to_string());
    }

    if !crate::ffi::hb_allocator_init(&mut diff_allocator, crate::ffi::HB_ALLOCATOR_ARENA) {
      crate::ffi::hb_allocator_destroy(&mut old_allocator);
      crate::ffi::hb_allocator_destroy(&mut new_allocator);
      return Err("Failed to initialize diff allocator".to_string());
    }

    let parser_options = crate::bindings::parser_options_T {
      track_whitespace: false,
      analyze: true,
      strict: true,
      action_view_helpers: false,
      render_nodes: false,
      strict_locals: false,
      herb_directives: false,
      iteration_nodes: false,
      prism_program: false,
      prism_nodes: false,
      prism_nodes_deep: false,
      dot_notation_tags: false,
      transform_conditionals: false,
      html: true,
      track_locations: true,
      start_line: 0,
      start_column: 0,
      timeout_ms: 1000,
      max_errors: 25,
      error_count: std::ptr::null_mut(),
      deadline_ms: 0,
      erb_openers: std::ptr::null(),
      erb_opener_count: 0,
      ruby_version: ruby_version_buffer(None).expect("the default ruby_version is supported"),
    };

    let old_root = crate::ffi::herb_parse(old_c_source.as_ptr(), &parser_options, &mut old_allocator);
    let new_root = crate::ffi::herb_parse(new_c_source.as_ptr(), &parser_options, &mut new_allocator);

    if old_root.is_null() || new_root.is_null() {
      if !old_root.is_null() {
        crate::ffi::ast_node_free(old_root as *mut AST_NODE_T, &mut old_allocator);
      }

      if !new_root.is_null() {
        crate::ffi::ast_node_free(new_root as *mut AST_NODE_T, &mut new_allocator);
      }

      crate::ffi::hb_allocator_destroy(&mut diff_allocator);
      crate::ffi::hb_allocator_destroy(&mut old_allocator);
      crate::ffi::hb_allocator_destroy(&mut new_allocator);

      return Err("Failed to parse source".to_string());
    }

    let diff_options = crate::bindings::herb_diff_options_T {
      track_whitespace_changes: options.track_whitespace_changes,
    };

    let shared_old_source: std::sync::Arc<str> = std::sync::Arc::from(old_source);
    let shared_new_source: std::sync::Arc<str> = std::sync::Arc::from(new_source);

    let diff_result = crate::ffi::herb_diff(old_root, new_root, &diff_options, &mut diff_allocator);

    let identical = crate::ffi::herb_diff_trees_identical(diff_result);
    let operation_count = crate::ffi::herb_diff_operation_count(diff_result);

    let mut operations = Vec::with_capacity(operation_count);

    for index in 0..operation_count {
      let operation = crate::ffi::herb_diff_operation_at(diff_result, index);

      if operation.is_null() {
        continue;
      }

      let operation_ref = &*operation;

      let type_c_str = CStr::from_ptr(crate::ffi::herb_diff_operation_type_to_string(operation_ref.type_));
      let operation_type = type_c_str.to_string_lossy().into_owned();

      let mut path = Vec::with_capacity(operation_ref.path.depth as usize);
      for path_index in 0..operation_ref.path.depth {
        path.push(operation_ref.path.indices[path_index as usize]);
      }

      let old_node = if !operation_ref.old_node.is_null() {
        crate::ast::nodes::convert_node(
          operation_ref.old_node as *const std::ffi::c_void,
          &crate::ast::ConvertContext::new(&shared_old_source, true),
        )
      } else {
        None
      };

      let new_node = if !operation_ref.new_node.is_null() {
        crate::ast::nodes::convert_node(
          operation_ref.new_node as *const std::ffi::c_void,
          &crate::ast::ConvertContext::new(&shared_new_source, true),
        )
      } else {
        None
      };

      operations.push(DiffOperation {
        operation_type,
        path,
        old_node,
        new_node,
        old_index: operation_ref.old_index,
        new_index: operation_ref.new_index,
      });
    }

    crate::ffi::ast_node_free(old_root as *mut AST_NODE_T, &mut old_allocator);
    crate::ffi::ast_node_free(new_root as *mut AST_NODE_T, &mut new_allocator);
    crate::ffi::hb_allocator_destroy(&mut diff_allocator);
    crate::ffi::hb_allocator_destroy(&mut old_allocator);
    crate::ffi::hb_allocator_destroy(&mut new_allocator);

    Ok(DiffResult { identical, operations })
  }
}
