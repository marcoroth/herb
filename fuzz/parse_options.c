#include "../src/include/ast/ast_pretty_print.h"
#include "../src/include/herb.h"
#include "../src/include/lib/hb_allocator.h"
#include "../src/include/lib/hb_buffer.h"
#include "../src/include/lib/hb_string.h"

#include <stddef.h>
#include <stdint.h>

static bool flag(uint16_t flags, unsigned int bit) {
  return (flags & (1u << bit)) != 0;
}

void harness(const char* source, size_t length) {
  if (length < 2) { return; }

  uint16_t flags = (uint16_t) ((uint8_t) source[0] | ((uint8_t) source[1] << 8));
  hb_string_T erb_openers[] = { hb_string("graphql"), hb_string("sql") };

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.timeout_ms = 0;
  options.action_view_helpers = flag(flags, 0);
  options.analyze = flag(flags, 1);
  options.dot_notation_tags = flag(flags, 2);
  options.herb_directives = flag(flags, 3);
  options.strict_directives = options.herb_directives;
  options.html = flag(flags, 4);
  options.iteration_nodes = flag(flags, 5);
  options.prism_nodes = flag(flags, 6);
  options.prism_nodes_deep = flag(flags, 7);
  options.prism_program = flag(flags, 8);
  options.render_nodes = flag(flags, 9);
  options.strict = flag(flags, 10);
  options.strict_locals = flag(flags, 11);
  options.track_locations = flag(flags, 12);
  options.track_whitespace = flag(flags, 13);
  options.transform_conditionals = flag(flags, 14);

  if (flag(flags, 15)) {
    options.erb_openers = erb_openers;
    options.erb_opener_count = sizeof(erb_openers) / sizeof(erb_openers[0]);
  }

  hb_allocator_T allocator = hb_allocator_with_malloc();
  AST_DOCUMENT_NODE_T* document = herb_parse(source + 2, &options, &allocator);

#ifndef HERB_EXCLUDE_PRETTYPRINT
  hb_buffer_T output;

  if (hb_buffer_init(&output, 4096, &allocator)) {
    ast_pretty_print_node((AST_NODE_T*) document, 0, 0, &output);
    hb_buffer_free(&output);
  }
#endif

  ast_node_free((AST_NODE_T*) document, &allocator);
}
