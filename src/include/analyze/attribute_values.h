#ifndef HERB_ANALYZE_ATTRIBUTE_VALUES_H
#define HERB_ANALYZE_ATTRIBUTE_VALUES_H

#include "../ast/ast_nodes.h"
#include "../lib/hb_allocator.h"
#include "../parser/parser_options.h"

void check_possibly_empty_attribute_value(
  const AST_HTML_ATTRIBUTE_NODE_T* attribute,
  const parser_options_T* options,
  hb_allocator_T* allocator
);

#endif
