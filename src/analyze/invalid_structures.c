#include "../include/analyze/invalid_structures.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/helpers.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/macros.h"
#include "../include/visitor.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>

typedef struct {
  const AST_NODE_T* node;
  bool leaving;
} invalid_erb_frame_T;

static bool is_loop_node(const AST_NODE_T* node) {
  return node->type == AST_ERB_WHILE_NODE || node->type == AST_ERB_UNTIL_NODE || node->type == AST_ERB_FOR_NODE
      || node->type == AST_ERB_BLOCK_NODE || node->type == AST_ERB_ITERATION_BLOCK_NODE;
}

static bool is_container_node(const AST_NODE_T* node) {
  return node->type == AST_ERB_UNLESS_NODE || node->type == AST_ERB_WHILE_NODE || node->type == AST_ERB_UNTIL_NODE
      || node->type == AST_ERB_FOR_NODE || node->type == AST_ERB_CASE_NODE || node->type == AST_ERB_CASE_MATCH_NODE
      || node->type == AST_ERB_BEGIN_NODE || node->type == AST_ERB_BLOCK_NODE
      || node->type == AST_ERB_ITERATION_BLOCK_NODE || node->type == AST_ERB_ELSE_NODE;
}

static void check_erb_content_node(const AST_NODE_T* node, invalid_erb_context_T* context) {
  const AST_ERB_CONTENT_NODE_T* content_node = (const AST_ERB_CONTENT_NODE_T*) node;

  if (content_node->parsed && !content_node->valid && content_node->analyzed_ruby != NULL) {
    analyzed_ruby_T* analyzed = content_node->analyzed_ruby;

    // =begin
    if (has_error_message(analyzed, "embedded document meets end of file")) { return; }

    // =end
    if (has_error_message(analyzed, "unexpected '=', ignoring it")
        && has_error_message(analyzed, "unexpected 'end', ignoring it")) {
      return;
    }

    hb_string_T keyword = HB_STRING_NULL;

    if (context->loop_depth == 0) {
      if (has_error_message(analyzed, "Invalid break")) {
        keyword = hb_string("`<% break %>`");
      } else if (has_error_message(analyzed, "Invalid next")) {
        keyword = hb_string("`<% next %>`");
      } else if (has_error_message(analyzed, "Invalid redo")) {
        keyword = hb_string("`<% redo %>`");
      }
    } else {
      if (has_error_message(analyzed, "Invalid redo") || has_error_message(analyzed, "Invalid break")
          || has_error_message(analyzed, "Invalid next")) {

        return;
      }
    }

    if (context->rescue_depth == 0) {
      if (has_error_message(analyzed, "Invalid retry without rescue")) { keyword = hb_string("`<% retry %>`"); }
    } else {
      if (has_error_message(analyzed, "Invalid retry without rescue")) { return; }
    }

    if (hb_string_is_null(keyword)) { keyword = erb_keyword_from_analyzed_ruby(analyzed); }

    if (!hb_string_is_null(keyword) && !token_value_empty(content_node->tag_closing)) {
      append_erb_control_flow_scope_error(
        keyword,
        node->location.start,
        node->location.end,
        context->allocator,
        &((AST_NODE_T*) node)->errors,
        context->options
      );
    }
  }
}

static void check_erb_if_subsequent(const AST_NODE_T* subsequent, invalid_erb_context_T* context) {
  if (subsequent->type != AST_ERB_CONTENT_NODE) { return; }

  const AST_ERB_CONTENT_NODE_T* content_node = (const AST_ERB_CONTENT_NODE_T*) subsequent;

  if (content_node->parsed && !content_node->valid && content_node->analyzed_ruby != NULL) {
    analyzed_ruby_T* analyzed = content_node->analyzed_ruby;
    hb_string_T keyword = erb_keyword_from_analyzed_ruby(analyzed);

    if (!token_value_empty(content_node->tag_closing)) {
      append_erb_control_flow_scope_error(
        keyword,
        subsequent->location.start,
        subsequent->location.end,
        context->allocator,
        &((AST_NODE_T*) subsequent)->errors,
        context->options
      );
    }
  }
}

typedef struct {
  invalid_erb_frame_T* items;
  size_t size;
  size_t capacity;
} invalid_erb_stack_T;

static void push_frame(invalid_erb_stack_T* stack, const AST_NODE_T* node, bool leaving) {
  if (stack->size == stack->capacity) {
    size_t capacity = stack->capacity == 0 ? 64 : stack->capacity * 2;
    invalid_erb_frame_T* items = realloc(stack->items, capacity * sizeof(invalid_erb_frame_T));

    if (items == NULL) { return; }

    stack->items = items;
    stack->capacity = capacity;
  }

  stack->items[stack->size++] = (invalid_erb_frame_T) { .node = node, .leaving = leaving };
}

static void reverse_frames(invalid_erb_stack_T* stack, size_t first) {
  for (size_t left = first, right = stack->size; left + 1 < right; left++, right--) {
    invalid_erb_frame_T swap = stack->items[left];
    stack->items[left] = stack->items[right - 1];
    stack->items[right - 1] = swap;
  }
}

static void push_child_frame(const AST_NODE_T* child, void* data) {
  push_frame((invalid_erb_stack_T*) data, child, false);
}

static void push_statement_frames(invalid_erb_stack_T* stack, hb_array_T* statements) {
  if (statements == NULL) { return; }

  for (size_t index = 0; index < hb_array_size(statements); index++) {
    AST_NODE_T* statement = (AST_NODE_T*) hb_array_pointer_get(statements, index);

    if (statement != NULL) { push_frame(stack, statement, false); }
  }
}

