#include "../include/analyze/analyze.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/location/source_offsets.h"
#include "../include/prism/prism_helpers.h"
#include "../include/prism/prism_walk.h"

#include <ctype.h>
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

typedef struct {
  const char* content;
  size_t before;
  pm_location_t location;
  bool found;
} missing_node_search_context_T;

static bool only_whitespace_between(const char* content, size_t from, size_t to) {
  for (size_t index = from; index < to; index++) {
    if (!isspace((unsigned char) content[index])) { return false; }
  }

  return true;
}

static pm_visit_result_t search_missing_node_before(const pm_node_t* node, void* data) {
  missing_node_search_context_T* context = (missing_node_search_context_T*) data;

  if (node->type == PM_ERROR_RECOVERY_NODE && ((const pm_error_recovery_node_t*) node)->unexpected == NULL) {
    size_t node_end = herb_prism_location_end(node->location);

    if (node_end <= context->before && only_whitespace_between(context->content, node_end, context->before)
        && (!context->found || node_end > herb_prism_location_end(context->location))) {
      context->location = node->location;
      context->found = true;
    }
  }

  return PM_VISIT_DESCEND;
}

static void parse_erb_content_errors(
  AST_NODE_T* erb_node,
  const source_offsets_T* source_offsets,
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

  pm_node_t* root = pm_parse(parser);

  const pm_diagnostic_t* error = pm_parser_errors_first(parser);

  if (error != NULL) {
    size_t content_start = content_node->content->range.from;
    size_t content_length = strlen(content);
    size_t error_start = error->location.start;
    size_t error_end = herb_prism_location_end(error->location);

    if (error_start <= content_length && only_whitespace_between(content, error_start, content_length)) {
      missing_node_search_context_T context = { .content = content, .before = error_start, .found = false };
      herb_prism_walk(root, search_missing_node_before, &context);

      if (context.found) {
        error_start = context.location.start;
        error_end = herb_prism_location_end(context.location);
      } else {
        error_start = content_length;
        error_end = content_length;
      }
    }

    size_t from = content_start + error_start;
    size_t to = content_start + (error_end > content_length ? content_length : error_end);

    if (error_start >= content_length && content_node->tag_closing) {
      from = content_node->tag_closing->range.from;
      to = content_node->tag_closing->range.to;
    }

    position_T start = erb_node->location.start;
    position_T end = erb_node->location.end;

    if (source_offsets) {
      start = source_offsets_position_at(source_offsets, from);
      end = source_offsets_position_at(source_offsets, to);
    }

    RUBY_PARSE_ERROR_T* parse_error = ruby_parse_error_from_prism_error_with_positions(error, start, end, allocator);

    hb_array_pointer_append_lazy(&erb_node->errors, parse_error, allocator);
  }

  pm_parser_free(parser);
  pm_arena_free(arena);
  pm_options_free(options);
  free(content);
}

static bool contains_node(const hb_array_T* nodes, const AST_NODE_T* node) {
  for (size_t index = 0; index < hb_array_size(nodes); index++) {
    if (hb_array_pointer_get(nodes, index) == node) { return true; }
  }

  return false;
}

void herb_analyze_parse_errors(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const extracted_ruby_T* extracted_ruby,
  const source_offsets_T* source_offsets,
  const parser_options_T* parser_options,
  hb_allocator_T* allocator
) {
  if (!extracted_ruby || !extracted_ruby->parser) { return; }

  const char* extracted_source = extracted_ruby->buffer.value;
  size_t extracted_length = extracted_ruby->buffer.length;
  size_t source_length = strlen(source);

  bool strict_locals_enabled = parser_options && parser_options->strict_locals;
  bool has_anonymous_keyword_rest = strict_locals_enabled && document_has_anonymous_keyword_rest(document);

  hb_allocator_T scratch_allocator = hb_allocator_with_malloc();
  hb_array_T* reparsed_nodes = hb_array_pointer_new(0, &scratch_allocator);

  for (const pm_diagnostic_t* error = pm_parser_errors_first(extracted_ruby->parser); error != NULL;
       error = pm_diagnostic_next(error)) {
    if (should_skip_forwarding_error(error, strict_locals_enabled, has_anonymous_keyword_rest)) { continue; }

    size_t error_offset = error->location.start;

    if (strstr(pm_diagnostic_message(error), "unexpected ';'") != NULL) {
      if (error_offset < extracted_length && extracted_source[error_offset] == ';') {
        if (error_offset >= source_length || source[error_offset] != ';') {
          AST_NODE_T* erb_node = find_erb_content_at_offset(document, error_offset);

          if (erb_node && !contains_node(reparsed_nodes, erb_node)) {
            if (reparsed_nodes) { hb_array_pointer_append(reparsed_nodes, erb_node); }
            parse_erb_content_errors(erb_node, source_offsets, parser_options, allocator);
          }

          continue;
        }
      }
    }

    RUBY_PARSE_ERROR_T* parse_error = NULL;

    if (source_offsets) {
      pm_location_t location = pm_diagnostic_location(error);
      position_T start = source_offsets_position_at(source_offsets, location.start);
      position_T end = source_offsets_position_at(source_offsets, herb_prism_location_end(location));

      parse_error = ruby_parse_error_from_prism_error_with_positions(error, start, end, allocator);
    } else {
      parse_error =
        ruby_parse_error_from_prism_error(error, (AST_NODE_T*) document, source, extracted_ruby->parser, allocator);
    }

    hb_array_pointer_append_lazy(&document->base.errors, parse_error, allocator);
  }

  hb_array_free(&reparsed_nodes);
}
