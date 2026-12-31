#include "../include/analyze/control_type.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/helpers.h"
#include "../include/errors.h"
#include "../include/lib/hb_array.h"

#include "../include/prism/prism_helpers.h"
#include "../include/prism/prism_walk.h"

#include <prism.h>
#include <stdbool.h>
#include <stdint.h>

typedef struct {
  control_type_t type;
  uint32_t offset;
  bool found;
  bool unclosed;
} earliest_control_keyword_T;

typedef struct {
  earliest_control_keyword_T* result;
  const uint8_t* source_start;
} location_walker_context_T;

static control_type_t control_type_for_node(const pm_node_t* node) {
  switch (node->type) {
    case PM_IF_NODE: return CONTROL_TYPE_IF;
    case PM_UNLESS_NODE: return CONTROL_TYPE_UNLESS;
    case PM_CASE_NODE: return CONTROL_TYPE_CASE;
    case PM_CASE_MATCH_NODE: return CONTROL_TYPE_CASE_MATCH;
    case PM_WHILE_NODE: return CONTROL_TYPE_WHILE;
    case PM_UNTIL_NODE: return CONTROL_TYPE_UNTIL;
    case PM_FOR_NODE: return CONTROL_TYPE_FOR;
    case PM_BEGIN_NODE: return CONTROL_TYPE_BEGIN;

    default: return CONTROL_TYPE_UNKNOWN;
  }
}

static bool opens_unclosed_block(const uint8_t* source, const pm_node_t* node) {
  if (node->type == PM_CALL_NODE) {
    const pm_node_t* block = ((const pm_call_node_t*) node)->block;

    if (block == NULL || block->type != PM_BLOCK_NODE) { return false; }

    const pm_block_node_t* block_node = (const pm_block_node_t*) block;

    return is_unclosed_block(source, block_node->opening_loc, block_node->closing_loc);
  }

  if (node->type == PM_LAMBDA_NODE) {
    const pm_lambda_node_t* lambda = (const pm_lambda_node_t*) node;

    return is_unclosed_block(source, lambda->opening_loc, lambda->closing_loc);
  }

  return false;
}

static pm_visit_result_t find_earliest_control_keyword_walker(const pm_node_t* node, void* data) {
  if (!node) { return PM_VISIT_DESCEND; }

  location_walker_context_T* context = (location_walker_context_T*) data;
  earliest_control_keyword_T* result = context->result;

  if (is_complete_control_flow(context->source_start, node)) { return PM_VISIT_SKIP; }

  control_type_t type = CONTROL_TYPE_UNKNOWN;
  uint32_t offset = node->location.start;
  bool unclosed = true;

  if (is_unclosed_control_flow(context->source_start, node)) {
    type = control_type_for_node(node);
  } else if (opens_unclosed_block(context->source_start, node)) {
    type = CONTROL_TYPE_BLOCK;
  } else if (node->type == PM_YIELD_NODE) {
    type = CONTROL_TYPE_YIELD;
    unclosed = false;
  } else if (node->type == PM_NEXT_NODE || node->type == PM_BREAK_NODE || node->type == PM_RETURN_NODE) {
    unclosed = false;
  } else {
    return PM_VISIT_DESCEND;
  }

  bool takes_priority = unclosed && !result->unclosed;
  bool is_earlier = unclosed == result->unclosed && offset < result->offset;

  if (!result->found || takes_priority || is_earlier) {
    result->type = type;
    result->offset = offset;
    result->found = true;
    result->unclosed = unclosed;
  }

  return PM_VISIT_DESCEND;
}

static control_type_t find_earliest_control_keyword(pm_node_t* root, const uint8_t* source_start) {
  if (!root) { return CONTROL_TYPE_UNKNOWN; }

  earliest_control_keyword_T result = { .type = CONTROL_TYPE_UNKNOWN,
                                        .offset = UINT32_MAX,
                                        .found = false,
                                        .unclosed = false };

  location_walker_context_T context = { .result = &result, .source_start = source_start };

  herb_prism_walk(root, find_earliest_control_keyword_walker, &context);

  return result.found ? result.type : CONTROL_TYPE_UNKNOWN;
}

static bool erb_content_is_unterminated(const AST_ERB_CONTENT_NODE_T* erb_node) {
  if (erb_node->tag_closing != NULL) { return false; }
  if (erb_node->base.errors == NULL) { return false; }

  for (size_t index = 0; index < hb_array_size(erb_node->base.errors); index++) {
    const ERROR_T* error = hb_array_pointer_get(erb_node->base.errors, index);

    if (error && error->type == UNCLOSED_ERB_TAG_ERROR) { return true; }
  }

  return false;
}

