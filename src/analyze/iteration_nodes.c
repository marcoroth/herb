#include "../include/analyze/iteration_nodes.h"
#include "../include/analyze/action_view/tag_helper_node_builders.h"
#include "../include/analyze/action_view/tag_helpers.h"
#include "../include/analyze/analyze.h"
#include "../include/ast/ast_nodes.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/prism/prism_helpers.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

static token_T* create_token_from_prism_location(
  pm_location_t location,
  token_type_T type,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  if (!herb_prism_location_assigned(location)) { return NULL; }
  if (!source_offsets || !erb_content_source) { return NULL; }

  char* value = hb_allocator_strndup(allocator, (const char*) (erb_content_source + location.start), location.length);

  size_t total_start = erb_content_offset + location.start;
  size_t total_end = erb_content_offset + herb_prism_location_end(location);

  position_T start = source_offsets_position_at(source_offsets, total_start);
  position_T end = source_offsets_position_at(source_offsets, total_end);

  token_T* token = create_synthetic_token(allocator, value, type, start, end);

  hb_allocator_dealloc(allocator, value);

  return token;
}

/**
 * Collect the call arguments, e.g. the `3` in `each_slice(3)` or the `10` and `2` in `step(10, 2)`.
 *
 * Returns an empty array for argument-less calls like `each`.
 */
