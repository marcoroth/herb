#include "../include/analyze/analyze.h"
#include "../include/analyze/action_view/tag_helper_handler.h"
#include "../include/analyze/action_view/tag_helpers.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/builders.h"
#include "../include/analyze/conditional_elements.h"
#include "../include/analyze/conditional_open_tags.h"
#include "../include/analyze/control_type.h"
#include "../include/analyze/helpers.h"
#include "../include/analyze/herb_directives.h"
#include "../include/analyze/invalid_structures.h"
#include "../include/analyze/iteration_nodes.h"
#include "../include/analyze/postfix_conditionals.h"
#include "../include/analyze/render_nodes.h"
#include "../include/analyze/strict_locals.h"
#include "../include/analyze/ternary_conditionals.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/extract.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/location/location.h"
#include "../include/location/position.h"
#include "../include/parser/parser.h"
#include "../include/prism/prism_helpers.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static analyzed_ruby_T* herb_analyze_ruby(
  hb_string_T source,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  analyzed_ruby_T* analyzed = init_analyzed_ruby(source, options, allocator);

  if (analyzed->valid) { return analyzed; }

  pm_visit_node(analyzed->root, search_control_flow_nodes, analyzed);
  search_unexpected_keyword_errors(analyzed);
  pm_visit_node(analyzed->root, search_unclosed_control_flows, analyzed);

  return analyzed;
}

typedef struct {
  const parser_options_T* options;
  hb_allocator_T* allocator;
} analyze_erb_content_context_T;

static bool analyze_erb_content(const AST_NODE_T* node, void* data) {
  analyze_erb_content_context_T* ctx = (analyze_erb_content_context_T*) data;
  const parser_options_T* options = ctx->options;
  hb_allocator_T* allocator = ctx->allocator;

  if (node->type == AST_ERB_CONTENT_NODE) {
    AST_ERB_CONTENT_NODE_T* erb_content_node = (AST_ERB_CONTENT_NODE_T*) node;

    hb_string_T opening = erb_content_node->tag_opening->value;

    if (!erb_opening_is_custom(opening)) {
      analyzed_ruby_T* analyzed = herb_analyze_ruby(erb_content_node->content->value, options, allocator);

      erb_content_node->parsed = true;
      erb_content_node->valid = analyzed->valid;
      erb_content_node->analyzed_ruby = analyzed;

      if (!analyzed->valid && analyzed->unclosed_control_flow_count >= 2) {
        append_erb_multiple_blocks_in_tag_error(
          erb_content_node->base.location.start,
          erb_content_node->base.location.end,
          allocator,
          &erb_content_node->base.errors,
          options
        );
      }

      if (!analyzed->valid && has_inline_case_condition(analyzed)) {
        if (has_inline_pattern_match(analyzed, erb_content_node->content->value)) {
          append_erb_case_inline_pattern_match_error(
            erb_content_node->base.location.start,
            erb_content_node->base.location.end,
            allocator,
            &erb_content_node->base.errors,
            options
          );
        } else if (options && options->strict) {
          append_erb_case_with_conditions_error(
            erb_content_node->base.location.start,
            erb_content_node->base.location.end,
            allocator,
            &erb_content_node->base.errors,
            options
          );
        }
      }
    } else {
      erb_content_node->parsed = false;
      erb_content_node->valid = true;
      erb_content_node->analyzed_ruby = NULL;
    }
  }

  herb_visit_child_nodes(node, analyze_erb_content, data);

  return false;
}

static size_t process_block_children(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* children_array,
  analyze_ruby_context_T* context,
  control_type_t parent_type
);

static size_t process_subsequent_block(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  AST_NODE_T** subsequent_out,
  analyze_ruby_context_T* context,
  control_type_t parent_type
);

// --- Helper functions for structure processing ---

static bool control_type_matches_any(control_type_t type, const control_type_t* list, size_t count) {
  if (!list) { return false; }

  for (size_t i = 0; i < count; i++) {
    if (type == list[i]) { return true; }
  }

  return false;
}

static AST_ERB_CONTENT_NODE_T* get_erb_content_at(hb_array_T* array, size_t index) {
  if (index >= hb_array_size(array)) { return NULL; }

  AST_NODE_T* node = hb_array_pointer_get(array, index);

  if (!node || node->type != AST_ERB_CONTENT_NODE) { return NULL; }

  return (AST_ERB_CONTENT_NODE_T*) node;
}

static bool peek_control_type(
  hb_array_T* array,
  size_t index,
  control_type_t* out_type,
  AST_ERB_CONTENT_NODE_T** out_node
) {
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);

  if (!erb_node) { return false; }

  if (out_type) { *out_type = detect_control_type(erb_node); }
  if (out_node) { *out_node = erb_node; }

  return true;
}

static void collect_children_until(
  hb_array_T* array,
  size_t* index,
  hb_array_T* destination,
  const control_type_t* stop_types,
  size_t stop_count
) {
  while (*index < hb_array_size(array)) {
    AST_NODE_T* child = hb_array_pointer_get(array, *index);

    if (!child) { break; }

    if (child->type == AST_ERB_CONTENT_NODE) {
      control_type_t child_type = detect_control_type((AST_ERB_CONTENT_NODE_T*) child);

      if (stop_count > 0 && control_type_matches_any(child_type, stop_types, stop_count)) { break; }
    }

    hb_array_pointer_append(destination, child);

    (*index)++;
  }
}