static void push_if_statement_frames(
  invalid_erb_stack_T* stack,
  const AST_ERB_IF_NODE_T* if_node,
  invalid_erb_context_T* context
) {
  push_statement_frames(stack, if_node->statements);

  AST_NODE_T* subsequent = if_node->subsequent;

  while (subsequent != NULL) {
    check_erb_if_subsequent(subsequent, context);

    if (subsequent->type == AST_ERB_IF_NODE) {
      const AST_ERB_IF_NODE_T* elsif_node = (const AST_ERB_IF_NODE_T*) subsequent;

      push_statement_frames(stack, elsif_node->statements);
      subsequent = elsif_node->subsequent;
    } else if (subsequent->type == AST_ERB_ELSE_NODE) {
      push_statement_frames(stack, ((const AST_ERB_ELSE_NODE_T*) subsequent)->statements);
      break;
    } else {
      break;
    }
  }
}

static void enter_node(invalid_erb_stack_T* stack, const AST_NODE_T* node, invalid_erb_context_T* context) {
  if (node->type == AST_HTML_ATTRIBUTE_NAME_NODE) { return; }

  if (node->type == AST_ERB_IF_NODE) {
    const AST_ERB_IF_NODE_T* if_node = (const AST_ERB_IF_NODE_T*) node;
    size_t first = stack->size;

    if (if_node->end_node == NULL) { check_erb_node_for_missing_end(node, context->allocator, context->options); }

    push_if_statement_frames(stack, if_node, context);
    reverse_frames(stack, first);

    return;
  }

  if (node->type == AST_ERB_CONTENT_NODE) { check_erb_content_node(node, context); }

  if (is_container_node(node)) {
    if (is_loop_node(node)) { context->loop_depth++; }
    if (node->type == AST_ERB_BEGIN_NODE) { context->rescue_depth++; }

    push_frame(stack, node, true);
  }

  herb_visit_each_child_node_in_reverse(node, push_child_frame, stack);
}

static void leave_node(const AST_NODE_T* node, invalid_erb_context_T* context) {
  check_erb_node_for_missing_end(node, context->allocator, context->options);

  if (is_loop_node(node)) { context->loop_depth--; }
  if (node->type == AST_ERB_BEGIN_NODE) { context->rescue_depth--; }
}

static void detect_invalid_erb_structures_iteratively(const AST_NODE_T* root, invalid_erb_context_T* context) {

  invalid_erb_stack_T stack = { .items = NULL, .size = 0, .capacity = 0 };

  push_frame(&stack, root, false);

  while (stack.size > 0) {
    invalid_erb_frame_T frame = stack.items[--stack.size];

    if (frame.leaving) {
      leave_node(frame.node, context);
    } else if (frame.node != NULL) {
      enter_node(&stack, frame.node, context);
    }
  }

  free(stack.items);
}

typedef struct {
  invalid_erb_context_T* context;
  size_t depth;
} invalid_erb_visit_T;

static void visit_invalid_erb_node(const AST_NODE_T* node, invalid_erb_context_T* context, size_t depth);

static void visit_invalid_erb_child(const AST_NODE_T* child, void* data) {
  const invalid_erb_visit_T* visit = (const invalid_erb_visit_T*) data;

  visit_invalid_erb_node(child, visit->context, visit->depth);
}

static void visit_invalid_erb_statements(hb_array_T* statements, invalid_erb_context_T* context, size_t depth) {
  if (statements == NULL) { return; }

  for (size_t index = 0; index < hb_array_size(statements); index++) {
    visit_invalid_erb_node(hb_array_pointer_get(statements, index), context, depth);
  }
}

static void visit_invalid_erb_node(const AST_NODE_T* node, invalid_erb_context_T* context, size_t depth) {
  if (node == NULL) { return; }

  if (depth >= HERB_WALK_RECURSION_LIMIT) {
    detect_invalid_erb_structures_iteratively(node, context);
    return;
  }

  if (node->type == AST_HTML_ATTRIBUTE_NAME_NODE) { return; }

  if (node->type == AST_ERB_IF_NODE) {
    const AST_ERB_IF_NODE_T* if_node = (const AST_ERB_IF_NODE_T*) node;

    if (if_node->end_node == NULL) { check_erb_node_for_missing_end(node, context->allocator, context->options); }

    visit_invalid_erb_statements(if_node->statements, context, depth + 1);

    AST_NODE_T* subsequent = if_node->subsequent;

    while (subsequent != NULL) {
      check_erb_if_subsequent(subsequent, context);

      if (subsequent->type == AST_ERB_IF_NODE) {
        const AST_ERB_IF_NODE_T* elsif_node = (const AST_ERB_IF_NODE_T*) subsequent;

        visit_invalid_erb_statements(elsif_node->statements, context, depth + 1);
        subsequent = elsif_node->subsequent;
      } else if (subsequent->type == AST_ERB_ELSE_NODE) {
        visit_invalid_erb_statements(((const AST_ERB_ELSE_NODE_T*) subsequent)->statements, context, depth + 1);
        break;
      } else {
        break;
      }
    }

    return;
  }

  if (node->type == AST_ERB_CONTENT_NODE) { check_erb_content_node(node, context); }

  bool container = is_container_node(node);

  if (container) {
    if (is_loop_node(node)) { context->loop_depth++; }
    if (node->type == AST_ERB_BEGIN_NODE) { context->rescue_depth++; }
  }

  invalid_erb_visit_T visit = { .context = context, .depth = depth + 1 };
  herb_visit_each_child_node(node, visit_invalid_erb_child, &visit);

  if (container) { leave_node(node, context); }
}

void detect_invalid_erb_structures(const AST_NODE_T* root, invalid_erb_context_T* context) {
  visit_invalid_erb_node(root, context, 0);
}
