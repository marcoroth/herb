#include "../include/analyze/attribute_values.h"
#include "../include/analyze/analyzed_ruby.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/token.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/prism/prism_walk.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <stddef.h>

static bool always_renders(const AST_NODE_T* node);

static bool any_always_renders(const hb_array_T* nodes) {
  for (size_t index = 0; index < hb_array_size(nodes); index++) {
    if (always_renders(hb_array_pointer_get(nodes, index))) { return true; }
  }

  return false;
}

static bool all_always_render(const hb_array_T* nodes) {
  for (size_t index = 0; index < hb_array_size(nodes); index++) {
    if (!always_renders(hb_array_pointer_get(nodes, index))) { return false; }
  }

  return true;
}

static bool begin_always_renders(const AST_ERB_BEGIN_NODE_T* node) {
  if (always_renders((const AST_NODE_T*) node->ensure_clause)) { return true; }
  if (!any_always_renders(node->statements) && !always_renders((const AST_NODE_T*) node->else_clause)) { return false; }

  const AST_ERB_RESCUE_NODE_T* rescue_clause = node->rescue_clause;

  while (rescue_clause != NULL) {
    if (!any_always_renders(rescue_clause->statements)) { return false; }

    rescue_clause = rescue_clause->subsequent;
  }

  return true;
}

static bool is_variable_write(const pm_node_t* node) {
  switch (node->type) {
    case PM_LOCAL_VARIABLE_WRITE_NODE:
    case PM_LOCAL_VARIABLE_AND_WRITE_NODE:
    case PM_LOCAL_VARIABLE_OR_WRITE_NODE:
    case PM_INSTANCE_VARIABLE_WRITE_NODE:
    case PM_INSTANCE_VARIABLE_AND_WRITE_NODE:
    case PM_INSTANCE_VARIABLE_OR_WRITE_NODE:
    case PM_CLASS_VARIABLE_WRITE_NODE:
    case PM_CLASS_VARIABLE_AND_WRITE_NODE:
    case PM_CLASS_VARIABLE_OR_WRITE_NODE:
    case PM_GLOBAL_VARIABLE_WRITE_NODE:
    case PM_GLOBAL_VARIABLE_AND_WRITE_NODE:
    case PM_GLOBAL_VARIABLE_OR_WRITE_NODE:
    case PM_CONSTANT_WRITE_NODE:
    case PM_CONSTANT_AND_WRITE_NODE:
    case PM_CONSTANT_OR_WRITE_NODE:
    case PM_MULTI_WRITE_NODE: return true;
    default: return false;
  }
}

static pm_visit_result_t stop_at_possible_output(const pm_node_t* node, void* data) {
  (void) data;

  switch (node->type) {
    case PM_CALL_NODE:
    case PM_CALL_AND_WRITE_NODE:
    case PM_CALL_OR_WRITE_NODE:
    case PM_CALL_OPERATOR_WRITE_NODE:
    case PM_INDEX_AND_WRITE_NODE:
    case PM_INDEX_OR_WRITE_NODE:
    case PM_INDEX_OPERATOR_WRITE_NODE:
    case PM_LOCAL_VARIABLE_OPERATOR_WRITE_NODE:
    case PM_INSTANCE_VARIABLE_OPERATOR_WRITE_NODE:
    case PM_CLASS_VARIABLE_OPERATOR_WRITE_NODE:
    case PM_GLOBAL_VARIABLE_OPERATOR_WRITE_NODE:
    case PM_CONSTANT_OPERATOR_WRITE_NODE:
    case PM_CONSTANT_PATH_OPERATOR_WRITE_NODE:
    case PM_SUPER_NODE:
    case PM_FORWARDING_SUPER_NODE:
    case PM_YIELD_NODE: return PM_VISIT_STOP;
    default: return PM_VISIT_DESCEND;
  }
}

static bool is_silent_assignment(const pm_node_t* node) {
  return is_variable_write(node) && herb_prism_walk(node, stop_at_possible_output, NULL);
}

