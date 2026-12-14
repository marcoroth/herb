#include "../src/include/diff/herb_diff.h"
#include "../src/include/herb.h"
#include "../src/include/lib/hb_allocator.h"

#include <stddef.h>
#include <stdlib.h>
#include <string.h>

void harness(const char* source, size_t length) {
  size_t split = length / 2;

  char* old_source = malloc(split + 1);
  if (old_source == NULL) { return; }

  memcpy(old_source, source, split);
  old_source[split] = '\0';

  const char* new_source = source + split;

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.timeout_ms = 0;

  hb_allocator_T allocator = hb_allocator_with_malloc();
  AST_DOCUMENT_NODE_T* old_document = herb_parse(old_source, &options, &allocator);
  AST_DOCUMENT_NODE_T* new_document = herb_parse(new_source, &options, &allocator);

  hb_allocator_T diff_allocator;

  if (hb_allocator_init(&diff_allocator, HB_ALLOCATOR_ARENA)) {
    herb_diff_options_T diff_options = HERB_DEFAULT_DIFF_OPTIONS;
    diff_options.track_whitespace_changes = (length % 2) == 1;

    herb_diff(old_document, new_document, &diff_options, &diff_allocator);
    hb_allocator_destroy(&diff_allocator);
  }

  ast_node_free((AST_NODE_T*) old_document, &allocator);
  ast_node_free((AST_NODE_T*) new_document, &allocator);
  free(old_source);
}
