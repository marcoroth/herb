#include "../include/analyze/ternary_conditionals.h"
#include "../include/analyze/action_view/tag_helper_node_builders.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/helpers.h"
#include "../include/ast/ast_nodes.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/prism/herb_prism_node.h"
#include "../include/prism/prism_helpers.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

static pm_node_t* find_ternary_statement(analyzed_ruby_T* analyzed) {
  if (!analyzed || !analyzed->valid || !analyzed->root) { return NULL; }

  if (analyzed->root->type != PM_PROGRAM_NODE) { return NULL; }
  pm_program_node_t* program = (pm_program_node_t*) analyzed->root;

  if (!program->statements || program->statements->body.size != 1) { return NULL; }
  pm_node_t* statement = program->statements->body.nodes[0];

  if (statement->type != PM_IF_NODE) { return NULL; }
  pm_if_node_t* if_node = (pm_if_node_t*) statement;

  if (!herb_prism_location_assigned(if_node->if_keyword_loc) && if_node->subsequent != NULL) { return statement; }

  return NULL;
}

typedef struct {
  char* source;
  size_t offset_in_content;
  size_t length;
} body_info_T;

static body_info_T extract_statements_body_info(
  pm_statements_node_t* statements,
  analyzed_ruby_T* analyzed,
  hb_allocator_T* allocator
) {
  body_info_T info = { .source = NULL, .offset_in_content = 0, .length = 0 };

  if (!statements || statements->body.size == 0) { return info; }

  pm_node_t* first = statements->body.nodes[0];
  pm_node_t* last = statements->body.nodes[statements->body.size - 1];

  const uint8_t* parser_start = pm_parser_start(analyzed->parser);
  size_t source_length = (size_t) (pm_parser_end(analyzed->parser) - parser_start);

  const uint8_t* start = herb_prism_location_start_pointer(parser_start, first->location);
  const uint8_t* end = herb_prism_location_end_pointer(parser_start, last->location);

  if (start < parser_start || end > parser_start + source_length) { return info; }

  const uint8_t* body_start = start;
  const uint8_t* body_end = end;

  if (body_start > parser_start && *(body_start - 1) == ' ') { body_start--; }
  if (body_end < parser_start + source_length && *body_end == ' ') { body_end++; }

  info.offset_in_content = (size_t) (body_start - parser_start);
  info.length = (size_t) (body_end - body_start);

  bool has_leading_space = info.length > 0 && *body_start == ' ';
  bool has_trailing_space = info.length > 0 && *(body_end - 1) == ' ';

  hb_buffer_T buffer;
  hb_buffer_init(&buffer, info.length + 2, allocator);

  if (!has_leading_space) { hb_buffer_append_char(&buffer, ' '); }

  hb_buffer_append_with_length(&buffer, (const char*) body_start, info.length);

  if (!has_trailing_space) { hb_buffer_append_char(&buffer, ' '); }

  info.source = hb_buffer_value(&buffer);

  return info;
}

static char* extract_condition_source(const uint8_t* source, pm_if_node_t* if_node, hb_allocator_T* allocator) {
  pm_node_t* predicate = if_node->predicate;

  if (!predicate) { return NULL; }

  return hb_allocator_strndup(
    allocator,
    (const char*) (source + predicate->location.start),
    predicate->location.length
  );
}

