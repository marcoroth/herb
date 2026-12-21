#ifndef HERB_SOURCE_LENGTH_H
#define HERB_SOURCE_LENGTH_H

#include "../ast/ast_nodes.h"
#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../parser/parser.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define HERB_MAX_SOURCE_LENGTH ((size_t) UINT32_MAX)

static inline bool herb_source_length_supported(size_t length) {
  return length <= HERB_MAX_SOURCE_LENGTH;
}

hb_array_T* herb_lex_oversized_source(size_t length, hb_allocator_T* allocator);

AST_DOCUMENT_NODE_T* herb_parse_oversized_source(
  size_t length,
  const parser_options_T* options,
  hb_allocator_T* allocator
);

#endif