static AST_ERB_END_NODE_T* build_end_node(AST_ERB_CONTENT_NODE_T* end_erb, hb_allocator_T* allocator) {
  if (!end_erb) { return NULL; }

  hb_array_T* end_errors = end_erb->base.errors;
  end_erb->base.errors = NULL;

  AST_ERB_END_NODE_T* end_node = ast_erb_end_node_init(
    token_copy(end_erb->tag_opening, allocator),
    token_copy(end_erb->content, allocator),
    token_copy(end_erb->tag_closing, allocator),
    erb_content_start_position(end_erb),
    erb_content_end_position(end_erb),
    end_errors,
    allocator
  );

  ast_node_free((AST_NODE_T*) end_erb, allocator);

  return end_node;
}

static AST_ERB_END_NODE_T* consume_end_node(
  hb_array_T* array,
  size_t* index,
  const control_type_t* allowed_types,
  size_t allowed_count,
  hb_allocator_T* allocator
) {
  if (allowed_count == 0 || !allowed_types) { return NULL; }

  AST_ERB_CONTENT_NODE_T* candidate = get_erb_content_at(array, *index);

  if (!candidate) { return NULL; }

  control_type_t candidate_type = detect_control_type(candidate);

  if (!control_type_matches_any(candidate_type, allowed_types, allowed_count)) { return NULL; }

  (*index)++;

  return build_end_node(candidate, allocator);
}

// --- Structure processing functions ---

static size_t process_case_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
);

static size_t process_begin_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
);

static size_t process_block_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
);

static size_t process_generic_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context,
  control_type_t initial_type
);

static size_t process_control_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context,
  control_type_t initial_type
) {
  switch (initial_type) {
    case CONTROL_TYPE_CASE:
    case CONTROL_TYPE_CASE_MATCH: return process_case_structure(node, array, index, output_array, context);
    case CONTROL_TYPE_BEGIN: return process_begin_structure(node, array, index, output_array, context);
    case CONTROL_TYPE_BLOCK: return process_block_structure(node, array, index, output_array, context);

    default: return process_generic_structure(node, array, index, output_array, context, initial_type);
  }
}

