#include "../include/analyze/strict_locals.h"
#include "../include/analyze/action_view/tag_helper_node_builders.h"
#include "../include/analyze/action_view/tag_helpers.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/helpers.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/util/util.h"
#include "../include/visitor.h"

#include "../include/prism/prism_helpers.h"

#include <prism.h>
#include <prism/internal/diagnostic.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define STRICT_LOCALS_PREFIX "locals:"
#define SYNTHETIC_PREFIX "def _"
#define SYNTHETIC_SUFFIX "; end"

static bool is_strict_locals_node(const AST_ERB_COMMENT_NODE_T* node) {
  if (!node->tag_opening || !node->content) { return false; }
  if (hb_string_is_empty(node->tag_opening->value)) { return false; }

  const char* content = node->content->value.data;
  if (!content) { return false; }

  while (is_whitespace(*content)) {
    content++;
  }

  return strncmp(content, STRICT_LOCALS_PREFIX, strlen(STRICT_LOCALS_PREFIX)) == 0;
}

static const char* find_params_open(const char* content) {
  while (is_whitespace(*content)) {
    content++;
  }

  if (strncmp(content, STRICT_LOCALS_PREFIX, strlen(STRICT_LOCALS_PREFIX)) != 0) { return NULL; }
  content += strlen(STRICT_LOCALS_PREFIX);

  while (is_whitespace(*content)) {
    content++;
  }

  if (*content != '(') { return NULL; }
  return content;
}

static const char* find_params_close(const char* opening_paren) {
  int depth = 0;
  const char* cursor = opening_paren;

  while (*cursor) {
    if (*cursor == '(') {
      depth++;
    } else if (*cursor == ')') {
      depth--;
      if (depth == 0) { return cursor; }
    }

    cursor++;
  }

  return NULL;
}

static bool build_synthetic_ruby(
  const char* params_open,
  size_t params_length,
  hb_buffer_T* buffer,
  hb_allocator_T* allocator
) {
  size_t capacity = strlen(SYNTHETIC_PREFIX) + params_length + strlen(SYNTHETIC_SUFFIX) + 1;
  if (!hb_buffer_init(buffer, capacity, allocator)) { return false; }

  hb_buffer_append(buffer, SYNTHETIC_PREFIX);
  hb_buffer_append_with_length(buffer, params_open, params_length);
  hb_buffer_append(buffer, SYNTHETIC_SUFFIX);

  return true;
}

typedef struct {
  hb_buffer_T buffer;
  pm_arena_t* arena;
  pm_parser_t* parser;
  pm_node_t* root;
} parsed_params_T;

static bool parse_params(
  hb_string_T content,
  const char* params_open,
  const parser_options_T* parser_options,
  hb_allocator_T* allocator,
  parsed_params_T* parsed
) {
  const char* params_close = find_params_close(params_open);
  size_t params_open_offset = (size_t) (params_open - content.data);
  size_t params_length = params_close ? (size_t) (params_close - params_open) + 1 : content.length - params_open_offset;

  if (!build_synthetic_ruby(params_open, params_length, &parsed->buffer, allocator)) { return false; }

  parsed->arena = pm_arena_new();
  parsed->parser = herb_prism_parser_new(
    parsed->arena,
    (const uint8_t*) hb_buffer_value(&parsed->buffer),
    hb_buffer_length(&parsed->buffer),
    parser_options
  );
  parsed->root = pm_parse(parsed->parser);

  return true;
}

static void free_parsed_params(parsed_params_T* parsed) {
  pm_parser_free(parsed->parser);
  pm_arena_free(parsed->arena);
  hb_buffer_free(&parsed->buffer);
}

static pm_def_node_t* find_def_node(pm_node_t* root) {
  if (!root || root->type != PM_PROGRAM_NODE) { return NULL; }

  pm_program_node_t* program = (pm_program_node_t*) root;
  if (!program->statements || program->statements->body.size == 0) { return NULL; }

  pm_node_t* first = program->statements->body.nodes[0];
  if (!first || first->type != PM_DEF_NODE) { return NULL; }

  return (pm_def_node_t*) first;
}

static hb_array_T* extract_strict_locals(
  pm_parameters_node_t* params,
  pm_parser_t* parser,
  const source_offsets_T* source_offsets,
  size_t erb_content_byte_offset,
  const char* content_bytes,
  const char* params_open,
  const uint8_t* synthetic_start,
  hb_array_T* errors,
  hb_allocator_T* allocator,
  const parser_options_T* parser_options
) {
  if (!params) { return hb_array_pointer_new(0, allocator); }

  size_t params_in_content = (size_t) (params_open - content_bytes);
  size_t prefix_length = strlen(SYNTHETIC_PREFIX);
  size_t source_base_offset = erb_content_byte_offset + params_in_content - prefix_length;

  hb_array_T* locals =
    extract_parameters_from_prism(params, parser, source_offsets, source_base_offset, synthetic_start, allocator);

  for (size_t index = 0; index < hb_array_size(locals); index++) {
    AST_RUBY_PARAMETER_NODE_T* local = hb_array_pointer_get(locals, index);
    if (!local) { continue; }

    position_T start = local->base.location.start;
    position_T end = local->base.location.end;
    hb_string_T name = local->name ? local->name->value : hb_string("");

    if (string_equals(local->kind.data, "positional")) {
      append_strict_locals_positional_argument_error(name, start, end, allocator, &local->base.errors, parser_options);
    } else if (string_equals(local->kind.data, "rest")) {
      append_strict_locals_splat_argument_error(name, start, end, allocator, &local->base.errors, parser_options);
    } else if (string_equals(local->kind.data, "block")) {
      append_strict_locals_block_argument_error(name, start, end, allocator, &local->base.errors, parser_options);
    }
  }

  return locals;
}

