#define _POSIX_C_SOURCE 199309L // Enables `clock_gettime()`

#include "include/ast/ast_node.h"
#include "include/ast/ast_nodes.h"

#ifndef HERB_EXCLUDE_PRETTYPRINT
#  include "include/ast/ast_pretty_print.h"
#endif

#include "include/extract.h"
#include "include/herb.h"
#include "include/lexer/lex_helpers.h"
#include "include/lib/hb_allocator.h"
#include "include/lib/hb_arena.h"
#include "include/lib/hb_arena_debug.h"
#include "include/lib/hb_buffer.h"
#include "include/lib/string.h"
#include "include/macros.h"
#include "include/prism/ruby_parser.h"
#include "include/util/io.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

void print_time_diff(const struct timespec start, const struct timespec end, const char* verb) {
  const double seconds = (double) end.tv_sec - (double) start.tv_sec;
  const double nanoseconds = (double) end.tv_nsec - (double) start.tv_nsec;
  const double total_ns = seconds * 1e9 + nanoseconds;

  const double us = total_ns / 1e3;
  const double ms = total_ns / 1e6;
  const double s = total_ns / 1e9;

  printf("Finished");
  printf(" %s ", verb);
  printf("in:\n\n");

  printf("  %8.0f µs\n", us);
  printf("  %8.3f ms\n", ms);
  printf("  %8.6f  s\n\n", s);
}

int main(const int argc, char* argv[]) {
  if (argc < 2) {
    puts("./herb [command] [options]\n");

    puts("Herb 🌿 A modern templating language for the HTML+ERB you already have.\n");

    puts("./herb lex [file]      -  Lex a file");
    puts("./herb parse [file]    -  Parse a file");
    puts("./herb ruby [file]     -  Extract Ruby from a file");
    puts("./herb html [file]     -  Extract HTML from a file");
    puts("./herb prism [file]    -  Extract Ruby from a file and parse the Ruby source with Prism");

    return EXIT_FAILURE;
  }

  if (argc < 3) {
    puts("Please specify input file.");
    return EXIT_FAILURE;
  }

  hb_allocator_T malloc_allocator = hb_allocator_with_malloc();
  char* source = herb_read_file(argv[2], &malloc_allocator);

  hb_allocator_T allocator;
  if (!hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA)) {
    fprintf(stderr, "Failed to initialize allocator\n");
    hb_allocator_dealloc(&malloc_allocator, source);
    return EXIT_FAILURE;
  }

  hb_buffer_T output;
  if (!hb_buffer_init(&output, 4096, &allocator)) { return 1; }

  struct timespec start, end;
  clock_gettime(CLOCK_MONOTONIC, &start);

  int silent = 0;
  if (argc > 3 && string_equals(argv[3], "--silent")) { silent = 1; }

  if (string_equals(argv[1], "lex")) {
    herb_lex_to_buffer(source, &output, &allocator);
    clock_gettime(CLOCK_MONOTONIC, &end);

    if (!silent) { hb_arena_print_stats((hb_arena_T*) allocator.context); }

    puts(output.value);
    print_time_diff(start, end, "lexing");

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
    hb_allocator_dealloc(&malloc_allocator, source);

    return EXIT_SUCCESS;
  }

  if (string_equals(argv[1], "parse")) {
    AST_DOCUMENT_NODE_T* root = herb_parse(source, NULL, &allocator);

    if (!root) {
      fprintf(stderr, "Error: Ran out of memory while parsing.\n");

      hb_buffer_free(&output);
      hb_allocator_destroy(&allocator);
      hb_allocator_dealloc(&malloc_allocator, source);

      return EXIT_FAILURE;
    }

    clock_gettime(CLOCK_MONOTONIC, &end);

    if (!silent) {
      hb_arena_print_stats((hb_arena_T*) allocator.context);

#ifndef HERB_EXCLUDE_PRETTYPRINT
      ast_pretty_print_node((AST_NODE_T*) root, 0, 0, &output);
      puts(output.value);
#endif

      print_time_diff(start, end, "parsing");
    }

    ast_node_free((AST_NODE_T*) root, &allocator);

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
    hb_allocator_dealloc(&malloc_allocator, source);

    return EXIT_SUCCESS;
  }

  if (string_equals(argv[1], "ruby")) {
    bool extracted = herb_extract_ruby_to_buffer(source, &output, &allocator);
    clock_gettime(CLOCK_MONOTONIC, &end);

    if (!extracted) {
      fprintf(stderr, "Source is too large to extract Ruby from.\n");

      hb_buffer_free(&output);
      hb_allocator_destroy(&allocator);
      hb_allocator_dealloc(&malloc_allocator, source);

      return EXIT_FAILURE;
    }

    puts(output.value);
    print_time_diff(start, end, "extracting Ruby");

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
    hb_allocator_dealloc(&malloc_allocator, source);

    return EXIT_SUCCESS;
  }

  if (string_equals(argv[1], "html")) {
    bool extracted = herb_extract_html_to_buffer(source, &output, &allocator);
    clock_gettime(CLOCK_MONOTONIC, &end);

    if (!extracted) {
      fprintf(stderr, "Source is too large to extract HTML from.\n");

      hb_buffer_free(&output);
      hb_allocator_destroy(&allocator);
      hb_allocator_dealloc(&malloc_allocator, source);

      return EXIT_FAILURE;
    }

    puts(output.value);
    print_time_diff(start, end, "extracting HTML");

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
    hb_allocator_dealloc(&malloc_allocator, source);

    return EXIT_SUCCESS;
  }

  if (string_equals(argv[1], "prism")) {
    printf("HTML+ERB File: \n%s\n", source);

    char* ruby_source = herb_extract(source, HERB_EXTRACT_LANGUAGE_RUBY, &allocator);

    if (!ruby_source) {
      fprintf(stderr, "Source is too large to extract Ruby from.\n");

      hb_buffer_free(&output);
      hb_allocator_destroy(&allocator);
      hb_allocator_dealloc(&malloc_allocator, source);

      return EXIT_FAILURE;
    }

    printf("Extracted Ruby: \n%s\n", ruby_source);

    herb_parse_ruby_to_stdout(ruby_source);

    hb_allocator_dealloc(&allocator, ruby_source);
    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
    hb_allocator_dealloc(&malloc_allocator, source);

    return EXIT_SUCCESS;
  }

  printf("Unknown Command: %s\n", argv[1]);
  return EXIT_FAILURE;
}