static hb_array_T* extract_call_arguments(
  const pm_call_node_t* call,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  hb_array_T* arguments = hb_array_pointer_new(0, allocator);

  if (call->arguments == NULL) { return arguments; }

  for (size_t index = 0; index < call->arguments->arguments.size; index++) {
    const pm_node_t* argument = call->arguments->arguments.nodes[index];
    if (!argument) { continue; }

    char* value = hb_allocator_strndup(
      allocator,
      (const char*) (erb_content_source + argument->location.start),
      argument->location.length
    );

    position_T start = { .line = 1, .column = 1 };
    position_T end = { .line = 1, .column = 1 };

    if (source_offsets && erb_content_source) {
      size_t total_start = erb_content_offset + argument->location.start;
      size_t total_end = erb_content_offset + herb_prism_location_end(argument->location);

      start = source_offsets_position_at(source_offsets, total_start);
      end = source_offsets_position_at(source_offsets, total_end);
    }

    AST_RUBY_LITERAL_NODE_T* literal = ast_ruby_literal_node_init(
      hb_string_from_c_string(value),
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    hb_array_pointer_append(arguments, literal);
    hb_allocator_dealloc(allocator, value);
  }

  return arguments;
}

// Whether a method repeats its block once per element. Iteration isn't statically decidable, so this is
// an allowlist: it deliberately excludes builder blocks like `form_with` that also take a block.
static const char* ITERATION_METHODS[] = {
  "each",
  "each_with_index",
  "each_with_object",
  "each_slice",
  "each_cons",
  "each_pair",
  "each_entry",
  "times",
  "upto",
  "downto",
  "step",
  "map",
  "flat_map",
  "select",
  "filter",
  "reject",
  "filter_map",
  "cycle",
};

static const char* ARGUMENTLESS_ITERATION_METHODS[] = {
  "times", "each_pair", "map", "flat_map", "select", "filter", "reject", "filter_map",
};

static const char* TAG_BUILDER_ELEMENTS[] = {
  "map",
  "select",
  "filter",
};

static bool constant_matches_any(const pm_constant_t* constant, const char** names, size_t count) {
  for (size_t index = 0; index < count; index++) {
    const char* name = names[index];
    size_t length = strlen(name);

    if (pm_constant_length(constant) == length && memcmp(pm_constant_start(constant), name, length) == 0) {
      return true;
    }
  }

  return false;
}

static bool is_iteration_method(const pm_constant_t* constant) {
  return constant_matches_any(constant, ITERATION_METHODS, sizeof(ITERATION_METHODS) / sizeof(ITERATION_METHODS[0]));
}

static bool rejects_call_arguments(const pm_constant_t* constant) {
  return constant_matches_any(
    constant,
    ARGUMENTLESS_ITERATION_METHODS,
    sizeof(ARGUMENTLESS_ITERATION_METHODS) / sizeof(ARGUMENTLESS_ITERATION_METHODS[0])
  );
}

static bool is_tag_builder_element(const pm_constant_t* constant) {
  return constant_matches_any(
    constant,
    TAG_BUILDER_ELEMENTS,
    sizeof(TAG_BUILDER_ELEMENTS) / sizeof(TAG_BUILDER_ELEMENTS[0])
  );
}

static bool has_tag_builder_receiver(const pm_call_node_t* call, const pm_parser_t* parser) {
  if (call->receiver->type != PM_CALL_NODE) { return false; }

  const pm_call_node_t* receiver = (const pm_call_node_t*) call->receiver;
  const pm_constant_t* constant = pm_parser_constant(parser, receiver->name);

  return constant && pm_constant_length(constant) == 3 && memcmp(pm_constant_start(constant), "tag", 3) == 0;
}

static bool is_iteration_call(const pm_call_node_t* call, const pm_parser_t* parser) {
  if (!call) { return false; }
  if (call->receiver == NULL) { return false; }
  if (call->block == NULL || call->block->type != PM_BLOCK_NODE) { return false; }

  pm_constant_id_t name_id = call->name;
  const pm_constant_t* constant = pm_parser_constant(parser, name_id);

  if (!constant) { return false; }
  if (!is_iteration_method(constant)) { return false; }
  if (call->arguments != NULL && rejects_call_arguments(constant)) { return false; }
  if (is_tag_builder_element(constant) && has_tag_builder_receiver(call, parser)) { return false; }

  return true;
}

static pm_call_node_t* find_iteration_call(pm_node_t* node, const pm_parser_t* parser) {
  if (!node) { return NULL; }

  if (node->type == PM_PROGRAM_NODE) {
    pm_program_node_t* program = (pm_program_node_t*) node;

    if (program->statements && program->statements->body.size > 0) {
      return find_iteration_call((pm_node_t*) program->statements->body.nodes[0], parser);
    }

    return NULL;
  }

  if (node->type == PM_STATEMENTS_NODE) {
    pm_statements_node_t* statements = (pm_statements_node_t*) node;

    if (statements->body.size > 0) { return find_iteration_call((pm_node_t*) statements->body.nodes[0], parser); }

    return NULL;
  }

  if (node->type == PM_CALL_NODE) {
    pm_call_node_t* call = (pm_call_node_t*) node;

    if (is_iteration_call(call, parser)) { return call; }
  }

  return NULL;
}

static AST_ERB_ITERATION_BLOCK_NODE_T* try_transform_block_node(
  AST_ERB_BLOCK_NODE_T* block_node,
  analyze_ruby_context_T* context
) {
  if (!block_node->content || hb_string_is_empty(block_node->content->value)) { return NULL; }

  hb_allocator_T* allocator = context->allocator;

  const char* ruby_source = block_node->content->value.data;
  size_t ruby_length = block_node->content->value.length;

  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser = herb_prism_parser_new(arena, (const uint8_t*) ruby_source, ruby_length, context->options);
  pm_node_t* root = pm_parse(parser);

  pm_call_node_t* iteration_call = find_iteration_call(root, parser);

  if (!iteration_call) {
    pm_parser_free(parser);
    pm_arena_free(arena);

    return NULL;
  }

  herb_prism_resources_T resources = { .arena = arena, .parser = parser };
  herb_prism_resources_register(&resources, allocator);

  size_t erb_content_offset = source_offsets_offset_at(context->source_offsets, block_node->content->location.start);

  const uint8_t* erb_content_source = pm_parser_start(parser);

  token_T* receiver = create_token_from_prism_location(
    iteration_call->receiver->location,
    TOKEN_ERB_CONTENT,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  token_T* call_operator = create_token_from_prism_location(
    iteration_call->call_operator_loc,
    TOKEN_IDENTIFIER,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  token_T* message = create_token_from_prism_location(
    iteration_call->message_loc,
    TOKEN_IDENTIFIER,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  hb_array_T* arguments =
    extract_call_arguments(iteration_call, context->source_offsets, erb_content_offset, erb_content_source, allocator);

  pm_block_node_t* block = (pm_block_node_t*) iteration_call->block;

  token_T* block_opening = create_token_from_prism_location(
    block->opening_loc,
    TOKEN_IDENTIFIER,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  hb_array_T* iteration_errors = block_node->base.errors;
  block_node->base.errors = NULL;

  AST_ERB_ITERATION_BLOCK_NODE_T* iteration_block_node = ast_erb_iteration_block_node_init(
    token_copy(block_node->tag_opening, allocator),
    token_copy(block_node->content, allocator),
    token_copy(block_node->tag_closing, allocator),
    block_node->prism_node,
    receiver,
    call_operator,
    message,
    arguments,
    block_opening,
    block_node->body,
    block_node->block_arguments,
    block_node->rescue_clause,
    block_node->else_clause,
    block_node->ensure_clause,
    block_node->end_node,
    block_node->base.location.start,
    block_node->base.location.end,
    iteration_errors,
    allocator
  );

  herb_prism_resources_free(&resources);

  return iteration_block_node;
}

static void free_transformed_block_node(AST_ERB_BLOCK_NODE_T* block_node, hb_allocator_T* allocator) {
  block_node->body = NULL;
  block_node->block_arguments = NULL;
  block_node->rescue_clause = NULL;
  block_node->else_clause = NULL;
  block_node->ensure_clause = NULL;
  block_node->end_node = NULL;

  ast_node_free((AST_NODE_T*) block_node, allocator);
}

static void transform_iteration_nodes_in_array(hb_array_T* array, analyze_ruby_context_T* context) {
  if (!array) { return; }

  for (size_t index = 0; index < hb_array_size(array); index++) {
    AST_NODE_T* child = hb_array_pointer_get(array, index);
    if (!child) { continue; }
    if (child->type != AST_ERB_BLOCK_NODE) { continue; }

    AST_ERB_ITERATION_BLOCK_NODE_T* iteration_block_node =
      try_transform_block_node((AST_ERB_BLOCK_NODE_T*) child, context);

    if (iteration_block_node) {
      hb_array_pointer_set(array, index, iteration_block_node);
      free_transformed_block_node((AST_ERB_BLOCK_NODE_T*) child, context->allocator);
    }
  }
}

bool transform_iteration_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  if (node && context) { transform_iteration_nodes_in_array(get_node_children_array(node), context); }

  herb_visit_child_nodes(node, transform_iteration_nodes, data);

  return false;
}