static size_t process_case_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
) {
  hb_allocator_T* allocator = context->allocator;
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);
  if (!erb_node) { return index; }

  hb_array_T* when_conditions = hb_array_pointer_new(8, allocator);
  hb_array_T* in_conditions = hb_array_pointer_new(8, allocator);
  hb_array_T* non_when_non_in_children = hb_array_pointer_new(8, allocator);

  analyzed_ruby_T* analyzed = erb_node->analyzed_ruby;
  bool has_inline_when = has_case_node(analyzed) && has_when_node(analyzed);
  bool has_inline_in = has_case_match_node(analyzed) && has_in_node(analyzed);

  token_T* case_content = erb_node->content;
  token_T* case_tag_closing = erb_node->tag_closing;
  token_T* condition_content = NULL;
  token_T* split_case_content = NULL;
  uint32_t condition_offset = 0;

  bool splittable = (has_inline_when || has_inline_in) && !token_is_escaped_erb_tag_opening(erb_node->tag_opening);

  if (splittable && inline_condition_keyword_offset(analyzed, &condition_offset)) {
    token_T* head = NULL;
    token_T* tail = NULL;

    if (token_split(erb_node->content, condition_offset, allocator, &head, &tail)) {
      split_case_content = head;
      case_content = head;
      case_tag_closing = NULL;
      condition_content = tail;
    }
  }

  index++;

  hb_array_T* inline_statements = NULL;

  if (has_inline_when || has_inline_in) {
    inline_statements = hb_array_pointer_new(8, allocator);
    control_type_t inline_type = has_inline_when ? CONTROL_TYPE_WHEN : CONTROL_TYPE_IN;
    index = process_block_children(node, array, index, inline_statements, context, inline_type);
  } else {
    const control_type_t prelude_stop[] = { CONTROL_TYPE_WHEN, CONTROL_TYPE_IN, CONTROL_TYPE_END };
    collect_children_until(
      array,
      &index,
      non_when_non_in_children,
      prelude_stop,
      sizeof(prelude_stop) / sizeof(prelude_stop[0])
    );
  }

  // Create a synthetic when/in node for inline when/in (e.g., <% case variable when "a" %>),
  if (has_inline_when || has_inline_in) {
    hb_array_T* statements = inline_statements;

    position_T start_position = condition_content ? condition_content->location.start
                                                  : (erb_node->tag_closing ? erb_node->tag_closing->location.end
                                                                           : erb_node->content->location.end);
    position_T end_position =
      erb_node->tag_closing ? erb_node->tag_closing->location.end : erb_node->content->location.end;

    if (hb_array_size(statements) > 0) {
      AST_NODE_T* last_child = hb_array_pointer_last(statements);
      end_position = last_child->location.end;
    }

    token_T* condition_tag_closing = condition_content ? token_copy(erb_node->tag_closing, allocator) : NULL;
    location_T* then_keyword = compute_then_keyword_for_content(
      condition_content,
      analyzed,
      has_inline_when ? CONTROL_TYPE_WHEN : CONTROL_TYPE_IN,
      allocator
    );

    if (has_inline_when) {
      AST_NODE_T* synthetic_node = (AST_NODE_T*) ast_erb_when_node_init(
        NULL,
        condition_content,
        condition_tag_closing,
        then_keyword,
        statements,
        start_position,
        end_position,
        hb_array_pointer_new(0, allocator),
        allocator
      );

      hb_array_pointer_append(when_conditions, synthetic_node);
    } else {
      AST_NODE_T* synthetic_node = (AST_NODE_T*) ast_erb_in_node_init(
        NULL,
        condition_content,
        condition_tag_closing,
        then_keyword,
        statements,
        start_position,
        end_position,
        hb_array_pointer_new(0, allocator),
        allocator
      );

      hb_array_pointer_append(in_conditions, synthetic_node);
    }
  }

  while (index < hb_array_size(array)) {
    AST_ERB_CONTENT_NODE_T* next_erb = get_erb_content_at(array, index);

    if (!next_erb) {
      AST_NODE_T* next_node = hb_array_pointer_get(array, index);

      if (!next_node) { break; }

      hb_array_pointer_append(non_when_non_in_children, next_node);
      index++;
      continue;
    }

    control_type_t next_type = detect_control_type(next_erb);

    if (next_type == CONTROL_TYPE_WHEN || next_type == CONTROL_TYPE_IN) {
      hb_array_T* statements = hb_array_pointer_new(8, allocator);
      index++;
      index = process_block_children(node, array, index, statements, context, next_type);

      hb_array_T* cond_errors = next_erb->base.errors;
      next_erb->base.errors = NULL;

      location_T* then_keyword = compute_then_keyword(next_erb, next_type, allocator);
      position_T cond_start = erb_content_start_position(next_erb);
      position_T cond_end = erb_content_end_position(next_erb);

      AST_NODE_T* condition_node;

      if (next_type == CONTROL_TYPE_WHEN) {
        condition_node = (AST_NODE_T*) ast_erb_when_node_init(
          token_copy(next_erb->tag_opening, allocator),
          token_copy(next_erb->content, allocator),
          token_copy(next_erb->tag_closing, allocator),
          then_keyword,
          statements,
          cond_start,
          cond_end,
          cond_errors,
          allocator
        );
      } else {
        condition_node = (AST_NODE_T*) ast_erb_in_node_init(
          token_copy(next_erb->tag_opening, allocator),
          token_copy(next_erb->content, allocator),
          token_copy(next_erb->tag_closing, allocator),
          then_keyword,
          statements,
          cond_start,
          cond_end,
          cond_errors,
          allocator
        );
      }

      ast_node_free((AST_NODE_T*) next_erb, allocator);
      hb_array_pointer_append(next_type == CONTROL_TYPE_WHEN ? when_conditions : in_conditions, condition_node);
      continue;
    }

    if (next_type == CONTROL_TYPE_ELSE || next_type == CONTROL_TYPE_END) { break; }

    hb_array_pointer_append(non_when_non_in_children, (AST_NODE_T*) next_erb);
    index++;
  }

  AST_ERB_ELSE_NODE_T* else_clause = NULL;
  control_type_t next_type = CONTROL_TYPE_UNKNOWN;
  AST_ERB_CONTENT_NODE_T* next_erb = NULL;

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_ELSE) {
    hb_array_T* else_children = hb_array_pointer_new(8, allocator);
    index++;

    index = process_block_children(node, array, index, else_children, context, CONTROL_TYPE_CASE);

    hb_array_T* else_errors = next_erb->base.errors;
    next_erb->base.errors = NULL;

    else_clause = ast_erb_else_node_init(
      token_copy(next_erb->tag_opening, allocator),
      token_copy(next_erb->content, allocator),
      token_copy(next_erb->tag_closing, allocator),
      else_children,
      erb_content_start_position(next_erb),
      erb_content_end_position(next_erb),
      else_errors,
      allocator
    );

    ast_node_free((AST_NODE_T*) next_erb, allocator);
  }

  const control_type_t end_types[] = { CONTROL_TYPE_END };
  AST_ERB_END_NODE_T* end_node =
    consume_end_node(array, &index, end_types, sizeof(end_types) / sizeof(end_types[0]), allocator);

  position_T start_position = erb_content_start_position(erb_node);
  position_T end_position = erb_content_end_position(erb_node);

  if (end_node) {
    end_position = end_node->base.location.end;
  } else if (else_clause) {
    end_position = else_clause->base.location.end;
  } else if (hb_array_size(when_conditions) > 0) {
    AST_NODE_T* last_when = hb_array_pointer_last(when_conditions);
    end_position = last_when->location.end;
  } else if (hb_array_size(in_conditions) > 0) {
    AST_NODE_T* last_in = hb_array_pointer_last(in_conditions);
    end_position = last_in->location.end;
  }

  hb_array_T* node_errors = erb_node->base.errors;
  erb_node->base.errors = NULL;

  if (hb_array_size(in_conditions) > 0) {
    AST_ERB_CASE_MATCH_NODE_T* case_match_node = ast_erb_case_match_node_init(
      token_copy(erb_node->tag_opening, allocator),
      token_copy(case_content, allocator),
      token_copy(case_tag_closing, allocator),
      non_when_non_in_children,
      HERB_PRISM_NODE_EMPTY,
      in_conditions,
      else_clause,
      end_node,
      start_position,
      end_position,
      node_errors,
      allocator
    );

    token_free(split_case_content, allocator);
    ast_node_free((AST_NODE_T*) erb_node, allocator);
    hb_array_pointer_append(output_array, (AST_NODE_T*) case_match_node);
    hb_array_free(&when_conditions);
    return index;
  }

  AST_ERB_CASE_NODE_T* case_node = ast_erb_case_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(case_content, allocator),
    token_copy(case_tag_closing, allocator),
    non_when_non_in_children,
    HERB_PRISM_NODE_EMPTY,
    when_conditions,
    else_clause,
    end_node,
    start_position,
    end_position,
    node_errors,
    allocator
  );

  token_free(split_case_content, allocator);
  ast_node_free((AST_NODE_T*) erb_node, allocator);
  hb_array_pointer_append(output_array, (AST_NODE_T*) case_node);
  hb_array_free(&in_conditions);

  return index;
}