static bool erb_content_always_renders(const AST_ERB_CONTENT_NODE_T* node) {
  const analyzed_ruby_T* analyzed = node->analyzed_ruby;

  if (!analyzed || !analyzed->valid || !analyzed->root || analyzed->root->type != PM_PROGRAM_NODE) { return true; }

  const pm_statements_node_t* statements = ((const pm_program_node_t*) analyzed->root)->statements;

  if (!statements) { return false; }

  for (size_t index = 0; index < statements->body.size; index++) {
    if (!is_silent_assignment(statements->body.nodes[index])) { return true; }
  }

  return false;
}

static bool always_renders(const AST_NODE_T* node) {
  if (node == NULL) { return false; }

  switch (node->type) {
    case AST_LITERAL_NODE: return !hb_string_is_blank(((const AST_LITERAL_NODE_T*) node)->content);
    case AST_HTML_TEXT_NODE: return !hb_string_is_blank(((const AST_HTML_TEXT_NODE_T*) node)->content);

    case AST_WHITESPACE_NODE:
    case AST_ERB_COMMENT_NODE:
    case AST_HERB_DIRECTIVE_NODE:
    case AST_ERB_WHILE_NODE:
    case AST_ERB_UNTIL_NODE:
    case AST_ERB_FOR_NODE:
    case AST_ERB_BLOCK_NODE:
    case AST_ERB_ITERATION_BLOCK_NODE: return false;

    case AST_ERB_IF_NODE: {
      const AST_ERB_IF_NODE_T* if_node = (const AST_ERB_IF_NODE_T*) node;

      return any_always_renders(if_node->statements) && always_renders(if_node->subsequent);
    }

    case AST_ERB_ELSE_NODE: return any_always_renders(((const AST_ERB_ELSE_NODE_T*) node)->statements);
    case AST_ERB_ENSURE_NODE: return any_always_renders(((const AST_ERB_ENSURE_NODE_T*) node)->statements);
    case AST_ERB_CONTENT_NODE: return erb_content_always_renders((const AST_ERB_CONTENT_NODE_T*) node);
    case AST_ERB_WHEN_NODE: return any_always_renders(((const AST_ERB_WHEN_NODE_T*) node)->statements);
    case AST_ERB_IN_NODE: return any_always_renders(((const AST_ERB_IN_NODE_T*) node)->statements);

    case AST_ERB_UNLESS_NODE: {
      const AST_ERB_UNLESS_NODE_T* unless_node = (const AST_ERB_UNLESS_NODE_T*) node;

      return any_always_renders(unless_node->statements)
          && always_renders((const AST_NODE_T*) unless_node->else_clause);
    }

    case AST_ERB_CASE_NODE: {
      const AST_ERB_CASE_NODE_T* case_node = (const AST_ERB_CASE_NODE_T*) node;

      return all_always_render(case_node->conditions) && always_renders((const AST_NODE_T*) case_node->else_clause);
    }

    case AST_ERB_CASE_MATCH_NODE: {
      const AST_ERB_CASE_MATCH_NODE_T* case_match_node = (const AST_ERB_CASE_MATCH_NODE_T*) node;

      return all_always_render(case_match_node->conditions)
          && (case_match_node->else_clause == NULL || always_renders((const AST_NODE_T*) case_match_node->else_clause));
    }

    case AST_ERB_BEGIN_NODE: return begin_always_renders((const AST_ERB_BEGIN_NODE_T*) node);

    default: return true;
  }
}

static const token_T* erb_tag_opening(const AST_NODE_T* node) {
  switch (node->type) {
    case AST_ERB_CONTENT_NODE: return ((const AST_ERB_CONTENT_NODE_T*) node)->tag_opening;
    case AST_ERB_BLOCK_NODE: return ((const AST_ERB_BLOCK_NODE_T*) node)->tag_opening;
    case AST_ERB_ITERATION_BLOCK_NODE: return ((const AST_ERB_ITERATION_BLOCK_NODE_T*) node)->tag_opening;
    case AST_ERB_RENDER_NODE: return ((const AST_ERB_RENDER_NODE_T*) node)->tag_opening;
    case AST_ERB_YIELD_NODE: return ((const AST_ERB_YIELD_NODE_T*) node)->tag_opening;
    case AST_ERB_IF_NODE: return ((const AST_ERB_IF_NODE_T*) node)->tag_opening;
    case AST_ERB_UNLESS_NODE: return ((const AST_ERB_UNLESS_NODE_T*) node)->tag_opening;
    case AST_ERB_CASE_NODE: return ((const AST_ERB_CASE_NODE_T*) node)->tag_opening;
    case AST_ERB_CASE_MATCH_NODE: return ((const AST_ERB_CASE_MATCH_NODE_T*) node)->tag_opening;
    case AST_ERB_BEGIN_NODE: return ((const AST_ERB_BEGIN_NODE_T*) node)->tag_opening;
    default: return NULL;
  }
}

