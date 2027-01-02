#include "../include/analyze/invalid_structures.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/analyze/attribute_values.h"
#include "../include/analyze/helpers.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/visitor.h"

#include <stdbool.h>
#include <stddef.h>

bool detect_invalid_erb_structures(const AST_NODE_T* node, void* data) {
  invalid_erb_context_T* context = (invalid_erb_context_T*) data;

  if (node->type == AST_HTML_ATTRIBUTE_NAME_NODE) { return false; }

  if (node->type == AST_HTML_ATTRIBUTE_NODE) {
    check_possibly_empty_attribute_value((const AST_HTML_ATTRIBUTE_NODE_T*) node, context->options, context->allocator);
  }

  bool is_begin_node = (node->type == AST_ERB_BEGIN_NODE);
  bool is_loop_node =
    (node->type == AST_ERB_WHILE_NODE || node->type == AST_ERB_UNTIL_NODE || node->type == AST_ERB_FOR_NODE
     || node->type == AST_ERB_BLOCK_NODE || node->type == AST_ERB_ITERATION_BLOCK_NODE);

  if (is_loop_node) { context->loop_depth++; }
  if (is_begin_node) { context->rescue_depth++; }

  if (node->type == AST_ERB_CONTENT_NODE) {
    const AST_ERB_CONTENT_NODE_T* content_node = (const AST_ERB_CONTENT_NODE_T*) node;

    if (content_node->parsed && !content_node->valid && content_node->analyzed_ruby != NULL) {
      analyzed_ruby_T* analyzed = content_node->analyzed_ruby;

      // =begin
      if (has_error_message(analyzed, "embedded document meets end of file")) {
        if (is_loop_node) { context->loop_depth--; }
        if (is_begin_node) { context->rescue_depth--; }

        return true;
      }

      // =end
      if (has_error_message(analyzed, "unexpected '=', ignoring it")
          && has_error_message(analyzed, "unexpected 'end', ignoring it")) {
        if (is_loop_node) { context->loop_depth--; }
        if (is_begin_node) { context->rescue_depth--; }

        return true;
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

          if (is_loop_node) { context->loop_depth--; }
          if (is_begin_node) { context->rescue_depth--; }

          return true;
        }
      }

      if (context->rescue_depth == 0) {
        if (has_error_message(analyzed, "Invalid retry without rescue")) { keyword = hb_string("`<% retry %>`"); }
      } else {
        if (has_error_message(analyzed, "Invalid retry without rescue")) {
          if (is_loop_node) { context->loop_depth--; }
          if (is_begin_node) { context->rescue_depth--; }

          return true;
        }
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

  if (node->type == AST_ERB_IF_NODE) {
    const AST_ERB_IF_NODE_T* if_node = (const AST_ERB_IF_NODE_T*) node;

    if (if_node->end_node == NULL) { check_erb_node_for_missing_end(node, context->allocator, context->options); }

    if (if_node->statements != NULL) {
      for (size_t i = 0; i < hb_array_size(if_node->statements); i++) {
        AST_NODE_T* statement = (AST_NODE_T*) hb_array_pointer_get(if_node->statements, i);

        if (statement != NULL) { herb_visit_node(statement, detect_invalid_erb_structures, context); }
      }
    }

    AST_NODE_T* subsequent = if_node->subsequent;

    while (subsequent != NULL) {
      if (subsequent->type == AST_ERB_CONTENT_NODE) {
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

      if (subsequent->type == AST_ERB_IF_NODE) {
        const AST_ERB_IF_NODE_T* elsif_node = (const AST_ERB_IF_NODE_T*) subsequent;

        if (elsif_node->statements != NULL) {
          for (size_t i = 0; i < hb_array_size(elsif_node->statements); i++) {
            AST_NODE_T* statement = (AST_NODE_T*) hb_array_pointer_get(elsif_node->statements, i);

            if (statement != NULL) { herb_visit_node(statement, detect_invalid_erb_structures, context); }
          }
        }

        subsequent = elsif_node->subsequent;
      } else if (subsequent->type == AST_ERB_ELSE_NODE) {
        const AST_ERB_ELSE_NODE_T* else_node = (const AST_ERB_ELSE_NODE_T*) subsequent;

        if (else_node->statements != NULL) {
          for (size_t i = 0; i < hb_array_size(else_node->statements); i++) {
            AST_NODE_T* statement = (AST_NODE_T*) hb_array_pointer_get(else_node->statements, i);

            if (statement != NULL) { herb_visit_node(statement, detect_invalid_erb_structures, context); }
          }
        }

        break;
      } else {
        break;
      }
    }
  }

  if (node->type == AST_ERB_UNLESS_NODE || node->type == AST_ERB_WHILE_NODE || node->type == AST_ERB_UNTIL_NODE
      || node->type == AST_ERB_FOR_NODE || node->type == AST_ERB_CASE_NODE || node->type == AST_ERB_CASE_MATCH_NODE
      || node->type == AST_ERB_BEGIN_NODE || node->type == AST_ERB_BLOCK_NODE
      || node->type == AST_ERB_ITERATION_BLOCK_NODE || node->type == AST_ERB_ELSE_NODE) {
    herb_visit_child_nodes(node, detect_invalid_erb_structures, context);
  }

  if (node->type == AST_ERB_UNLESS_NODE || node->type == AST_ERB_WHILE_NODE || node->type == AST_ERB_UNTIL_NODE
      || node->type == AST_ERB_FOR_NODE || node->type == AST_ERB_CASE_NODE || node->type == AST_ERB_CASE_MATCH_NODE
      || node->type == AST_ERB_BEGIN_NODE || node->type == AST_ERB_BLOCK_NODE
      || node->type == AST_ERB_ITERATION_BLOCK_NODE || node->type == AST_ERB_ELSE_NODE) {
    check_erb_node_for_missing_end(node, context->allocator, context->options);

    if (is_loop_node) { context->loop_depth--; }
    if (is_begin_node) { context->rescue_depth--; }

    return false;
  }

  if (node->type == AST_ERB_IF_NODE) {
    if (is_loop_node) { context->loop_depth--; }
    if (is_begin_node) { context->rescue_depth--; }

    return false;
  }

  bool result = true;

  if (is_loop_node) { context->loop_depth--; }
  if (is_begin_node) { context->rescue_depth--; }

  return result;
}