static size_t process_begin_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
) {
  hb_allocator_T* allocator = context->allocator;
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);
  if (!erb_node) { return index; }
  hb_array_T* children = hb_array_pointer_new(8, allocator);

  index++;
  index = process_block_children(node, array, index, children, context, CONTROL_TYPE_BEGIN);

  AST_ERB_RESCUE_NODE_T* rescue_clause = NULL;
  AST_ERB_ELSE_NODE_T* else_clause = NULL;
  AST_ERB_ENSURE_NODE_T* ensure_clause = NULL;

  control_type_t next_type = CONTROL_TYPE_UNKNOWN;
  AST_ERB_CONTENT_NODE_T* next_erb = NULL;

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_RESCUE) {
    AST_NODE_T* rescue_node = NULL;
    index = process_subsequent_block(node, array, index, &rescue_node, context, CONTROL_TYPE_BEGIN);
    rescue_clause = (AST_ERB_RESCUE_NODE_T*) rescue_node;
  }

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_ELSE) {
    hb_array_T* else_children = hb_array_pointer_new(8, allocator);
    index++;

    index = process_block_children(node, array, index, else_children, context, CONTROL_TYPE_BEGIN);

    hb_array_T* else_errors = next_erb->base.errors;
    next_erb->base.errors = NULL;

    else_clause = ast_erb_else_node_init(
      token_copy(next_erb->tag_opening, allocator),
      token_copy(next_erb->content, allocator),
      token_copy(next_erb->tag_closing, allocator),
      else_children,
      erb_content_start_position(next_erb),
      erb_content_end_position(next_erb),
      else_errors,
      allocator
    );

    ast_node_free((AST_NODE_T*) next_erb, allocator);
  }

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_ENSURE) {
    hb_array_T* ensure_children = hb_array_pointer_new(8, allocator);
    index++;

    const control_type_t ensure_stop[] = { CONTROL_TYPE_END };
    collect_children_until(array, &index, ensure_children, ensure_stop, sizeof(ensure_stop) / sizeof(ensure_stop[0]));

    hb_array_T* ensure_errors = next_erb->base.errors;
    next_erb->base.errors = NULL;

    ensure_clause = ast_erb_ensure_node_init(
      token_copy(next_erb->tag_opening, allocator),
      token_copy(next_erb->content, allocator),
      token_copy(next_erb->tag_closing, allocator),
      ensure_children,
      erb_content_start_position(next_erb),
      erb_content_end_position(next_erb),
      ensure_errors,
      allocator
    );

    ast_node_free((AST_NODE_T*) next_erb, allocator);
  }

  const control_type_t end_types[] = { CONTROL_TYPE_END };
  AST_ERB_END_NODE_T* end_node =
    consume_end_node(array, &index, end_types, sizeof(end_types) / sizeof(end_types[0]), allocator);

  position_T start_position = erb_content_start_position(erb_node);
  position_T end_position = erb_content_end_position(erb_node);

  if (end_node) {
    end_position = end_node->base.location.end;
  } else if (ensure_clause) {
    end_position = ensure_clause->base.location.end;
  } else if (else_clause) {
    end_position = else_clause->base.location.end;
  } else if (rescue_clause) {
    end_position = rescue_clause->base.location.end;
  }

  hb_array_T* begin_errors = erb_node->base.errors;
  erb_node->base.errors = NULL;

  AST_ERB_BEGIN_NODE_T* begin_node = ast_erb_begin_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    HERB_PRISM_NODE_EMPTY,
    children,
    rescue_clause,
    else_clause,
    ensure_clause,
    end_node,
    start_position,
    end_position,
    begin_errors,
    allocator
  );

  ast_node_free((AST_NODE_T*) erb_node, allocator);
  hb_array_pointer_append(output_array, (AST_NODE_T*) begin_node);

  return index;
}