static bool append_branch_statement(
  hb_array_T* statements,
  pm_statements_node_t* branch,
  AST_ERB_CONTENT_NODE_T* erb_node,
  static_output_node_type_T static_node_type,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator
) {
  if (append_static_output_node(statements, branch, erb_node, source_offsets, static_node_type, allocator)) {
    return true;
  }

  body_info_T info = extract_statements_body_info(branch, erb_node->analyzed_ruby, allocator);
  if (!info.source) { return false; }

  position_T branch_start = erb_content_position_at(erb_node, source_offsets, info.offset_in_content);
  position_T branch_end = erb_content_position_at(erb_node, source_offsets, info.offset_in_content + info.length);

  uint32_t branch_offset = erb_node->content->range.from + (uint32_t) info.offset_in_content;
  range_T branch_range = { .from = branch_offset, .to = branch_offset + (uint32_t) info.length };

  token_T* content = create_synthetic_token_with_range(
    allocator,
    info.source,
    TOKEN_ERB_CONTENT,
    branch_start,
    branch_end,
    branch_range
  );

  hb_allocator_dealloc(allocator, (void*) info.source);

  AST_ERB_CONTENT_NODE_T* branch_erb_node = ast_erb_content_node_init(
    token_copy(erb_node->tag_opening, allocator),
    content,
    token_copy(erb_node->tag_closing, allocator),
    NULL,
    false,
    true,
    HERB_PRISM_NODE_EMPTY,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  if (!branch_erb_node) { return false; }

  hb_array_pointer_append(statements, (AST_NODE_T*) branch_erb_node);

  return true;
}

bool ternary_drops_heredoc(
  const pm_if_node_t* if_node,
  const uint8_t* source,
  static_output_node_type_T static_node_type
) {
  const pm_else_node_t* else_node = (const pm_else_node_t*) if_node->subsequent;

  return herb_prism_node_contains_heredoc(if_node->predicate, source)
      || statements_drop_heredoc(if_node->statements, source, static_node_type)
      || (else_node && statements_drop_heredoc(else_node->statements, source, static_node_type));
}

AST_NODE_T* transform_ternary_expression(
  AST_ERB_CONTENT_NODE_T* erb_node,
  pm_if_node_t* if_node,
  static_output_node_type_T static_node_type,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator
) {
  pm_else_node_t* else_node = (pm_else_node_t*) if_node->subsequent;
  if (!else_node) { return NULL; }
  if (ternary_drops_heredoc(if_node, pm_parser_start(erb_node->analyzed_ruby->parser), static_node_type)) {
    return NULL;
  }

  char* condition_source =
    extract_condition_source(pm_parser_start(erb_node->analyzed_ruby->parser), if_node, allocator);
  if (!condition_source) { return NULL; }

  position_T start = erb_node->base.location.start;
  position_T end = erb_node->base.location.end;

  range_T start_range = { .from = erb_node->tag_opening->range.from, .to = erb_node->tag_opening->range.from };

  uint32_t end_offset = erb_node->tag_closing ? erb_node->tag_closing->range.to : erb_node->content->range.to;
  range_T end_range = { .from = end_offset, .to = end_offset };

  uint32_t content_offset = erb_node->content->range.from;

  range_T condition_range = {
    .from = content_offset + if_node->predicate->location.start,
    .to = content_offset + (uint32_t) herb_prism_location_end(if_node->predicate->location),
  };

  hb_array_T* true_statements = hb_array_pointer_new(1, allocator);
  hb_array_T* false_statements = hb_array_pointer_new(1, allocator);

  if (!append_branch_statement(
        true_statements,
        if_node->statements,
        erb_node,
        static_node_type,
        source_offsets,
        allocator
      )) {
    return NULL;
  }

  if (!append_branch_statement(
        false_statements,
        else_node->statements,
        erb_node,
        static_node_type,
        source_offsets,
        allocator
      )) {
    return NULL;
  }

  token_T* else_opening = create_synthetic_token_with_range(allocator, "<%", TOKEN_ERB_START, end, end, end_range);
  token_T* else_content_token =
    create_synthetic_token_with_range(allocator, " else ", TOKEN_ERB_CONTENT, end, end, end_range);
  token_T* else_closing = create_synthetic_token_with_range(allocator, "%>", TOKEN_ERB_END, end, end, end_range);

  AST_ERB_ELSE_NODE_T* erb_else_node = ast_erb_else_node_init(
    else_opening,
    else_content_token,
    else_closing,
    false_statements,
    end,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_buffer_T condition_buffer;
  hb_buffer_init(&condition_buffer, 64, allocator);
  hb_buffer_append(&condition_buffer, " if ");
  hb_buffer_append(&condition_buffer, condition_source);
  hb_buffer_append(&condition_buffer, " ");

  const char* condition_content = hb_buffer_value(&condition_buffer);

  token_T* if_opening = create_synthetic_token_with_range(allocator, "<%", TOKEN_ERB_START, start, start, start_range);
  token_T* if_content =
    create_synthetic_token_with_range(allocator, condition_content, TOKEN_ERB_CONTENT, start, end, condition_range);

  hb_buffer_free(&condition_buffer);
  hb_allocator_dealloc(allocator, condition_source);
  token_T* if_closing = create_synthetic_token_with_range(allocator, "%>", TOKEN_ERB_END, end, end, end_range);

  token_T* end_opening = create_synthetic_token_with_range(allocator, "<%", TOKEN_ERB_START, end, end, end_range);
  token_T* end_content = create_synthetic_token_with_range(allocator, " end ", TOKEN_ERB_CONTENT, end, end, end_range);
  token_T* end_closing = create_synthetic_token_with_range(allocator, "%>", TOKEN_ERB_END, end, end, end_range);

  AST_ERB_END_NODE_T* end_node = ast_erb_end_node_init(
    end_opening,
    end_content,
    end_closing,
    end,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  herb_prism_node_T empty_prism_node = HERB_PRISM_NODE_EMPTY;

  return (AST_NODE_T*) ast_erb_if_node_init(
    if_opening,
    if_content,
    if_closing,
    NULL,
    empty_prism_node,
    true_statements,
    (AST_NODE_T*) erb_else_node,
    end_node,
    start,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

static void transform_ternary_array(
  hb_array_T* array,
  analyze_ruby_context_T* context,
  static_output_node_type_T static_node_type
) {
  if (!array || !context) { return; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    AST_NODE_T* child = hb_array_pointer_get(array, i);
    if (!child) { continue; }
    if (child->type != AST_ERB_CONTENT_NODE) { continue; }

    AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) child;
    if (!is_erb_output_tag(erb_node)) { continue; }
    if (!erb_node->analyzed_ruby) { continue; }

    pm_node_t* ternary_node = find_ternary_statement(erb_node->analyzed_ruby);
    if (!ternary_node) { continue; }

    AST_NODE_T* replacement = transform_ternary_expression(
      erb_node,
      (pm_if_node_t*) ternary_node,
      static_node_type,
      context->source_offsets,
      context->allocator
    );
    if (replacement) {
      hb_array_pointer_set(array, i, replacement);
      ast_node_free(child, context->allocator);
    }
  }
}

static void transform_ternary_blocks(const AST_NODE_T* node, analyze_ruby_context_T* context) {
  if (!node || !context) { return; }

  switch (node->type) {
    case AST_DOCUMENT_NODE:
      transform_ternary_array(((AST_DOCUMENT_NODE_T*) node)->children, context, STATIC_OUTPUT_NODE_HTML_TEXT);
      break;

    case AST_HTML_ELEMENT_NODE:
      transform_ternary_array(((AST_HTML_ELEMENT_NODE_T*) node)->body, context, STATIC_OUTPUT_NODE_HTML_TEXT);
      break;

    case AST_HTML_OPEN_TAG_NODE:
      transform_ternary_array(((AST_HTML_OPEN_TAG_NODE_T*) node)->children, context, STATIC_OUTPUT_NODE_NONE);
      break;

    case AST_HTML_ATTRIBUTE_VALUE_NODE:
      transform_ternary_array(
        ((AST_HTML_ATTRIBUTE_VALUE_NODE_T*) node)->children,
        context,
        attribute_value_static_output_node_type((const AST_HTML_ATTRIBUTE_VALUE_NODE_T*) node)
      );
      break;
    default: break;
  }
}

bool transform_ternary_conditional_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  transform_ternary_blocks(node, context);

  herb_visit_child_nodes(node, transform_ternary_conditional_nodes, data);

  return false;
}
