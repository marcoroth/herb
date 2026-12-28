#include "../include/prism/ruby_parser.h"
#include "../include/prism/prism_helpers.h"

#include <prism.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static pm_visit_result_t herb_prism_visit(const pm_node_t* node, void* data) {
  const size_t* indent = (size_t*) data;

  for (size_t i = 0; i < *indent * 2; i++) {
    putc(' ', stdout);
  }

  printf("%s\n", pm_node_type(node->type));

  size_t next_indent = *indent + 1;
  size_t* next_data = &next_indent;
  pm_visit_child_nodes(node, herb_prism_visit, next_data);

  return PM_VISIT_SKIP;
}

void herb_parse_ruby_to_stdout(char* source) {
  size_t length = strlen(source);

  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser = herb_prism_parser_new_with_options(arena, (const uint8_t*) source, length, NULL);

  pm_buffer_t* buffer = pm_buffer_new();

  size_t indent = 0;
  pm_node_t* root = pm_parse(parser);
  size_t* data = &indent;

  const char* root_type = pm_node_type(root->type);
  printf("Root Type: %s\n", root_type);

  pm_visit_node(root, herb_prism_visit, data);

#ifndef PRISM_EXCLUDE_PRETTYPRINT
  pm_prettyprint(buffer, parser, root);
  printf("%.*s\n", (int) pm_buffer_length(buffer), pm_buffer_value(buffer));
#endif

  pm_buffer_free(buffer);
  pm_parser_free(parser);
  pm_arena_free(arena);
}

static const char* const RUBY_FRAGMENT_PREFIXES[] = {
  "", "", "if __herb__\n", "if __herb__\n", "begin\n", "case __herb__\n"
};

static const char* const RUBY_FRAGMENT_SUFFIXES[] = { "", "\nend", "", "\nend", "\nend", "\nend" };

static bool ruby_source_parses(const char* source, size_t length) {
  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser = herb_prism_parser_new_with_options(arena, (const uint8_t*) source, length, NULL);

  pm_parse(parser);
  bool parses = (pm_parser_errors_size(parser) == 0);

  pm_parser_free(parser);
  pm_arena_free(arena);

  return parses;
}

bool herb_ruby_fragment_is_parseable(hb_string_T source) {
  if (source.data == NULL) { return false; }

  for (size_t index = 0; index < sizeof(RUBY_FRAGMENT_PREFIXES) / sizeof(RUBY_FRAGMENT_PREFIXES[0]); index++) {
    const char* prefix = RUBY_FRAGMENT_PREFIXES[index];
    const char* suffix = RUBY_FRAGMENT_SUFFIXES[index];

    size_t prefix_length = strlen(prefix);
    size_t suffix_length = strlen(suffix);
    size_t length = prefix_length + source.length + suffix_length;

    char* wrapped = malloc(length + 1);
    if (wrapped == NULL) { return false; }

    memcpy(wrapped, prefix, prefix_length);
    memcpy(wrapped + prefix_length, source.data, source.length);
    memcpy(wrapped + prefix_length + source.length, suffix, suffix_length);
    wrapped[length] = '\0';

    bool parses = ruby_source_parses(wrapped, length);

    free(wrapped);

    if (parses) { return true; }
  }

  return false;
}
