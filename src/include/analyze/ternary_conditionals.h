#ifndef HERB_ANALYZE_TERNARY_CONDITIONALS_H
#define HERB_ANALYZE_TERNARY_CONDITIONALS_H

#include "../ast/ast_nodes.h"
#include "analyze.h"
#include "helpers.h"

bool ternary_drops_heredoc(
  const pm_if_node_t* if_node,
  const uint8_t* source,
  static_output_node_type_T static_node_type
);

AST_NODE_T* transform_ternary_expression(
  AST_ERB_CONTENT_NODE_T* erb_node,
  pm_if_node_t* if_node,
  static_output_node_type_T static_node_type,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator
);

bool transform_ternary_conditional_nodes(const AST_NODE_T* node, void* data);

#endif