static bool find_erb_output(const AST_NODE_T* node, void* data) {
  bool* found = (bool*) data;

  if (*found) { return false; }

  const token_T* opening = erb_tag_opening(node);

  if (opening && !hb_string_equals(opening->value, hb_string("<%"))
      && !hb_string_equals(opening->value, hb_string("<%-"))) {
    *found = true;
  }

  return !*found;
}

static bool is_unclosed(const AST_NODE_T* node) {
  switch (node->type) {
    case AST_ERB_IF_NODE: return ((const AST_ERB_IF_NODE_T*) node)->end_node == NULL;
    case AST_ERB_UNLESS_NODE: return ((const AST_ERB_UNLESS_NODE_T*) node)->end_node == NULL;
    case AST_ERB_CASE_NODE: return ((const AST_ERB_CASE_NODE_T*) node)->end_node == NULL;
    case AST_ERB_CASE_MATCH_NODE: return ((const AST_ERB_CASE_MATCH_NODE_T*) node)->end_node == NULL;
    case AST_ERB_WHILE_NODE: return ((const AST_ERB_WHILE_NODE_T*) node)->end_node == NULL;
    case AST_ERB_UNTIL_NODE: return ((const AST_ERB_UNTIL_NODE_T*) node)->end_node == NULL;
    case AST_ERB_FOR_NODE: return ((const AST_ERB_FOR_NODE_T*) node)->end_node == NULL;
    case AST_ERB_BLOCK_NODE: return ((const AST_ERB_BLOCK_NODE_T*) node)->end_node == NULL;
    case AST_ERB_ITERATION_BLOCK_NODE: return ((const AST_ERB_ITERATION_BLOCK_NODE_T*) node)->end_node == NULL;
    case AST_ERB_BEGIN_NODE: return ((const AST_ERB_BEGIN_NODE_T*) node)->end_node == NULL;
    default: return false;
  }
}

static bool any_unclosed(const hb_array_T* nodes) {
  for (size_t index = 0; index < hb_array_size(nodes); index++) {
    const AST_NODE_T* node = hb_array_pointer_get(nodes, index);

    if (node && is_unclosed(node)) { return true; }
  }

  return false;
}

static hb_string_T attribute_name_string(const AST_HTML_ATTRIBUTE_NAME_NODE_T* name) {
  const AST_NODE_T* first_child = name ? hb_array_pointer_get(name->children, 0) : NULL;

  if (first_child && first_child->type == AST_LITERAL_NODE) {
    return ((const AST_LITERAL_NODE_T*) first_child)->content;
  }

  return hb_string("unknown");
}

void check_possibly_empty_attribute_value(
  const AST_HTML_ATTRIBUTE_NODE_T* attribute,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  AST_HTML_ATTRIBUTE_VALUE_NODE_T* value = attribute->value;

  if (!value || value->quoted || hb_array_size(value->children) == 0) { return; }
  if (any_always_renders(value->children)) { return; }
  if (any_unclosed(value->children)) { return; }

  bool has_erb_output = false;
  herb_visit_child_nodes((const AST_NODE_T*) value, find_erb_output, &has_erb_output);

  if (has_erb_output) { return; }

  append_possibly_empty_attribute_value_error(
    attribute_name_string(attribute->name),
    value->base.location.start,
    value->base.location.end,
    allocator,
    &value->base.errors,
    options
  );
}
