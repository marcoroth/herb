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
#include "../include/visitor.h"

#include <stdbool.h>
#include <stddef.h>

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

static void push_frame(hb_array_T* stack, const AST_NODE_T* node, bool leaving) {
  invalid_erb_frame_T frame = { .node = node, .leaving = leaving };
  hb_array_push(stack, &frame);
}

static void reverse_frames(hb_array_T* stack, size_t first) {
  for (size_t left = first, right = hb_array_size(stack); left + 1 < right; left++, right--) {
    invalid_erb_frame_T swap = *(invalid_erb_frame_T*) hb_array_get(stack, left);
    hb_array_set(stack, left, hb_array_get(stack, right - 1));
    hb_array_set(stack, right - 1, &swap);
  }
}

static void push_child_frame(const AST_NODE_T* child, void* data) {
  push_frame((hb_array_T*) data, child, false);
}

static void push_statement_frames(hb_array_T* stack, hb_array_T* statements) {
  if (statements == NULL) { return; }

  for (size_t index = 0; index < hb_array_size(statements); index++) {
    AST_NODE_T* statement = (AST_NODE_T*) hb_array_pointer_get(statements, index);

    if (statement != NULL) { push_frame(stack, statement, false); }
  }
}

static void push_if_statement_frames(
  hb_array_T* stack,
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

static void enter_node(hb_array_T* stack, const AST_NODE_T* node, invalid_erb_context_T* context) {
  if (node->type == AST_HTML_ATTRIBUTE_NAME_NODE) { return; }

  size_t first = hb_array_size(stack);

  if (node->type == AST_ERB_IF_NODE) {
    const AST_ERB_IF_NODE_T* if_node = (const AST_ERB_IF_NODE_T*) node;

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
    first = hb_array_size(stack);
  }

  herb_visit_each_child_node(node, push_child_frame, stack);
  reverse_frames(stack, first);
}

static void leave_node(const AST_NODE_T* node, invalid_erb_context_T* context) {
  check_erb_node_for_missing_end(node, context->allocator, context->options);

  if (is_loop_node(node)) { context->loop_depth--; }
  if (node->type == AST_ERB_BEGIN_NODE) { context->rescue_depth--; }
}

void detect_invalid_erb_structures(const AST_NODE_T* root, invalid_erb_context_T* context) {
  if (root == NULL) { return; }

  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_array_T stack;

  if (!hb_array_init(&stack, sizeof(invalid_erb_frame_T), 64, &allocator)) { return; }

  push_frame(&stack, root, false);

  invalid_erb_frame_T frame;

  while (hb_array_pop(&stack, &frame)) {
    if (frame.leaving) {
      leave_node(frame.node, context);
    } else if (frame.node != NULL) {
      enter_node(&stack, frame.node, context);
    }
  }

  hb_array_deinit(&stack);
}