static size_t process_block_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context
) {
  hb_allocator_T* allocator = context->allocator;
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);
  if (!erb_node) { return index; }
  hb_array_T* children = hb_array_pointer_new(8, allocator);

  index++;
  index = process_block_children(node, array, index, children, context, CONTROL_TYPE_BLOCK);

  AST_ERB_RESCUE_NODE_T* rescue_clause = NULL;
  AST_ERB_ELSE_NODE_T* else_clause = NULL;
  AST_ERB_ENSURE_NODE_T* ensure_clause = NULL;

  control_type_t next_type = CONTROL_TYPE_UNKNOWN;
  AST_ERB_CONTENT_NODE_T* next_erb = NULL;

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_RESCUE) {
    AST_NODE_T* rescue_node = NULL;
    index = process_subsequent_block(node, array, index, &rescue_node, context, CONTROL_TYPE_BLOCK);
    rescue_clause = (AST_ERB_RESCUE_NODE_T*) rescue_node;
  }

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_ELSE) {
    hb_array_T* else_children = hb_array_pointer_new(8, allocator);
    index++;

    index = process_block_children(node, array, index, else_children, context, CONTROL_TYPE_BLOCK);

    hb_array_T* else_errors = next_erb->base.errors;
    next_erb->base.errors = NULL;

    else_clause = ast_erb_else_node_init(
      token_copy(next_erb->tag_opening, allocator),
      token_copy(next_erb->content, allocator),
      token_copy(next_erb->tag_closing, allocator),
      else_children,
      erb_content_start_position(next_erb),
      erb_content_end_position(next_erb),
      else_errors,
      allocator
    );

    ast_node_free((AST_NODE_T*) next_erb, allocator);
  }

  if (peek_control_type(array, index, &next_type, &next_erb) && next_type == CONTROL_TYPE_ENSURE) {
    hb_array_T* ensure_children = hb_array_pointer_new(8, allocator);
    index++;

    const control_type_t ensure_stop[] = { CONTROL_TYPE_END, CONTROL_TYPE_BLOCK_CLOSE };
    collect_children_until(array, &index, ensure_children, ensure_stop, sizeof(ensure_stop) / sizeof(ensure_stop[0]));

    hb_array_T* ensure_errors = next_erb->base.errors;
    next_erb->base.errors = NULL;

    ensure_clause = ast_erb_ensure_node_init(
      token_copy(next_erb->tag_opening, allocator),
      token_copy(next_erb->content, allocator),
      token_copy(next_erb->tag_closing, allocator),
      ensure_children,
      erb_content_start_position(next_erb),
      erb_content_end_position(next_erb),
      ensure_errors,
      allocator
    );

    ast_node_free((AST_NODE_T*) next_erb, allocator);
  }

  const control_type_t end_types[] = { CONTROL_TYPE_BLOCK_CLOSE, CONTROL_TYPE_END };
  AST_ERB_END_NODE_T* end_node =
    consume_end_node(array, &index, end_types, sizeof(end_types) / sizeof(end_types[0]), allocator);

  position_T start_position = erb_content_start_position(erb_node);
  position_T end_position = erb_content_end_position(erb_node);

  if (end_node) {
    end_position = end_node->base.location.end;
  } else if (ensure_clause) {
    end_position = ensure_clause->base.location.end;
  } else if (else_clause) {
    end_position = else_clause->base.location.end;
  } else if (rescue_clause) {
    end_position = rescue_clause->base.location.end;
  } else if (hb_array_size(children) > 0) {
    AST_NODE_T* last_child = hb_array_pointer_last(children);
    end_position = last_child->location.end;
  }

  hb_array_T* block_errors = erb_node->base.errors;
  erb_node->base.errors = NULL;

  // Filter out "incomplete block" Prism errors since we've matched the block with its end tag.
  if (block_errors) {
    for (size_t error_index = hb_array_size(block_errors); error_index > 0; error_index--) {
      ERROR_T* error = hb_array_pointer_get(block_errors, error_index - 1);
      if (!error || error->type != RUBY_PARSE_ERROR) { continue; }

      RUBY_PARSE_ERROR_T* parse_error = (RUBY_PARSE_ERROR_T*) error;

      if (string_equals(parse_error->diagnostic_id.data, "block_term_end")
          || string_equals(parse_error->diagnostic_id.data, "block_term_brace")
          || string_equals(parse_error->diagnostic_id.data, "unexpected_token_close_context")) {
        hb_array_remove(block_errors, error_index - 1);
      }
    }
  }

  hb_array_T* block_arguments =
    extract_block_arguments_from_erb_node(erb_node, context->source_offsets, &block_errors, allocator);

  AST_ERB_BLOCK_NODE_T* block_node = ast_erb_block_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    HERB_PRISM_NODE_EMPTY,
    children,
    block_arguments,
    rescue_clause,
    else_clause,
    ensure_clause,
    end_node,
    start_position,
    end_position,
    block_errors,
    allocator
  );

  ast_node_free((AST_NODE_T*) erb_node, allocator);
  hb_array_pointer_append(output_array, (AST_NODE_T*) block_node);

  return index;
}

static size_t process_generic_structure(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* output_array,
  analyze_ruby_context_T* context,
  control_type_t initial_type
) {
  hb_allocator_T* allocator = context->allocator;
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);
  if (!erb_node) { return index; }
  hb_array_T* children = hb_array_pointer_new(8, allocator);

  index++;
  index = process_block_children(node, array, index, children, context, initial_type);

  AST_NODE_T* subsequent = NULL;
  control_type_t next_type = CONTROL_TYPE_UNKNOWN;

  if (peek_control_type(array, index, &next_type, NULL) && is_subsequent_type(initial_type, next_type)) {
    index = process_subsequent_block(node, array, index, &subsequent, context, initial_type);
  }

  AST_ERB_END_NODE_T* end_node = NULL;

  if (initial_type == CONTROL_TYPE_BLOCK) {
    const control_type_t block_end_types[] = { CONTROL_TYPE_BLOCK_CLOSE, CONTROL_TYPE_END };
    end_node =
      consume_end_node(array, &index, block_end_types, sizeof(block_end_types) / sizeof(block_end_types[0]), allocator);
  } else {
    const control_type_t default_end_types[] = { CONTROL_TYPE_END };
    end_node = consume_end_node(
      array,
      &index,
      default_end_types,
      sizeof(default_end_types) / sizeof(default_end_types[0]),
      allocator
    );
  }

  AST_NODE_T* control_node = create_control_node(erb_node, children, subsequent, end_node, initial_type, allocator);

  if (control_node) {
    ast_node_free((AST_NODE_T*) erb_node, allocator);
    hb_array_pointer_append(output_array, control_node);
  } else {
    hb_array_free(&children);
  }

  return index;
}

