#include "include/herb.h"
#include "include/analyze/analyze.h"
#include "include/analyze/prism_annotate.h"
#include "include/errors.h"
#include "include/lexer/lexer.h"
#include "include/lexer/token.h"
#include "include/lib/hb_allocator.h"
#include "include/lib/hb_array.h"
#include "include/parser/parser.h"
#include "include/prism/prism_helpers.h"
#include "include/prism_version.h"
#include "include/util/source_length.h"
#include "include/version.h"
#include "include/visitor.h"

#include <prism.h>
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

hb_array_T* herb_lex_oversized_source(size_t length, hb_allocator_T* allocator) {
  hb_array_T* tokens = hb_array_pointer_new(2, allocator);

  if (!tokens) { return NULL; }

  lexer_T lexer = { 0 };
  lexer_init(&lexer, "", allocator);

  char buffer[128];
  snprintf(
    buffer,
    sizeof(buffer),
    "Source is %zu bytes, but Herb can lex at most %zu bytes.",
    length,
    HERB_MAX_SOURCE_LENGTH
  );

  size_t message_length = strlen(buffer);
  char* message = hb_allocator_strndup(allocator, buffer, message_length);
  token_T* error = token_init(hb_string_from_data(message, message_length), TOKEN_ERROR, &lexer);
  error->owns_value = true;

  hb_array_pointer_append(tokens, error);
  hb_array_pointer_append(tokens, lexer_next_token(&lexer));

  return tokens;
}

HERB_EXPORTED_FUNCTION hb_array_T* herb_lex_with_options(
  const char* source,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (!source) { source = ""; }

  size_t length = strlen(source);
  if (!herb_source_length_supported(length)) { return herb_lex_oversized_source(length, allocator); }

  lexer_T lexer = { 0 };
  lexer_init(&lexer, source, allocator);
  lexer_apply_erb_openers(&lexer, options);

  hb_array_T* tokens = hb_array_pointer_new(128, allocator);

  if (!tokens) { return NULL; }

  token_T* token = NULL;

  while ((token = lexer_next_token(&lexer))->type != TOKEN_EOF) {
    hb_array_pointer_append(tokens, token);
  }

  hb_array_pointer_append(tokens, token);

  return tokens;
}

HERB_EXPORTED_FUNCTION hb_array_T* herb_lex(const char* source, hb_allocator_T* allocator) {
  return herb_lex_with_options(source, NULL, allocator);
}

static bool herb_count_node_errors(const AST_NODE_T* node, void* data) {
  if (node == NULL) { return false; }

  if (node->errors != NULL) { *((uint32_t*) data) += (uint32_t) hb_array_size(node->errors); }

  return true;
}

static void cleanup_erb_tokens(void* erb_tokens) {
  hb_array_deinit(&((lexer_erb_tokens_T*) erb_tokens)->tokens);
}

AST_DOCUMENT_NODE_T* herb_parse_oversized_source(
  size_t length,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  AST_DOCUMENT_NODE_T* document = herb_parse("", options, allocator);

  if (!document) { return NULL; }

  append_source_too_large_error(
    length,
    HERB_MAX_SOURCE_LENGTH,
    document->base.location.start,
    document->base.location.end,
    allocator,
    &document->base.errors,
    options
  );

  return document;
}

