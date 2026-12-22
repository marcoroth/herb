#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_string.h"
#include "../include/location/position.h"
#include "../include/util/util.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdio.h>
#include <stdlib.h>

size_t ast_node_sizeof(void) {
  return sizeof(struct AST_NODE_STRUCT);
}

void ast_node_init(
  AST_NODE_T* node,
  const ast_node_type_T type,
  position_T start,
  position_T end,
  hb_array_T* errors,
  hb_allocator_T* allocator
) {
  if (!node) { return; }

  node->type = type;
  node->location.start = start;
  node->location.end = end;

  (void) allocator;

  if (errors == NULL) {
    node->errors = NULL;
  } else {
    node->errors = errors;
  }
}

AST_LITERAL_NODE_T* ast_literal_node_init_from_token(const token_T* token, hb_allocator_T* allocator) {
  AST_LITERAL_NODE_T* literal = hb_allocator_alloc(allocator, sizeof(AST_LITERAL_NODE_T));

  if (!literal) { return NULL; }

  ast_node_init(&literal->base, AST_LITERAL_NODE, token->location.start, token->location.end, NULL, allocator);

  literal->content = hb_string_copy(token->value, allocator);

  return literal;
}

ast_node_type_T ast_node_type(const AST_NODE_T* node) {
  return node->type;
}

void ast_node_set_start(AST_NODE_T* node, position_T position) {
  node->location.start = position;
}

void ast_node_set_end(AST_NODE_T* node, position_T position) {
  node->location.end = position;
}

void ast_node_set_start_from_token(AST_NODE_T* node, const token_T* token) {
  ast_node_set_start(node, token->location.start);
}

void ast_node_set_end_from_token(AST_NODE_T* node, const token_T* token) {
  ast_node_set_end(node, token->location.end);
}

void ast_node_set_positions_from_token(AST_NODE_T* node, const token_T* token) {
  ast_node_set_start_from_token(node, token);
  ast_node_set_end_from_token(node, token);
}

bool ast_node_is(const AST_NODE_T* node, const ast_node_type_T type) {
  return node->type == type;
}

typedef struct {
  size_t offset;
  AST_NODE_T* found_node;
} find_erb_at_offset_context_T;

static bool find_erb_at_offset_visitor(const AST_NODE_T* node, void* data) {
  find_erb_at_offset_context_T* context = (find_erb_at_offset_context_T*) data;

  if (node->type == AST_ERB_CONTENT_NODE) {
    const AST_ERB_CONTENT_NODE_T* erb_node = (const AST_ERB_CONTENT_NODE_T*) node;
    const token_T* first = erb_node->tag_opening;
    const token_T* last = erb_node->tag_closing ? erb_node->tag_closing : erb_node->content;

    if (first && last && context->offset >= first->range.from && context->offset <= last->range.to) {
      context->found_node = (AST_NODE_T*) node;
      return false;
    }
  }

  return true;
}

AST_NODE_T* find_erb_content_at_offset(AST_DOCUMENT_NODE_T* document, size_t offset) {
  find_erb_at_offset_context_T context = { .offset = offset, .found_node = NULL };

  herb_visit_node((AST_NODE_T*) document, find_erb_at_offset_visitor, &context);

  return context.found_node;
}
