#ifndef HERB_ANALYZE_INVALID_STRUCTURES_H
#define HERB_ANALYZE_INVALID_STRUCTURES_H

#include "../ast/ast_node.h"
#include "analyze.h"

#include <stdbool.h>

void detect_invalid_erb_structures(const AST_NODE_T* root, invalid_erb_context_T* context);

#endif