static AST_DOCUMENT_NODE_T* herb_parse_document(
  const char* source,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (!source) { source = ""; }

  size_t length = strlen(source);
  if (!herb_source_length_supported(length)) { return herb_parse_oversized_source(length, options, allocator); }

  lexer_T lexer = { 0 };
  lexer_init(&lexer, source, allocator);
  parser_T parser = { 0 };

  parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;
  if (options != NULL) { parser_options = *options; }

  uint32_t error_count = 0;
  if (parser_options.error_count == NULL) { parser_options.error_count = &error_count; }

  parser_options_set_deadline(&parser_options);

  if (parser_options.start_line > 0) {
    lexer.current_line = parser_options.start_line;
    lexer.previous_line = parser_options.start_line;
  }

  if (parser_options.start_column > 0) {
    lexer.current_column = parser_options.start_column;
    lexer.previous_column = parser_options.start_column;
  }

  lexer_apply_erb_openers(&lexer, &parser_options);

  hb_allocator_T scratch_allocator = hb_allocator_with_malloc();
  lexer_erb_tokens_T erb_tokens = { 0 };
  hb_arena_cleanup_T erb_tokens_cleanup = { 0 };

  if (parser_options.analyze && hb_array_init(&erb_tokens.tokens, sizeof(token_T), 32, &scratch_allocator)) {
    lexer.erb_tokens = &erb_tokens;
    hb_allocator_register_cleanup(allocator, &erb_tokens_cleanup, cleanup_erb_tokens, &erb_tokens);
  }

  lexer_token_pool_T token_pool = { 0 };
  lexer.token_pool = &token_pool;

  herb_parser_init(&parser, &lexer, parser_options);

  AST_DOCUMENT_NODE_T* document = herb_parser_parse(&parser);

  herb_parser_deinit(&parser);
  token_pool_free(&token_pool, allocator);

  if (parser_options.analyze) {
    herb_analyze_parse_tree(document, source, lexer.erb_tokens, &parser_options, allocator);
  }

  if (lexer.erb_tokens) {
    hb_arena_cleanup_cancel(&erb_tokens_cleanup);
    cleanup_erb_tokens(&erb_tokens);
  }

  if (parser_options.error_count != NULL) {
    *parser_options.error_count = 0;
    herb_visit_node((AST_NODE_T*) document, herb_count_node_errors, parser_options.error_count);
  }

  if (parser_options.prism_nodes || parser_options.prism_program) {
    herb_annotate_prism_nodes(document, source, &parser_options, allocator);
  }

  if (parser_options_past_deadline(&parser_options)) {
    append_timeout_error(
      parser_options.timeout_ms,
      document->base.location.start,
      document->base.location.end,
      allocator,
      &document->base.errors,
      options
    );
  }

  return document;
}

static void herb_leave_parse(void* out_of_memory) {
  longjmp(*(jmp_buf*) out_of_memory, 1);
}

HERB_EXPORTED_FUNCTION AST_DOCUMENT_NODE_T* herb_parse(
  const char* source,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  jmp_buf out_of_memory;

  if (!hb_allocator_set_failure_handler(allocator, herb_leave_parse, &out_of_memory)) {
    return herb_parse_document(source, options, allocator);
  }

  if (setjmp(out_of_memory) != 0) {
    hb_allocator_clear_failure_handler(allocator);

    return NULL;
  }

  AST_DOCUMENT_NODE_T* document = herb_parse_document(source, options, allocator);
  hb_allocator_clear_failure_handler(allocator);

  return document;
}

HERB_EXPORTED_FUNCTION void herb_free_tokens(hb_array_T** tokens, hb_allocator_T* allocator) {
  if (!tokens || !*tokens) { return; }

  for (size_t i = 0; i < hb_array_size(*tokens); i++) {
    token_T* token = hb_array_pointer_get(*tokens, i);
    if (token) { token_free(token, allocator); }
  }

  hb_array_free(tokens);
}

HERB_EXPORTED_FUNCTION const char* herb_version(void) {
  return HERB_VERSION;
}

HERB_EXPORTED_FUNCTION const char* herb_prism_version(void) {
  return HERB_PRISM_VERSION;
}

HERB_EXPORTED_FUNCTION herb_ruby_parse_result_T* herb_parse_ruby(const char* source, size_t length) {
  if (!source) { return NULL; }

  herb_ruby_parse_result_T* result = malloc(sizeof(herb_ruby_parse_result_T));
  if (!result) { return NULL; }

  result->arena = pm_arena_new();
  result->options = pm_options_new();
  pm_options_line_set(result->options, 0);
  result->parser = herb_prism_parser_new_with_options(result->arena, (const uint8_t*) source, length, result->options);
  result->root = pm_parse(result->parser);

  return result;
}

HERB_EXPORTED_FUNCTION void herb_free_ruby_parse_result(herb_ruby_parse_result_T* result) {
  if (!result) { return; }

  pm_parser_free(result->parser);
  pm_arena_free(result->arena);
  pm_options_free(result->options);
  free(result);
}
