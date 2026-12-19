#include "../include/analyze/analyze.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/location/position.h"
#include "../include/prism/prism_helpers.h"
#include "../include/util/util.h"

#include <prism.h>
#include <prism/internal/diagnostic.h>
#include <stdlib.h>
#include <string.h>

static bool document_has_anonymous_keyword_rest(AST_DOCUMENT_NODE_T* document) {
  if (!document || !document->children) { return false; }

  for (size_t index = 0; index < hb_array_size(document->children); index++) {
    AST_NODE_T* child = hb_array_pointer_get(document->children, index);
    if (!child || child->type != AST_ERB_STRICT_LOCALS_NODE) { continue; }

    AST_ERB_STRICT_LOCALS_NODE_T* strict_locals_node = (AST_ERB_STRICT_LOCALS_NODE_T*) child;
    if (!strict_locals_node->locals) { continue; }

    for (size_t local_index = 0; local_index < hb_array_size(strict_locals_node->locals); local_index++) {
      AST_RUBY_PARAMETER_NODE_T* local = hb_array_pointer_get(strict_locals_node->locals, local_index);
      if (local && string_equals(local->kind.data, "keyword_rest") && local->name == NULL) { return true; }
    }
  }

  return false;
}

static bool should_skip_forwarding_error(
  const pm_diagnostic_t* error,
  bool strict_locals_enabled,
  bool has_anonymous_keyword_rest
) {
  if (error->diag_id != PM_ERR_ARGUMENT_NO_FORWARDING_STAR_STAR) { return false; }

  if (!strict_locals_enabled) { return true; }

  return has_anonymous_keyword_rest;
}

static void parse_erb_content_errors(
  AST_NODE_T* erb_node,
  const char* source,
  const parser_options_T* parser_options,
  hb_allocator_T* allocator
) {
  if (!erb_node || erb_node->type != AST_ERB_CONTENT_NODE) { return; }
  AST_ERB_CONTENT_NODE_T* content_node = (AST_ERB_CONTENT_NODE_T*) erb_node;

  if (!content_node->content || hb_string_is_empty(content_node->content->value)) { return; }

  char* content = hb_string_to_c_string_using_malloc(content_node->content->value);
  if (!content) { return; }

  pm_arena_t* arena = pm_arena_new();
  pm_options_t* options = pm_options_new();
  pm_options_partial_script_set(options, true);
  herb_prism_options_set_ruby_version(options, parser_options);
  pm_parser_t* parser = herb_prism_parser_new_with_options(arena, (const uint8_t*) content, strlen(content), options);

  pm_parse(parser);

  const pm_diagnostic_t* error = pm_parser_errors_first(parser);

  if (error != NULL) {
    RUBY_PARSE_ERROR_T* parse_error = ruby_parse_error_from_prism_error_with_positions(
      error,
      erb_node->location.start,
      erb_node->location.end,
      allocator
    );

    hb_array_pointer_append_lazy(&erb_node->errors, parse_error, allocator);
  }

  pm_parser_free(parser);
  pm_arena_free(arena);
  pm_options_free(options);
  free(content);
}

typedef struct {
  uint32_t* newline_offsets;
  size_t count;
  bool failed;
} newline_index_T;

static newline_index_T newline_index_init(const char* source, size_t length) {
  newline_index_T index = { .newline_offsets = NULL, .count = 0, .failed = false };
  size_t count = 0;

  for (size_t offset = 0; offset < length; offset++) {
    if (is_newline(source[offset])) { count++; }
  }

  if (count == 0) { return index; }

  if (count > SIZE_MAX / sizeof(uint32_t)) {
    index.failed = true;
    return index;
  }

  index.newline_offsets = malloc(count * sizeof(uint32_t));
  if (!index.newline_offsets) {
    index.failed = true;
    return index;
  }

  for (size_t offset = 0; offset < length; offset++) {
    if (is_newline(source[offset])) { index.newline_offsets[index.count++] = (uint32_t) offset; }
  }

  return index;
}

static position_T newline_index_position(const newline_index_T* index, const char* source, size_t offset) {
  if (index->failed) { return position_from_source_with_offset(source, offset); }

  size_t low = 0;
  size_t high = index->count;

  while (low < high) {
    size_t middle = low + (high - low) / 2;

    if (index->newline_offsets[middle] < offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  if (low == 0) { return (position_T) { .line = 1, .column = (uint32_t) offset }; }

  return (position_T) { .line = (uint32_t) low + 1,
                        .column = (uint32_t) (offset - index->newline_offsets[low - 1] - 1) };
}

void herb_analyze_parse_errors(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const extracted_ruby_T* extracted_ruby,
  const parser_options_T* parser_options,
  hb_allocator_T* allocator
) {
  if (!extracted_ruby || !extracted_ruby->parser) { return; }

  const char* extracted_source = extracted_ruby->buffer.value;
  size_t extracted_length = extracted_ruby->buffer.length;
  size_t source_length = strlen(source);

  bool strict_locals_enabled = parser_options && parser_options->strict_locals;
  bool has_anonymous_keyword_rest = strict_locals_enabled && document_has_anonymous_keyword_rest(document);

  newline_index_T newline_index = { .newline_offsets = NULL, .count = 0, .failed = false };
  bool newline_index_built = false;

  for (const pm_diagnostic_t* error = pm_parser_errors_first(extracted_ruby->parser); error != NULL;
       error = pm_diagnostic_next(error)) {
    if (should_skip_forwarding_error(error, strict_locals_enabled, has_anonymous_keyword_rest)) { continue; }

    size_t error_offset = error->location.start;

    if (strstr(pm_diagnostic_message(error), "unexpected ';'") != NULL) {
      if (error_offset < extracted_length && extracted_source[error_offset] == ';') {
        if (error_offset >= source_length || source[error_offset] != ';') {
          AST_NODE_T* erb_node = find_erb_content_at_offset(document, source, error_offset);

          if (erb_node) { parse_erb_content_errors(erb_node, source, parser_options, allocator); }

          continue;
        }
      }
    }

    if (!newline_index_built) {
      newline_index = newline_index_init(source, source_length);
      newline_index_built = true;
    }

    pm_location_t location = pm_diagnostic_location(error);
    position_T start = newline_index_position(&newline_index, source, location.start);
    position_T end = newline_index_position(&newline_index, source, herb_prism_location_end(location));

    RUBY_PARSE_ERROR_T* parse_error = ruby_parse_error_from_prism_error_with_positions(error, start, end, allocator);
    hb_array_pointer_append_lazy(&document->base.errors, parse_error, allocator);
  }

  free(newline_index.newline_offsets);
}