static size_t process_subsequent_block(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  AST_NODE_T** subsequent_out,
  analyze_ruby_context_T* context,
  control_type_t parent_type
) {
  hb_allocator_T* allocator = context->allocator;
  AST_ERB_CONTENT_NODE_T* erb_node = get_erb_content_at(array, index);

  if (!erb_node) { return index; }

  control_type_t type = detect_control_type(erb_node);
  hb_array_T* children = hb_array_pointer_new(8, allocator);

  index++;

  index = process_block_children(node, array, index, children, context, parent_type);

  AST_NODE_T* subsequent_node = create_control_node(erb_node, children, NULL, NULL, type, allocator);

  if (subsequent_node) {
    ast_node_free((AST_NODE_T*) erb_node, allocator);
  } else {
    hb_array_free(&children);
  }

  control_type_t next_type = CONTROL_TYPE_UNKNOWN;

  if (peek_control_type(array, index, &next_type, NULL) && is_subsequent_type(parent_type, next_type)
      && !(type == CONTROL_TYPE_RESCUE && (next_type == CONTROL_TYPE_ELSE || next_type == CONTROL_TYPE_ENSURE))) {

    AST_NODE_T** next_subsequent = NULL;

    switch (type) {
      case CONTROL_TYPE_ELSIF: {
        if (subsequent_node && subsequent_node->type == AST_ERB_IF_NODE) {
          next_subsequent = &(((AST_ERB_IF_NODE_T*) subsequent_node)->subsequent);
        }

        break;
      }

      case CONTROL_TYPE_RESCUE: {
        if (subsequent_node && subsequent_node->type == AST_ERB_RESCUE_NODE && next_type == CONTROL_TYPE_RESCUE) {
          AST_NODE_T* next_rescue_node = NULL;
          index = process_subsequent_block(node, array, index, &next_rescue_node, context, parent_type);

          if (next_rescue_node) {
            ((AST_ERB_RESCUE_NODE_T*) subsequent_node)->subsequent = (AST_ERB_RESCUE_NODE_T*) next_rescue_node;
          }

          next_subsequent = NULL;
        }

        break;
      }

      default: break;
    }

    if (next_subsequent) {
      index = process_subsequent_block(node, array, index, next_subsequent, context, parent_type);
    }
  }

  *subsequent_out = subsequent_node;
  return index;
}

static size_t process_block_children(
  AST_NODE_T* node,
  hb_array_T* array,
  size_t index,
  hb_array_T* children_array,
  analyze_ruby_context_T* context,
  control_type_t parent_type
) {
  while (index < hb_array_size(array)) {
    AST_NODE_T* child = hb_array_pointer_get(array, index);

    if (!child) { break; }

    if (child->type != AST_ERB_CONTENT_NODE) {
      hb_array_pointer_append(children_array, child);
      index++;
      continue;
    }

    AST_ERB_CONTENT_NODE_T* erb_content = (AST_ERB_CONTENT_NODE_T*) child;
    control_type_t child_type = detect_control_type(erb_content);

    if (is_terminator_type(parent_type, child_type)) { break; }

    if (is_compound_control_type(child_type)) {
      hb_array_T* temp_array = hb_array_pointer_new(1, context->allocator);
      size_t new_index = process_control_structure(node, array, index, temp_array, context, child_type);

      if (hb_array_size(temp_array) > 0) {
        hb_array_pointer_append(children_array, hb_array_pointer_first(temp_array));
      }

      hb_array_free(&temp_array);

      index = new_index;
      continue;
    }

    hb_array_pointer_append(children_array, child);
    index++;
  }

  return index;
}

hb_array_T* get_node_children_array(const AST_NODE_T* node) {
  if (!node) { return NULL; }

  switch (node->type) {
    case AST_DOCUMENT_NODE: return ((AST_DOCUMENT_NODE_T*) node)->children;
    case AST_HTML_ELEMENT_NODE: return ((AST_HTML_ELEMENT_NODE_T*) node)->body;
    case AST_ERB_BLOCK_NODE: return ((AST_ERB_BLOCK_NODE_T*) node)->body;
    case AST_ERB_ITERATION_BLOCK_NODE: return ((AST_ERB_ITERATION_BLOCK_NODE_T*) node)->body;
    case AST_ERB_IF_NODE: return ((AST_ERB_IF_NODE_T*) node)->statements;
    case AST_ERB_UNLESS_NODE: return ((AST_ERB_UNLESS_NODE_T*) node)->statements;
    case AST_ERB_ELSE_NODE: return ((AST_ERB_ELSE_NODE_T*) node)->statements;
    case AST_ERB_WHILE_NODE: return ((AST_ERB_WHILE_NODE_T*) node)->statements;
    case AST_ERB_UNTIL_NODE: return ((AST_ERB_UNTIL_NODE_T*) node)->statements;
    case AST_ERB_FOR_NODE: return ((AST_ERB_FOR_NODE_T*) node)->statements;
    case AST_ERB_BEGIN_NODE: return ((AST_ERB_BEGIN_NODE_T*) node)->statements;
    case AST_ERB_RESCUE_NODE: return ((AST_ERB_RESCUE_NODE_T*) node)->statements;
    case AST_ERB_ENSURE_NODE: return ((AST_ERB_ENSURE_NODE_T*) node)->statements;
    case AST_ERB_CASE_NODE: return ((AST_ERB_CASE_NODE_T*) node)->children;
    case AST_ERB_WHEN_NODE: return ((AST_ERB_WHEN_NODE_T*) node)->statements;
    case AST_ERB_RENDER_NODE: return ((AST_ERB_RENDER_NODE_T*) node)->body;
    default: return NULL;
  }
}