static control_type_t detect_analyzed_control_type(analyzed_ruby_T* ruby) {
  if (ruby->valid) { return CONTROL_TYPE_UNKNOWN; }

  pm_node_t* root = ruby->root;

  if (has_elsif_node(ruby)) { return CONTROL_TYPE_ELSIF; }
  if (has_else_node(ruby)) { return CONTROL_TYPE_ELSE; }
  if (has_end(ruby)) { return CONTROL_TYPE_END; }
  if (has_when_node(ruby) && !has_case_node(ruby)) { return CONTROL_TYPE_WHEN; }
  if (has_in_node(ruby) && !has_case_match_node(ruby)) { return CONTROL_TYPE_IN; }
  if (has_rescue_node(ruby)) { return CONTROL_TYPE_RESCUE; }
  if (has_ensure_node(ruby)) { return CONTROL_TYPE_ENSURE; }
  if (has_block_closing(ruby)) { return CONTROL_TYPE_BLOCK_CLOSE; }

  if (ruby->unclosed_control_flow_count == 0 && !has_yield_node(ruby)) { return CONTROL_TYPE_UNKNOWN; }

  return find_earliest_control_keyword(root, pm_parser_start(ruby->parser));
}

control_type_t detect_control_type(AST_ERB_CONTENT_NODE_T* erb_node) {
  if (!erb_node || erb_node->base.type != AST_ERB_CONTENT_NODE) { return CONTROL_TYPE_UNKNOWN; }
  if (erb_content_is_unterminated(erb_node)) { return CONTROL_TYPE_UNKNOWN; }

  analyzed_ruby_T* ruby = erb_node->analyzed_ruby;

  if (!ruby) { return CONTROL_TYPE_UNKNOWN; }

  if (!ruby->control_type_detected) {
    ruby->control_type = detect_analyzed_control_type(ruby);
    ruby->control_type_detected = true;
  }

  return ruby->control_type;
}

bool is_subsequent_type(control_type_t parent_type, control_type_t child_type) {
  switch (parent_type) {
    case CONTROL_TYPE_IF:
    case CONTROL_TYPE_ELSIF: return child_type == CONTROL_TYPE_ELSIF || child_type == CONTROL_TYPE_ELSE;
    case CONTROL_TYPE_CASE:
    case CONTROL_TYPE_CASE_MATCH: return child_type == CONTROL_TYPE_WHEN || child_type == CONTROL_TYPE_ELSE;
    case CONTROL_TYPE_BEGIN:
    case CONTROL_TYPE_BLOCK:
      return child_type == CONTROL_TYPE_RESCUE || child_type == CONTROL_TYPE_ELSE || child_type == CONTROL_TYPE_ENSURE;
    case CONTROL_TYPE_RESCUE: return child_type == CONTROL_TYPE_RESCUE;
    case CONTROL_TYPE_UNLESS: return child_type == CONTROL_TYPE_ELSE;

    default: return false;
  }
}

bool is_terminator_type(control_type_t parent_type, control_type_t child_type) {
  if (child_type == CONTROL_TYPE_END) { return true; }

  switch (parent_type) {
    case CONTROL_TYPE_WHEN: return child_type == CONTROL_TYPE_WHEN || child_type == CONTROL_TYPE_ELSE;
    case CONTROL_TYPE_IN: return child_type == CONTROL_TYPE_IN || child_type == CONTROL_TYPE_ELSE;
    case CONTROL_TYPE_BLOCK:
      return child_type == CONTROL_TYPE_BLOCK_CLOSE || is_subsequent_type(parent_type, child_type);
    case CONTROL_TYPE_ENSURE: return child_type == CONTROL_TYPE_BLOCK_CLOSE;

    default: return is_subsequent_type(parent_type, child_type);
  }
}

bool is_compound_control_type(control_type_t type) {
  switch (type) {
    case CONTROL_TYPE_IF:
    case CONTROL_TYPE_CASE:
    case CONTROL_TYPE_CASE_MATCH:
    case CONTROL_TYPE_BEGIN:
    case CONTROL_TYPE_UNLESS:
    case CONTROL_TYPE_WHILE:
    case CONTROL_TYPE_UNTIL:
    case CONTROL_TYPE_FOR:
    case CONTROL_TYPE_BLOCK: return true;

    default: return false;
  }
}
