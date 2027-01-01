#include "../src/include/herb.h"
#include "../src/include/lib/hb_allocator.h"

#include <stddef.h>

void harness(const char* source, size_t length) {
  (void) length;

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.timeout_ms = 0;

  hb_allocator_T allocator = hb_allocator_with_malloc();
  AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);

  ast_node_free((AST_NODE_T*) document, &allocator);
}
