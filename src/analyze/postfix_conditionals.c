#include "../include/analyze/postfix_conditionals.h"
#include "../include/analyze/action_view/tag_helper_node_builders.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/helpers.h"
#include "../include/analyze/ternary_conditionals.h"
#include "../include/ast/ast_nodes.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/prism/herb_prism_node.h"
#include "../include/prism/prism_helpers.h"
#include "../include/prism/prism_walk.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

static pm_node_t* find_postfix_conditional_statement(analyzed_ruby_T* analyzed) {
  if (!analyzed || !analyzed->valid || !analyzed->root) { return NULL; }

  if (analyzed->root->type != PM_PROGRAM_NODE) { return NULL; }
  pm_program_node_t* program = (pm_program_node_t*) analyzed->root;

  if (!program->statements || program->statements->body.size != 1) { return NULL; }
  pm_node_t* statement = program->statements->body.nodes[0];

  if (statement->type == PM_IF_NODE) {
    pm_if_node_t* if_node = (pm_if_node_t*) statement;

    if (herb_prism_location_assigned(if_node->if_keyword_loc)
        && !herb_prism_location_assigned(if_node->end_keyword_loc)) {
      return statement;
    }
  } else if (statement->type == PM_UNLESS_NODE) {
    pm_unless_node_t* unless_node = (pm_unless_node_t*) statement;

    if (herb_prism_location_assigned(unless_node->unless_keyword_loc)
        && !herb_prism_location_assigned(unless_node->end_keyword_loc)) {
      return statement;
    }
  }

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
  info.source = hb_allocator_strndup(allocator, (const char*) body_start, info.length);

  return info;
}

static pm_statements_node_t* conditional_statements(pm_node_t* conditional_node) {
  if (conditional_node->type == PM_IF_NODE) { return ((pm_if_node_t*) conditional_node)->statements; }
  if (conditional_node->type == PM_UNLESS_NODE) { return ((pm_unless_node_t*) conditional_node)->statements; }

  return NULL;
}

static body_info_T extract_body_info(
  pm_node_t* conditional_node,
  analyzed_ruby_T* analyzed,
  hb_allocator_T* allocator
) {
  pm_statements_node_t* statements = conditional_statements(conditional_node);

  body_info_T info = extract_statements_body_info(statements, analyzed, allocator);

  if (info.source) {
    info.length = info.offset_in_content + info.length;
    info.offset_in_content = 0;

    hb_allocator_dealloc(allocator, (void*) info.source);

    info.source = hb_allocator_strndup(allocator, (const char*) pm_parser_start(analyzed->parser), info.length);
  }

  return info;
}

static pm_node_t* conditional_predicate(pm_node_t* conditional_node) {
  if (conditional_node->type == PM_IF_NODE) { return ((pm_if_node_t*) conditional_node)->predicate; }
  if (conditional_node->type == PM_UNLESS_NODE) { return ((pm_unless_node_t*) conditional_node)->predicate; }

  return NULL;
}

static char* extract_condition_source(const uint8_t* source, pm_node_t* conditional_node, hb_allocator_T* allocator) {
  pm_node_t* predicate = conditional_predicate(conditional_node);

  if (!predicate) { return NULL; }

  return hb_allocator_strndup(
    allocator,
    (const char*) (source + predicate->location.start),
    predicate->location.length
  );
}

static range_T extract_condition_range(const AST_ERB_CONTENT_NODE_T* erb_node, pm_node_t* conditional_node) {
  pm_location_t keyword_location;
  pm_node_t* predicate;

  if (conditional_node->type == PM_IF_NODE) {
    keyword_location = ((pm_if_node_t*) conditional_node)->if_keyword_loc;
    predicate = ((pm_if_node_t*) conditional_node)->predicate;
  } else {
    keyword_location = ((pm_unless_node_t*) conditional_node)->unless_keyword_loc;
    predicate = ((pm_unless_node_t*) conditional_node)->predicate;
  }

  uint32_t content_offset = erb_node->content->range.from;

  return (range_T) {
    .from = content_offset + keyword_location.start,
    .to = content_offset + (uint32_t) herb_prism_location_end(predicate->location),
  };
}

static const char* condition_keyword(pm_node_t* conditional_node) {
  if (conditional_node->type == PM_IF_NODE) { return "if"; }
  if (conditional_node->type == PM_UNLESS_NODE) { return "unless"; }

  return NULL;
}

static pm_if_node_t* find_nested_ternary(pm_node_t* conditional_node) {
  pm_statements_node_t* statements = conditional_statements(conditional_node);

  if (!statements || statements->body.size != 1) { return NULL; }

  pm_node_t* body_node = statements->body.nodes[0];

  if (body_node->type == PM_PARENTHESES_NODE) {
    pm_parentheses_node_t* parens = (pm_parentheses_node_t*) body_node;

    if (!parens->body || parens->body->type != PM_STATEMENTS_NODE) { return NULL; }

    pm_statements_node_t* inner_statements = (pm_statements_node_t*) parens->body;

    if (inner_statements->body.size != 1) { return NULL; }

    body_node = inner_statements->body.nodes[0];
  }

  if (body_node->type != PM_IF_NODE) { return NULL; }

  pm_if_node_t* if_node = (pm_if_node_t*) body_node;

  if (!herb_prism_location_assigned(if_node->if_keyword_loc) && if_node->subsequent != NULL) { return if_node; }

  return NULL;
}