static AST_ERB_CONTENT_NODE_T* erb_content_part_node(
  token_T* tag_opening,
  token_T* content,
  token_T* tag_closing,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  analyzed_ruby_T* analyzed = herb_analyze_ruby(content->value, options, allocator);

  position_T start_position = tag_opening ? tag_opening->location.start : content->location.start;
  position_T end_position = tag_closing ? tag_closing->location.end : content->location.end;

  return ast_erb_content_node_init(
    tag_opening,
    content,
    tag_closing,
    analyzed,
    true,
    analyzed->valid,
    HERB_PRISM_NODE_EMPTY,
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

static void append_control_role_parts(
  AST_ERB_CONTENT_NODE_T* erb_node,
  hb_array_T* output,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  token_T* tag_opening = token_copy(erb_node->tag_opening, allocator);
  token_T* content = erb_node->content;
  bool split_content = false;

  while (true) {
    analyzed_ruby_T* analyzed =
      split_content ? herb_analyze_ruby(content->value, options, allocator) : erb_node->analyzed_ruby;
    uint32_t offset = 0;
    bool split = control_role_split_offset(analyzed, options, allocator, &offset);

    if (split_content) { free_analyzed_ruby(analyzed); }
    if (!split) { break; }

    token_T* head = NULL;
    token_T* tail = NULL;

    if (!token_split(content, offset, allocator, &head, &tail)) { break; }

    hb_array_pointer_append(output, (AST_NODE_T*) erb_content_part_node(tag_opening, head, NULL, options, allocator));

    if (split_content) { token_free(content, allocator); }

    tag_opening = NULL;
    content = tail;
    split_content = true;
  }

  token_T* last_content = split_content ? content : token_copy(content, allocator);

  hb_array_pointer_append(
    output,
    (AST_NODE_T*)
      erb_content_part_node(tag_opening, last_content, token_copy(erb_node->tag_closing, allocator), options, allocator)
  );
}

static bool needs_control_role_split(const AST_NODE_T* item, const analyze_ruby_context_T* context) {
  if (!item || item->type != AST_ERB_CONTENT_NODE) { return false; }

  const AST_ERB_CONTENT_NODE_T* erb_node = (const AST_ERB_CONTENT_NODE_T*) item;

  if (!erb_node->analyzed_ruby || !erb_node->content) { return false; }
  if (!erb_node->tag_opening || !erb_node->tag_closing) { return false; }
  if (erb_opening_is_custom(erb_node->tag_opening->value)) { return false; }
  if (token_is_escaped_erb_tag_opening(erb_node->tag_opening)) { return false; }

  uint32_t offset = 0;

  return control_role_split_offset(erb_node->analyzed_ruby, context->options, context->allocator, &offset);
}

static hb_array_T* split_control_role_tags(hb_array_T* array, analyze_ruby_context_T* context) {
  size_t size = hb_array_size(array);
  bool found = false;

  for (size_t index = 0; index < size; index++) {
    if (needs_control_role_split(hb_array_pointer_get(array, index), context)) {
      found = true;
      break;
    }
  }

  if (!found) { return NULL; }

  hb_allocator_T* allocator = context->allocator;
  hb_array_T* split = hb_array_pointer_new(size + 1, allocator);

  for (size_t index = 0; index < size; index++) {
    AST_NODE_T* item = hb_array_pointer_get(array, index);

    if (!needs_control_role_split(item, context)) {
      hb_array_pointer_append(split, item);
      continue;
    }

    AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) item;

    append_control_role_parts(erb_node, split, context->options, allocator);
    ast_node_free(item, allocator);
  }

  return split;
}

static bool needs_rewrite(const hb_array_T* array) {
  size_t size = hb_array_size(array);

  for (size_t index = 0; index < size; index++) {
    AST_NODE_T* item = hb_array_pointer_get(array, index);

    if (!item) { return true; }
    if (item->type != AST_ERB_CONTENT_NODE) { continue; }

    control_type_t type = detect_control_type((AST_ERB_CONTENT_NODE_T*) item);

    if (is_compound_control_type(type) || type == CONTROL_TYPE_YIELD) { return true; }
  }

  return false;
}

hb_array_T* rewrite_node_array(AST_NODE_T* node, hb_array_T* array, analyze_ruby_context_T* context) {
  hb_allocator_T* allocator = context->allocator;
  hb_array_T* split = split_control_role_tags(array, context);

  if (split) { array = split; }
  if (array && !needs_rewrite(array)) { return array; }

  hb_array_T* new_array = hb_array_pointer_new(hb_array_size(array), allocator);
  size_t index = 0;

  while (index < hb_array_size(array)) {
    AST_NODE_T* item = hb_array_pointer_get(array, index);

    if (!item) { break; }

    if (item->type != AST_ERB_CONTENT_NODE) {
      hb_array_pointer_append(new_array, item);
      index++;
      continue;
    }

    AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) item;
    control_type_t type = detect_control_type(erb_node);

    if (is_compound_control_type(type)) {
      index = process_control_structure(node, array, index, new_array, context, type);
      continue;
    }

    if (type == CONTROL_TYPE_YIELD) {
      AST_NODE_T* yield_node = create_control_node(erb_node, NULL, NULL, NULL, type, allocator);

      if (yield_node) {
        ast_node_free((AST_NODE_T*) erb_node, allocator);
        hb_array_pointer_append(new_array, yield_node);
      } else {
        hb_array_pointer_append(new_array, item);
      }

      index++;
      continue;
    }

    hb_array_pointer_append(new_array, item);
    index++;
  }

  if (split) { hb_array_free(&split); }

  return new_array;
}