static AST_ERB_STRICT_LOCALS_NODE_T* create_strict_locals_node(
  AST_ERB_COMMENT_NODE_T* erb_node,
  const source_offsets_T* source_offsets,
  hb_allocator_T* allocator,
  const parser_options_T* parser_options
) {
  const char* content_bytes = erb_node->content->value.data;
  const char* params_open = find_params_open(content_bytes);

  if (!params_open) {
    hb_array_T* locals = hb_array_pointer_new(0, allocator);
    hb_array_T* errors = hb_array_pointer_new(0, allocator);

    const char* after_prefix = content_bytes;
    while (is_whitespace(*after_prefix)) {
      after_prefix++;
    }
    after_prefix += strlen(STRICT_LOCALS_PREFIX);
    while (is_whitespace(*after_prefix)) {
      after_prefix++;
    }

    size_t content_length = (size_t) erb_node->content->value.length;
    size_t after_prefix_offset = (size_t) (after_prefix - content_bytes);
    size_t rest_length = after_prefix_offset < content_length ? content_length - after_prefix_offset : 0;

    while (rest_length > 0 && is_whitespace(after_prefix[rest_length - 1])) {
      rest_length--;
    }

    char* rest = hb_allocator_strndup(allocator, after_prefix, rest_length);
    size_t erb_content_byte_offset = source_offsets_offset_at(source_offsets, erb_node->content->location.start);

    position_T error_start = source_offsets_position_at(source_offsets, erb_content_byte_offset + after_prefix_offset);
    position_T error_end =
      source_offsets_position_at(source_offsets, erb_content_byte_offset + after_prefix_offset + rest_length);

    append_strict_locals_missing_parenthesis_error(
      hb_string_from_c_string(rest),
      error_start,
      error_end,
      allocator,
      &errors,
      parser_options
    );
    hb_allocator_dealloc(allocator, rest);

    return ast_erb_strict_locals_node_init(
      token_copy(erb_node->tag_opening, allocator),
      token_copy(erb_node->content, allocator),
      token_copy(erb_node->tag_closing, allocator),
      NULL,
      HERB_PRISM_NODE_EMPTY,
      locals,
      erb_node->base.location.start,
      erb_node->base.location.end,
      errors,
      allocator
    );
  }

  parsed_params_T parsed;
  if (!parse_params(erb_node->content->value, params_open, parser_options, allocator, &parsed)) { return NULL; }

  pm_parser_t* parser = parsed.parser;
  const uint8_t* synthetic_start = pm_parser_start(parser);

  pm_def_node_t* def_node = find_def_node(parsed.root);
  pm_parameters_node_t* params_node = def_node ? def_node->parameters : NULL;
  size_t erb_content_byte_offset = source_offsets_offset_at(source_offsets, erb_node->content->location.start);
  hb_array_T* errors = hb_array_pointer_new(0, allocator);

  size_t params_in_content = (size_t) (params_open - content_bytes);
  size_t prefix_length = strlen(SYNTHETIC_PREFIX);

  for (const pm_diagnostic_t* error = pm_parser_errors_first(parser); error != NULL;
       error = pm_diagnostic_next(error)) {
    if (error->diag_id == PM_ERR_DEF_TERM) { continue; }

    size_t error_start_in_synthetic = error->location.start;
    size_t error_end_in_synthetic = herb_prism_location_end(error->location);

    size_t error_content_start =
      params_in_content + (error_start_in_synthetic > prefix_length ? error_start_in_synthetic - prefix_length : 0);
    size_t error_content_end =
      params_in_content + (error_end_in_synthetic > prefix_length ? error_end_in_synthetic - prefix_length : 0);

    position_T error_start = source_offsets_position_at(source_offsets, erb_content_byte_offset + error_content_start);
    position_T error_end = source_offsets_position_at(source_offsets, erb_content_byte_offset + error_content_end);

    RUBY_PARSE_ERROR_T* parse_error =
      ruby_parse_error_from_prism_error_with_positions(error, error_start, error_end, allocator);

    hb_array_pointer_append(errors, parse_error);
  }

  hb_array_T* locals;

  if (hb_array_size(errors) > 0) {
    locals = hb_array_pointer_new(0, allocator);
  } else {
    locals = extract_strict_locals(
      params_node,
      parser,
      source_offsets,
      erb_content_byte_offset,
      content_bytes,
      params_open,
      synthetic_start,
      errors,
      allocator,
      parser_options
    );
  }

  free_parsed_params(&parsed);

  return ast_erb_strict_locals_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    NULL,
    HERB_PRISM_NODE_EMPTY,
    locals,
    erb_node->base.location.start,
    erb_node->base.location.end,
    errors,
    allocator
  );
}

