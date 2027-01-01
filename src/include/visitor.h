#ifndef HERB_VISITOR_H
#define HERB_VISITOR_H

#include "ast/ast_node.h"
#include "ast/ast_nodes.h"
#include "lib/hb_array.h"

typedef void (*herb_each_child_node_T)(
  const AST_NODE_T* node,
  void (*callback)(const AST_NODE_T* child, void* data),
  void* data
);

void herb_visit_node(const AST_NODE_T* node, bool (*visitor)(const AST_NODE_T*, void*), void* data);
void herb_visit_child_nodes(const AST_NODE_T* node, bool (*visitor)(const AST_NODE_T* node, void* data), void* data);
void herb_visit_each_child_node(
  const AST_NODE_T* node,
  void (*callback)(const AST_NODE_T* child, void* data),
  void* data
);
void herb_visit_each_child_node_with_borrowed(
  const AST_NODE_T* node,
  void (*callback)(const AST_NODE_T* child, void* data),
  void* data
);
void herb_visit_each_child_node_in_reverse(
  const AST_NODE_T* node,
  void (*callback)(const AST_NODE_T* child, void* data),
  void* data
);
void herb_walk_node(
  const AST_NODE_T* node,
  bool (*enter)(const AST_NODE_T* node, void* data),
  void (*leave)(const AST_NODE_T* node, void* data),
  void* data
);
void herb_walk_node_with_children(
  const AST_NODE_T* node,
  herb_each_child_node_T each_child,
  bool (*enter)(const AST_NODE_T* node, void* data),
  void (*leave)(const AST_NODE_T* node, void* data),
  void* data
);

#endif