static extracted_ruby_T* extracted_ruby_init(
  const char* source,
  const lexer_erb_tokens_T* erb_tokens,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (!source) { return NULL; }

  extracted_ruby_T* scope = hb_allocator_alloc(allocator, sizeof(extracted_ruby_T));

  if (!scope) { return NULL; }

  memset(scope, 0, sizeof(extracted_ruby_T));

  if (!hb_buffer_init(&scope->buffer, strlen(source), allocator)) {
    hb_allocator_dealloc(allocator, scope);

    return NULL;
  }

  herb_extract_ruby_options_T extract_options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  extract_options.erb_openers = options ? options->erb_openers : NULL;
  extract_options.erb_opener_count = options ? options->erb_opener_count : 0;
  extract_options.close_trailing_comments = true;

  if (erb_tokens && erb_tokens->complete) {
    herb_extract_ruby_from_erb_tokens(source, &erb_tokens->tokens, &scope->buffer, &extract_options);
  } else {
    herb_extract_ruby_to_buffer_with_options(source, &scope->buffer, &extract_options, allocator);
  }

  if (!scope->buffer.value || scope->buffer.length == 0) {
    hb_buffer_free(&scope->buffer);
    hb_allocator_dealloc(allocator, scope);

    return NULL;
  }

  scope->arena = pm_arena_new();
  scope->options = pm_options_new();
  pm_options_partial_script_set(scope->options, true);
  herb_prism_options_set_ruby_version(scope->options, options);
  scope->parser =
    pm_parser_new(scope->arena, (const uint8_t*) scope->buffer.value, scope->buffer.length, scope->options);

  scope->root = pm_parse(scope->parser);

  if (!scope->root) {
    pm_parser_free(scope->parser);
    pm_arena_free(scope->arena);
    pm_options_free(scope->options);
    hb_buffer_free(&scope->buffer);
    hb_allocator_dealloc(allocator, scope);

    return NULL;
  }

  return scope;
}

static void extracted_ruby_free(extracted_ruby_T* scope, hb_allocator_T* allocator) {
  if (!scope) { return; }

  pm_parser_free(scope->parser);
  pm_arena_free(scope->arena);
  pm_options_free(scope->options);
  hb_buffer_free(&scope->buffer);
  hb_allocator_dealloc(allocator, scope);
}

typedef struct {
  hb_allocator_T allocator;
  source_offsets_T source_offsets;
  extracted_ruby_T* extracted_ruby;
} analyze_scratch_T;

static void analyze_scratch_free(void* data) {
  analyze_scratch_T* scratch = (analyze_scratch_T*) data;

  extracted_ruby_free(scratch->extracted_ruby, &scratch->allocator);
  source_offsets_free(&scratch->source_offsets);
}

void herb_analyze_parse_tree(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const lexer_erb_tokens_T* erb_tokens,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  analyze_erb_content_context_T erb_ctx = { .options = options, .allocator = allocator };
  herb_visit_node((AST_NODE_T*) document, analyze_erb_content, (void*) &erb_ctx);

  analyze_scratch_T scratch = { .allocator = hb_allocator_with_malloc() };
  source_offsets_init(&scratch.source_offsets, source, &scratch.allocator);
  scratch.extracted_ruby = extracted_ruby_init(source, erb_tokens, options, &scratch.allocator);

  hb_arena_cleanup_T cleanup;
  hb_allocator_register_cleanup(allocator, &cleanup, analyze_scratch_free, &scratch);

  analyze_ruby_context_T context = {
    .document = document,
    .parent = NULL,
    .extracted_ruby = scratch.extracted_ruby,
    .allocator = allocator,
    .source = source,
    .source_offsets = &scratch.source_offsets,
    .options = options,
  };

  if (options && (options->transform_conditionals || options->action_view_helpers)) {
    herb_visit_node((AST_NODE_T*) document, transform_conditional_nodes, &context);
    herb_visit_node((AST_NODE_T*) document, transform_ternary_conditional_nodes, &context);
  }

  herb_visit_node((AST_NODE_T*) document, transform_erb_nodes, &context);

  if (options && options->render_nodes) { herb_visit_node((AST_NODE_T*) document, transform_render_nodes, &context); }
  if (options && options->iteration_nodes) {
    herb_visit_node((AST_NODE_T*) document, transform_iteration_nodes, &context);
  }

  if (options && options->strict_locals) {
    herb_visit_node((AST_NODE_T*) document, transform_strict_locals_nodes, &context);
  }

  if (options && options->herb_directives) {
    herb_visit_node((AST_NODE_T*) document, transform_herb_directive_nodes, &context);
  }

  if (options && options->action_view_helpers) {
    herb_visit_node((AST_NODE_T*) document, transform_tag_helper_nodes, &context);
  }

  herb_transform_conditional_elements(document, allocator);
  herb_transform_conditional_open_tags(document, allocator);

  invalid_erb_context_T invalid_context = {
    .loop_depth = 0,
    .rescue_depth = 0,
    .allocator = allocator,
    .options = options,
  };

  herb_visit_node((AST_NODE_T*) document, detect_invalid_erb_structures, &invalid_context);

  herb_analyze_parse_errors(document, source, scratch.extracted_ruby, options, allocator);

  herb_parser_match_html_tags_post_analyze(document, options, allocator);

  hb_arena_cleanup_cancel(&cleanup);
  analyze_scratch_free(&scratch);
}