static void transform_strict_locals_in_array(hb_array_T* array, analyze_ruby_context_T* context) {
  if (!array) { return; }

  for (size_t index = 0; index < hb_array_size(array); index++) {
    AST_NODE_T* child = hb_array_pointer_get(array, index);
    if (!child || child->type != AST_ERB_COMMENT_NODE) { continue; }

    AST_ERB_COMMENT_NODE_T* erb_node = (AST_ERB_COMMENT_NODE_T*) child;

    if (!is_strict_locals_node(erb_node)) { continue; }

    AST_ERB_STRICT_LOCALS_NODE_T* strict_locals_node =
      create_strict_locals_node(erb_node, context->source_offsets, context->allocator, context->options);

    if (!strict_locals_node) { continue; }

    if (context->found_strict_locals) {
      append_strict_locals_duplicate_declaration_error(
        strict_locals_node->base.location.start,
        strict_locals_node->base.location.end,
        context->allocator,
        &strict_locals_node->base.errors,
        context->options
      );
    }

    context->found_strict_locals = true;
    hb_array_pointer_set(array, index, strict_locals_node);

    ast_node_free(child, context->allocator);
  }
}

static void transform_strict_locals_in_node(const AST_NODE_T* node, analyze_ruby_context_T* context) {
  if (!node || !context) { return; }

  transform_strict_locals_in_array(get_node_children_array(node), context);
}

bool transform_strict_locals_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  transform_strict_locals_in_node(node, context);

  herb_visit_child_nodes(node, transform_strict_locals_nodes, data);

  return false;
}

typedef struct {
  const token_T* content;
  const char* params_open;
} strict_locals_search_T;

static bool search_strict_locals_declaration(const AST_NODE_T* node, void* data) {
  strict_locals_search_T* search = (strict_locals_search_T*) data;

  if (!node || search->content) { return false; }

  const token_T* content = NULL;

  if (node->type == AST_ERB_STRICT_LOCALS_NODE) {
    content = ((const AST_ERB_STRICT_LOCALS_NODE_T*) node)->content;
  } else if (node->type == AST_ERB_COMMENT_NODE && is_strict_locals_node((const AST_ERB_COMMENT_NODE_T*) node)) {
    content = ((const AST_ERB_COMMENT_NODE_T*) node)->content;
  }

  if (!content) { return true; }

  search->params_open = find_params_open(content->value.data);
  if (search->params_open) { search->content = content; }

  return false;
}

static const pm_constant_t* declared_name_in_params(const parsed_params_T* parsed, pm_constant_id_t id) {
  const pm_constant_t* name = pm_parser_constant(parsed->parser, id);

  uintptr_t name_start = (uintptr_t) pm_constant_start(name);
  uintptr_t params_start = (uintptr_t) pm_parser_start(parsed->parser) + strlen(SYNTHETIC_PREFIX);
  uintptr_t params_end = (uintptr_t) pm_parser_end(parsed->parser) - strlen(SYNTHETIC_SUFFIX);

  if (name_start < params_start || name_start + pm_constant_length(name) > params_end) { return NULL; }

  return name;
}

void herb_prism_options_declare_strict_locals(
  pm_options_t* options,
  const AST_DOCUMENT_NODE_T* document,
  const char* source,
  const parser_options_T* parser_options
) {
  if (!options || !document || !source || !strstr(source, STRICT_LOCALS_PREFIX)) { return; }

  strict_locals_search_T search = { 0 };
  herb_visit_node((const AST_NODE_T*) document, search_strict_locals_declaration, &search);

  if (!search.content) { return; }

  hb_allocator_T scratch_allocator = hb_allocator_with_malloc();
  parsed_params_T parsed;

  if (!parse_params(search.content->value, search.params_open, parser_options, &scratch_allocator, &parsed)) { return; }

  const pm_def_node_t* def_node = find_def_node(parsed.root);
  size_t names_count = 0;

  for (size_t index = 0; def_node && index < def_node->locals.size; index++) {
    if (declared_name_in_params(&parsed, def_node->locals.ids[index])) { names_count++; }
  }

  if (names_count > 0 && pm_options_scopes_init(options, 1)) {
    pm_options_scope_t* scope = pm_options_scope_mut(options, 0);
    pm_options_scope_init(scope, names_count);

    const uint8_t* params_start = pm_parser_start(parsed.parser) + strlen(SYNTHETIC_PREFIX);
    size_t name_index = 0;

    for (size_t index = 0; index < def_node->locals.size; index++) {
      const pm_constant_t* name = declared_name_in_params(&parsed, def_node->locals.ids[index]);
      if (!name) { continue; }

      pm_string_init(
        pm_options_scope_local_mut(scope, name_index++),
        (const uint8_t*) search.params_open + (pm_constant_start(name) - params_start),
        pm_constant_length(name)
      );
    }
  }

  free_parsed_params(&parsed);
}
