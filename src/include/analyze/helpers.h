#ifndef HERB_ANALYZE_HELPERS_H
#define HERB_ANALYZE_HELPERS_H

#include <prism.h>
#include <stdbool.h>

#include "../ast/ast_node.h"
#include "../ast/ast_nodes.h"
#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../location/source_offsets.h"
#include "../parser/parser.h"
#include "analyzed_ruby.h"

bool has_if_node(analyzed_ruby_T* analyzed);
bool has_elsif_node(analyzed_ruby_T* analyzed);
bool has_else_node(analyzed_ruby_T* analyzed);
bool has_end(analyzed_ruby_T* analyzed);
bool has_block_node(analyzed_ruby_T* analyzed);
bool has_block_closing(analyzed_ruby_T* analyzed);
bool has_case_node(analyzed_ruby_T* analyzed);
bool has_case_match_node(analyzed_ruby_T* analyzed);
bool has_when_node(analyzed_ruby_T* analyzed);
bool has_in_node(analyzed_ruby_T* analyzed);
bool has_for_node(analyzed_ruby_T* analyzed);
bool has_while_node(analyzed_ruby_T* analyzed);
bool has_until_node(analyzed_ruby_T* analyzed);
bool has_begin_node(analyzed_ruby_T* analyzed);
bool has_rescue_node(analyzed_ruby_T* analyzed);
bool has_ensure_node(analyzed_ruby_T* analyzed);
bool has_unless_node(analyzed_ruby_T* analyzed);
bool has_yield_node(analyzed_ruby_T* analyzed);
bool has_then_keyword(analyzed_ruby_T* analyzed);
bool has_inline_case_condition(analyzed_ruby_T* analyzed);
bool has_inline_pattern_match(analyzed_ruby_T* analyzed, hb_string_T content);
bool inline_condition_keyword_offset(const analyzed_ruby_T* analyzed, uint32_t* offset);
bool control_role_split_offset(
  const analyzed_ruby_T* analyzed,
  const parser_options_T* options,
  hb_allocator_T* allocator,
  uint32_t* offset
);

bool has_error_message(analyzed_ruby_T* analyzed, const char* message);

bool is_do_block(const uint8_t* source, pm_location_t opening_location);
bool is_brace_block(const uint8_t* source, pm_location_t opening_location);
bool is_complete_control_flow(const uint8_t* source, const pm_node_t* node);
bool is_unclosed_control_flow(const uint8_t* source, const pm_node_t* node);
bool is_unclosed_block(const uint8_t* source, pm_location_t opening_loc, pm_location_t closing_loc);
bool opens_unclosed_block(const uint8_t* source, const pm_node_t* node);
bool is_closing_brace(const uint8_t* source, pm_location_t location);
bool has_valid_block_closing(const uint8_t* source, pm_location_t opening_loc, pm_location_t closing_loc);

pm_visit_result_t search_control_flow_nodes(const pm_node_t* node, void* data);
pm_visit_result_t search_unclosed_control_flows(const pm_node_t* node, void* data);
void search_unexpected_keyword_errors(analyzed_ruby_T* analyzed);

void check_erb_node_for_missing_end(const AST_NODE_T* node, hb_allocator_T* allocator, const parser_options_T* options);

hb_array_T* extract_parameters_from_prism(
  pm_parameters_node_t* parameters,
  pm_parser_t* parser,
  const source_offsets_T* source_offsets,
  size_t source_base_offset,
  const uint8_t* prism_source_start,
  hb_allocator_T* allocator
);

bool is_erb_output_tag(const AST_ERB_CONTENT_NODE_T* erb_node);

typedef enum {
  STATIC_OUTPUT_NODE_NONE,
  STATIC_OUTPUT_NODE_HTML_TEXT,
  STATIC_OUTPUT_NODE_LITERAL,
} static_output_node_type_T;

position_T erb_content_position_at(
  const AST_ERB_CONTENT_NODE_T* erb_node,
  const source_offsets_T* source_offsets,
  size_t offset_in_content
);

static_output_node_type_T attribute_value_static_output_node_type(const AST_HTML_ATTRIBUTE_VALUE_NODE_T* node);

bool statements_drop_heredoc(
  const pm_statements_node_t* body,
  const uint8_t* source,
  static_output_node_type_T node_type
);

bool append_static_output_node(
  hb_array_T* statements,
  const pm_statements_node_t* body,
  const AST_ERB_CONTENT_NODE_T* erb_node,
  const source_offsets_T* source_offsets,
  static_output_node_type_T node_type,
  hb_allocator_T* allocator
);

hb_array_T* extract_block_arguments_from_erb_node(
  const AST_ERB_CONTENT_NODE_T* erb_node,
  const source_offsets_T* source_offsets,
  hb_array_T** errors,
  hb_allocator_T* allocator
);

#endif