static bool conditional_drops_heredoc(
  pm_node_t* conditional_node,
  const uint8_t* source,
  static_output_node_type_T static_node_type
) {
  if (herb_prism_node_cuts_heredoc(conditional_predicate(conditional_node), source)) { return true; }

  pm_if_node_t* nested_ternary = find_nested_ternary(conditional_node);
  if (nested_ternary) { return ternary_drops_heredoc(nested_ternary, source, static_node_type); }

  return statements_drop_heredoc(conditional_statements(conditional_node), source, static_node_type);
}

typedef struct {
  pm_constant_id_t name;
  bool found;
} local_read_search_T;

static pm_visit_result_t search_local_read(const pm_node_t* node, void* data) {
  local_read_search_T* search = (local_read_search_T*) data;

  if (node->type == PM_LOCAL_VARIABLE_READ_NODE) {
    search->found = ((const pm_local_variable_read_node_t*) node)->name == search->name;
  } else if (node->type == PM_CALL_NODE && PM_NODE_FLAG_P(node, PM_CALL_NODE_FLAGS_VARIABLE_CALL)) {
    search->found = ((const pm_call_node_t*) node)->name == search->name;
  }

  return search->found ? PM_VISIT_STOP : PM_VISIT_DESCEND;
}

typedef struct {
  const pm_node_t* reader;
  bool found;
} shared_local_search_T;

static pm_visit_result_t search_shared_local(const pm_node_t* node, void* data) {
  shared_local_search_T* search = (shared_local_search_T*) data;
  local_read_search_T read = { .found = false };

  switch (node->type) {
    case PM_LOCAL_VARIABLE_WRITE_NODE: read.name = ((const pm_local_variable_write_node_t*) node)->name; break;
    case PM_LOCAL_VARIABLE_TARGET_NODE: read.name = ((const pm_local_variable_target_node_t*) node)->name; break;
    case PM_LOCAL_VARIABLE_OR_WRITE_NODE: read.name = ((const pm_local_variable_or_write_node_t*) node)->name; break;
    case PM_LOCAL_VARIABLE_AND_WRITE_NODE: read.name = ((const pm_local_variable_and_write_node_t*) node)->name; break;
    case PM_LOCAL_VARIABLE_OPERATOR_WRITE_NODE:
      read.name = ((const pm_local_variable_operator_write_node_t*) node)->name;
      break;
    default: return PM_VISIT_DESCEND;
  }

  herb_prism_walk(search->reader, search_local_read, &read);
  search->found = read.found;

  return search->found ? PM_VISIT_STOP : PM_VISIT_DESCEND;
}

static bool reads_local_written_in(const pm_node_t* reader, const pm_node_t* writer) {
  shared_local_search_T search = { .reader = reader, .found = false };
  herb_prism_walk(writer, search_shared_local, &search);

  return search.found;
}

static bool conditional_depends_on_local_order(pm_node_t* conditional_node) {
  const pm_node_t* predicate = conditional_predicate(conditional_node);
  const pm_node_t* body = (const pm_node_t*) conditional_statements(conditional_node);

  return reads_local_written_in(predicate, body) || reads_local_written_in(body, predicate);
}

