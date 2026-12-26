#ifndef HERB_ANALYZE_STRICT_LOCALS_H
#define HERB_ANALYZE_STRICT_LOCALS_H

#include "../ast/ast_nodes.h"
#include "../parser/parser_options.h"
#include "analyze.h"

#include <prism.h>
#include <stdbool.h>

bool transform_strict_locals_nodes(const AST_NODE_T* node, void* data);

void herb_prism_options_declare_strict_locals(
  pm_options_t* options,
  const AST_DOCUMENT_NODE_T* document,
  const char* source,
  const parser_options_T* parser_options
);

#endif
