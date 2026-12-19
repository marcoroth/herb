#include "../include/analyze/analyze.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/prism/prism_helpers.h"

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
  pm_parser_t* parser = pm_parser_new(arena, (const uint8_t*) content, strlen(content), options);

  pm_parse(parser);

  herb_prism_resources_T resources = { .arena = arena, .parser = parser, .options = options, .source = content };
  herb_prism_resources_register(&resources, allocator);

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

  herb_prism_resources_free(&resources);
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

    RUBY_PARSE_ERROR_T* parse_error =
      ruby_parse_error_from_prism_error(error, (AST_NODE_T*) document, source, extracted_ruby->parser, allocator);
    hb_array_pointer_append_lazy(&document->base.errors, parse_error, allocator);
  }
}