static bool append_body_statement(
  hb_array_T* statements,
  pm_node_t* conditional_node,
  AST_ERB_CONTENT_NODE_T* erb_node,
  static_output_node_type_T static_node_type,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator
) {
  if (append_static_output_node(
        statements,
        conditional_statements(conditional_node),
        erb_node,
        source_offsets,
        static_node_type,
        allocator
      )) {
    return true;
  }

  body_info_T info = extract_body_info(conditional_node, erb_node->analyzed_ruby, allocator);
  if (!info.source) { return false; }

  position_T body_start = erb_content_position_at(erb_node, source_offsets, info.offset_in_content);
  position_T body_end = erb_content_position_at(erb_node, source_offsets, info.offset_in_content + info.length);

  uint32_t body_offset = erb_node->content->range.from + (uint32_t) info.offset_in_content;
  range_T body_range = { .from = body_offset, .to = body_offset + (uint32_t) info.length };

  token_T* content =
    create_synthetic_token_with_range(allocator, info.source, TOKEN_ERB_CONTENT, body_start, body_end, body_range);

  hb_allocator_dealloc(allocator, (void*) info.source);

  AST_ERB_CONTENT_NODE_T* body_erb_node = ast_erb_content_node_init(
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

  if (!body_erb_node) { return false; }

  hb_array_pointer_append(statements, (AST_NODE_T*) body_erb_node);

  return true;
}

static AST_NODE_T* transform_conditional(
  AST_ERB_CONTENT_NODE_T* erb_node,
  pm_node_t* conditional_node,
  static_output_node_type_T static_node_type,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator
) {
  if (conditional_depends_on_local_order(conditional_node)) { return NULL; }

  if (conditional_drops_heredoc(conditional_node, pm_parser_start(erb_node->analyzed_ruby->parser), static_node_type)) {
    return NULL;
  }

  char* condition_source =
    extract_condition_source(pm_parser_start(erb_node->analyzed_ruby->parser), conditional_node, allocator);
  if (!condition_source) { return NULL; }

  const char* keyword = condition_keyword(conditional_node);
  if (!keyword) { return NULL; }

  position_T start = erb_node->base.location.start;
  position_T end = erb_node->base.location.end;

  range_T start_range = { .from = erb_node->tag_opening->range.from, .to = erb_node->tag_opening->range.from };

  uint32_t end_offset = erb_node->tag_closing ? erb_node->tag_closing->range.to : erb_node->content->range.to;
  range_T end_range = { .from = end_offset, .to = end_offset };
  range_T condition_range = extract_condition_range(erb_node, conditional_node);

  hb_array_T* statements = hb_array_pointer_new(1, allocator);

  pm_if_node_t* nested_ternary = find_nested_ternary(conditional_node);

  AST_NODE_T* ternary_replacement =
    nested_ternary ? transform_ternary_expression(erb_node, nested_ternary, static_node_type, source_offsets, allocator)
                   : NULL;

  if (ternary_replacement) {
    hb_array_pointer_append(statements, ternary_replacement);
  } else if (!append_body_statement(
               statements,
               conditional_node,
               erb_node,
               static_node_type,
               source_offsets,
               allocator
             )) {
    return NULL;
  }

  hb_buffer_T condition_buffer;
  hb_buffer_init(&condition_buffer, 64, allocator);
  hb_buffer_append(&condition_buffer, " ");
  hb_buffer_append(&condition_buffer, keyword);
  hb_buffer_append(&condition_buffer, " ");
  hb_buffer_append(&condition_buffer, condition_source);
  hb_buffer_append(&condition_buffer, " ");

  const char* condition_content = hb_buffer_value(&condition_buffer);

  token_T* tag_opening = create_synthetic_token_with_range(allocator, "<%", TOKEN_ERB_START, start, start, start_range);
  token_T* content_token =
    create_synthetic_token_with_range(allocator, condition_content, TOKEN_ERB_CONTENT, start, end, condition_range);

  hb_buffer_free(&condition_buffer);
  hb_allocator_dealloc(allocator, condition_source);
  token_T* tag_closing = create_synthetic_token_with_range(allocator, "%>", TOKEN_ERB_END, end, end, end_range);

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

  if (conditional_node->type == PM_IF_NODE) {
    return (AST_NODE_T*) ast_erb_if_node_init(
      tag_opening,
      content_token,
      tag_closing,
      NULL,
      empty_prism_node,
      statements,
      NULL,
      end_node,
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    );
  } else {
    return (AST_NODE_T*) ast_erb_unless_node_init(
      tag_opening,
      content_token,
      tag_closing,
      NULL,
      empty_prism_node,
      statements,
      NULL,
      end_node,
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    );
  }
}

static void transform_conditional_array(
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

    pm_node_t* conditional_node = find_postfix_conditional_statement(erb_node->analyzed_ruby);
    if (!conditional_node) { continue; }

    AST_NODE_T* replacement =
      transform_conditional(erb_node, conditional_node, static_node_type, context->source_offsets, context->allocator);
    if (replacement) {
      hb_array_pointer_set(array, i, replacement);
      ast_node_free(child, context->allocator);
    }
  }
}

static void transform_conditional_blocks(const AST_NODE_T* node, analyze_ruby_context_T* context) {
  if (!node || !context) { return; }

  switch (node->type) {
    case AST_DOCUMENT_NODE:
      transform_conditional_array(((AST_DOCUMENT_NODE_T*) node)->children, context, STATIC_OUTPUT_NODE_HTML_TEXT);
      break;

    case AST_HTML_ELEMENT_NODE:
      transform_conditional_array(((AST_HTML_ELEMENT_NODE_T*) node)->body, context, STATIC_OUTPUT_NODE_HTML_TEXT);
      break;

    case AST_HTML_OPEN_TAG_NODE:
      transform_conditional_array(((AST_HTML_OPEN_TAG_NODE_T*) node)->children, context, STATIC_OUTPUT_NODE_NONE);
      break;

    case AST_HTML_ATTRIBUTE_VALUE_NODE:
      transform_conditional_array(
        ((AST_HTML_ATTRIBUTE_VALUE_NODE_T*) node)->children,
        context,
        attribute_value_static_output_node_type((const AST_HTML_ATTRIBUTE_VALUE_NODE_T*) node)
      );
      break;
    default: break;
  }
}

bool transform_conditional_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  transform_conditional_blocks(node, context);

  herb_visit_child_nodes(node, transform_conditional_nodes, data);

  return false;
}
