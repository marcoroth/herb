#include "../include/analyze/render_nodes.h"
#include "../include/analyze/action_view/tag_helper_node_builders.h"
#include "../include/analyze/action_view/tag_helpers.h"
#include "../include/analyze/analyze.h"
#include "../include/analyze/helpers.h"
#include "../include/analyze/herb_directives.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/token.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/lib/string.h"
#include "../include/visitor.h"

#include "../include/prism/prism_helpers.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

static token_T* create_token_from_prism_node(
  pm_node_t* node,
  const char* value,
  token_type_T type,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
);

typedef struct {
  char* value;
  pm_node_t* value_node;
} keyword_result_T;

typedef struct {
  const char* name;
  token_T** target;
} keyword_field_T;

// A superset of ALL_KNOWN_KEYS in actionview/lib/action_view/render_parser.rb,
// which only lists the keys Rails' dependency tracker will not bail out on. The
// rendering modes and the collection options are recognized here as well.
static const char* render_keywords[] = {
  "partial",      "template",   "layout", "file", "inline",          "body",    "plain",    "html",     "renderable",
  "locals",       "collection", "object", "as",   "spacer_template", "formats", "variants", "handlers", "status",
  "content_type", "location",   "cached", NULL
};

static bool is_render_call(pm_call_node_t* call_node, pm_parser_t* parser) {
  if (!call_node || !call_node->name) { return false; }
  if (call_node->receiver && call_node->receiver->type != PM_SELF_NODE) { return false; }

  const pm_constant_t* constant = pm_parser_constant(parser, call_node->name);

  return constant && pm_constant_length(constant) == 6
      && strncmp((const char*) pm_constant_start(constant), "render", 6) == 0;
}

static pm_call_node_t* find_render_call(pm_node_t* node, pm_parser_t* parser) {
  if (!node) { return NULL; }

  if (node->type == PM_CALL_NODE) {
    pm_call_node_t* call_node = (pm_call_node_t*) node;
    if (is_render_call(call_node, parser)) { return call_node; }
  }

  if (node->type == PM_PROGRAM_NODE) {
    pm_program_node_t* program = (pm_program_node_t*) node;
    if (program->statements && program->statements->body.size > 0) {
      return find_render_call(program->statements->body.nodes[0], parser);
    }
  }

  if (node->type == PM_STATEMENTS_NODE) {
    pm_statements_node_t* statements = (pm_statements_node_t*) node;
    if (statements->body.size > 0) { return find_render_call(statements->body.nodes[0], parser); }
  }

  return NULL;
}

static pm_block_node_t* find_block_on_render_call(pm_call_node_t* render_call) {
  if (!render_call) { return NULL; }

  if (render_call->block && render_call->block->type == PM_BLOCK_NODE) { return (pm_block_node_t*) render_call->block; }

  pm_arguments_node_t* arguments = render_call->arguments;
  if (!arguments || arguments->arguments.size == 0) { return NULL; }

  pm_node_t* first_argument = arguments->arguments.nodes[0];

  if (first_argument->type == PM_CALL_NODE) {
    pm_call_node_t* argument_call = (pm_call_node_t*) first_argument;

    if (argument_call->block && argument_call->block->type == PM_BLOCK_NODE) {
      return (pm_block_node_t*) argument_call->block;
    }
  }

  return NULL;
}

static bool literal_string_length(pm_node_t* node, size_t* length) {
  if (node->type == PM_STRING_NODE) {
    *length += pm_string_length(&((pm_string_node_t*) node)->unescaped);
    return true;
  }

  if (node->type != PM_INTERPOLATED_STRING_NODE) { return false; }

  pm_node_list_t* parts = &((pm_interpolated_string_node_t*) node)->parts;

  for (size_t index = 0; index < parts->size; index++) {
    if (!literal_string_length(parts->nodes[index], length)) { return false; }
  }

  return true;
}

static char* append_literal_string(pm_node_t* node, char* cursor) {
  if (node->type == PM_STRING_NODE) {
    pm_string_t* unescaped = &((pm_string_node_t*) node)->unescaped;
    size_t length = pm_string_length(unescaped);

    memcpy(cursor, pm_string_source(unescaped), length);
    return cursor + length;
  }

  pm_node_list_t* parts = &((pm_interpolated_string_node_t*) node)->parts;

  for (size_t index = 0; index < parts->size; index++) {
    cursor = append_literal_string(parts->nodes[index], cursor);
  }

  return cursor;
}

static char* extract_string_value(pm_node_t* node, hb_allocator_T* allocator) {
  if (!node) { return NULL; }

  if (node->type == PM_INTERPOLATED_STRING_NODE) {
    size_t length = 0;
    if (!literal_string_length(node, &length)) { return NULL; }

    char* value = hb_allocator_alloc(allocator, length + 1);
    if (!value) { return NULL; }

    char* end = append_literal_string(node, value);
    *end = '\0';

    return value;
  }

  if (node->type == PM_STRING_NODE) {
    pm_string_node_t* string_node = (pm_string_node_t*) node;
    size_t length = pm_string_length(&string_node->unescaped);
    return hb_allocator_strndup(allocator, (const char*) pm_string_source(&string_node->unescaped), length);
  }

  if (node->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol_node = (pm_symbol_node_t*) node;
    size_t length = pm_string_length(&symbol_node->unescaped);
    return hb_allocator_strndup(allocator, (const char*) pm_string_source(&symbol_node->unescaped), length);
  }

  return NULL;
}

static char* extract_source_expression(const uint8_t* erb_content_source, pm_node_t* node, hb_allocator_T* allocator) {
  if (!node) { return NULL; }

  return hb_allocator_strndup(
    allocator,
    (const char*) (erb_content_source + node->location.start),
    node->location.length
  );
}

static void append_ruby_string_argument(
  hb_buffer_T* buffer,
  pm_node_t* node,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  if (!node) { return; }

  if (node->type == PM_IMPLICIT_NODE) {
    size_t length = node->location.length;
    if (length > 0 && erb_content_source[node->location.start + length - 1] == ':') { length--; }

    hb_buffer_append_with_length(buffer, (const char*) (erb_content_source + node->location.start), length);
    return;
  }

  char* value = node->type == PM_SYMBOL_NODE ? NULL : extract_string_value(node, allocator);

  if (!value) {
    hb_buffer_append_with_length(
      buffer,
      (const char*) (erb_content_source + node->location.start),
      node->location.length
    );

    return;
  }

  hb_buffer_append_char(buffer, '"');

  for (const char* cursor = value; *cursor; cursor++) {
    bool escape = *cursor == '\\' || *cursor == '"'
               || (*cursor == '#' && (cursor[1] == '{' || cursor[1] == '@' || cursor[1] == '$'));

    if (escape) { hb_buffer_append_char(buffer, '\\'); }
    hb_buffer_append_char(buffer, *cursor);
  }

  hb_buffer_append_char(buffer, '"');
  hb_allocator_dealloc(allocator, value);
}

static token_T* create_token_from_prism_node(
  pm_node_t* node,
  const char* value,
  token_type_T type,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  position_T start = { .line = 1, .column = 1 };
  position_T end = { .line = 1, .column = 1 };

  if (node && source_offsets && erb_content_source) {
    size_t start_offset_in_erb = node->location.start;
    size_t end_offset_in_erb = herb_prism_location_end(node->location);

    size_t total_start = erb_content_offset + start_offset_in_erb;
    size_t total_end = erb_content_offset + end_offset_in_erb;

    start = source_offsets_position_at(source_offsets, total_start);
    end = source_offsets_position_at(source_offsets, total_end);
  }

  return create_synthetic_token(allocator, value, type, start, end);
}

static pm_keyword_hash_node_t* find_keyword_hash(pm_arguments_node_t* arguments) {
  if (!arguments || arguments->arguments.size == 0) { return NULL; }

  pm_node_t* last = arguments->arguments.nodes[arguments->arguments.size - 1];
  if (last->type == PM_KEYWORD_HASH_NODE) { return (pm_keyword_hash_node_t*) last; }

  return NULL;
}

static void append_keyword_elements(pm_node_list_t* elements, hb_array_T* keyword_elements) {
  for (size_t index = 0; index < elements->size; index++) {
    pm_node_t* element = elements->nodes[index];

    if (element->type == PM_ASSOC_SPLAT_NODE) {
      pm_node_t* value = ((pm_assoc_splat_node_t*) element)->value;

      if (value && value->type == PM_HASH_NODE) {
        append_keyword_elements(&((pm_hash_node_t*) value)->elements, keyword_elements);
        continue;
      }
    }

    hb_array_pointer_append(keyword_elements, element);
  }
}

static hb_array_T* flatten_keyword_hash(pm_keyword_hash_node_t* keyword_hash, hb_allocator_T* allocator) {
  if (!keyword_hash) { return NULL; }

  hb_array_T* keyword_elements = hb_array_pointer_new(keyword_hash->elements.size, allocator);
  append_keyword_elements(&keyword_hash->elements, keyword_elements);

  return keyword_elements;
}

static pm_assoc_node_t* find_keyword_assoc(hb_array_T* keyword_elements, const char* key, hb_allocator_T* allocator) {
  pm_assoc_node_t* string_key_assoc = NULL;

  for (size_t index = hb_array_size(keyword_elements); index > 0; index--) {
    pm_node_t* element = hb_array_pointer_get(keyword_elements, index - 1);
    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    char* assoc_key = extract_string_value(assoc->key, allocator);
    bool matches = assoc_key && string_equals(assoc_key, key);

    if (assoc_key) { hb_allocator_dealloc(allocator, assoc_key); }
    if (!matches) { continue; }

    if (assoc->key->type == PM_SYMBOL_NODE) { return assoc; }
    if (!string_key_assoc) { string_key_assoc = assoc; }
  }

  return string_key_assoc;
}

static bool is_same_keyword(pm_node_t* element, pm_assoc_node_t* assoc, hb_allocator_T* allocator) {
  if (element->type != PM_ASSOC_NODE) { return false; }

  pm_node_t* element_key = ((pm_assoc_node_t*) element)->key;
  if ((element_key->type == PM_SYMBOL_NODE) != (assoc->key->type == PM_SYMBOL_NODE)) { return false; }

  char* first = extract_string_value(element_key, allocator);
  char* second = extract_string_value(assoc->key, allocator);
  bool same = first && second && string_equals(first, second);

  if (first) { hb_allocator_dealloc(allocator, first); }
  if (second) { hb_allocator_dealloc(allocator, second); }

  return same;
}

static keyword_result_T find_keyword_value(
  const uint8_t* erb_content_source,
  hb_array_T* keyword_elements,
  const char* key,
  hb_allocator_T* allocator
) {
  keyword_result_T result = { .value = NULL, .value_node = NULL };

  pm_assoc_node_t* assoc = find_keyword_assoc(keyword_elements, key, allocator);
  if (!assoc) { return result; }

  result.value_node = assoc->value;
  result.value = extract_string_value(assoc->value->type == PM_IMPLICIT_NODE ? assoc->key : assoc->value, allocator);

  if (!result.value) { result.value = extract_source_expression(erb_content_source, assoc->value, allocator); }

  return result;
}

static bool is_overridden_keyword(hb_array_T* keyword_elements, pm_assoc_node_t* assoc, hb_allocator_T* allocator) {
  for (size_t index = hb_array_size(keyword_elements); index > 0; index--) {
    pm_node_t* element = hb_array_pointer_get(keyword_elements, index - 1);

    if (element == (pm_node_t*) assoc) { return false; }
    if (is_same_keyword(element, assoc, allocator)) { return true; }
  }

  return false;
}

static bool has_splat_after(hb_array_T* keyword_elements, size_t index) {
  for (size_t later = index + 1; later < hb_array_size(keyword_elements); later++) {
    pm_node_t* element = hb_array_pointer_get(keyword_elements, later);
    if (element->type == PM_ASSOC_SPLAT_NODE) { return true; }
  }

  return false;
}

static bool is_side_effect_free(pm_node_t* node) {
  if (!node) { return true; }

  switch (node->type) {
    case PM_STRING_NODE:
    case PM_SYMBOL_NODE:
    case PM_INTEGER_NODE:
    case PM_FLOAT_NODE:
    case PM_RATIONAL_NODE:
    case PM_IMAGINARY_NODE:
    case PM_NIL_NODE:
    case PM_TRUE_NODE:
    case PM_FALSE_NODE:
    case PM_SELF_NODE:
    case PM_LOCAL_VARIABLE_READ_NODE:
    case PM_INSTANCE_VARIABLE_READ_NODE: return true;

    case PM_ARRAY_NODE: {
      pm_node_list_t* elements = &((pm_array_node_t*) node)->elements;

      for (size_t index = 0; index < elements->size; index++) {
        if (!is_side_effect_free(elements->nodes[index])) { return false; }
      }

      return true;
    }

    case PM_HASH_NODE: {
      pm_node_list_t* elements = &((pm_hash_node_t*) node)->elements;

      for (size_t index = 0; index < elements->size; index++) {
        pm_node_t* element = elements->nodes[index];
        if (element->type != PM_ASSOC_NODE) { return false; }

        pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
        if (!is_side_effect_free(assoc->key) || !is_side_effect_free(assoc->value)) { return false; }
      }

      return true;
    }

    default: return false;
  }
}

typedef struct {
  const uint8_t* source;
  pm_node_t* heredoc;
} heredoc_search_T;

static pm_visit_result_t find_heredoc_visitor(const pm_node_t* node, void* data) {
  heredoc_search_T* search = (heredoc_search_T*) data;
  pm_location_t opening = { .start = 0, .length = 0 };

  switch (node->type) {
    case PM_STRING_NODE: opening = ((const pm_string_node_t*) node)->opening_loc; break;
    case PM_INTERPOLATED_STRING_NODE: opening = ((const pm_interpolated_string_node_t*) node)->opening_loc; break;
    case PM_X_STRING_NODE: opening = ((const pm_x_string_node_t*) node)->opening_loc; break;
    case PM_INTERPOLATED_X_STRING_NODE: opening = ((const pm_interpolated_x_string_node_t*) node)->opening_loc; break;
    default: break;
  }

  if (opening.length >= 2 && search->source[opening.start] == '<' && search->source[opening.start + 1] == '<') {
    search->heredoc = (pm_node_t*) node;
    return PM_VISIT_STOP;
  }

  return PM_VISIT_DESCEND;
}

static pm_node_t* find_heredoc(pm_node_t* node, const uint8_t* erb_content_source) {
  if (!node) { return NULL; }

  heredoc_search_T search = { .source = erb_content_source, .heredoc = NULL };
  pm_visit_node(node, find_heredoc_visitor, &search);

  return search.heredoc;
}

static pm_node_t* find_keyword_value_node(
  const uint8_t* erb_content_source,
  hb_array_T* keyword_elements,
  const char* key,
  hb_allocator_T* allocator
) {
  keyword_result_T keyword = find_keyword_value(erb_content_source, keyword_elements, key, allocator);
  if (keyword.value) { hb_allocator_dealloc(allocator, keyword.value); }

  return keyword.value_node;
}

static pm_hash_node_t* find_locals_hash(hb_array_T* keyword_elements, hb_allocator_T* allocator) {
  pm_assoc_node_t* assoc = find_keyword_assoc(keyword_elements, "locals", allocator);
  if (!assoc || assoc->value->type != PM_HASH_NODE) { return NULL; }

  return (pm_hash_node_t*) assoc->value;
}

static bool extract_assoc_parts(
  pm_assoc_node_t* assoc,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator,
  token_T** name_token,
  AST_RUBY_LITERAL_NODE_T** value_node
) {
  char* name = extract_string_value(assoc->key, allocator);
  if (!name) { name = extract_source_expression(erb_content_source, assoc->key, allocator); }
  if (!name) { return false; }

  bool shorthand = assoc->value && assoc->value->type == PM_IMPLICIT_NODE;
  char* value = shorthand ? hb_allocator_strdup(allocator, name)
                          : extract_source_expression(erb_content_source, assoc->value, allocator);

  if (!value) {
    hb_allocator_dealloc(allocator, name);
    return false;
  }

  *name_token = create_token_from_prism_node(
    assoc->key,
    name,
    TOKEN_IDENTIFIER,
    source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  position_T value_start = { .line = 1, .column = 1 };
  position_T value_end = value_start;
  pm_node_t* spanned = shorthand ? assoc->key : assoc->value;

  if (spanned && source_offsets && erb_content_source) {
    size_t start_offset = spanned->location.start;
    size_t end_offset = herb_prism_location_end(spanned->location);

    if (shorthand && end_offset > start_offset && erb_content_source[end_offset - 1] == ':') { end_offset--; }

    value_start = source_offsets_position_at(source_offsets, erb_content_offset + start_offset);
    value_end = source_offsets_position_at(source_offsets, erb_content_offset + end_offset);
  }

  *value_node = ast_ruby_literal_node_init(
    hb_string_from_c_string(value),
    value_start,
    value_end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_allocator_dealloc(allocator, name);
  hb_allocator_dealloc(allocator, value);

  return true;
}

static void append_local_from_assoc(
  hb_array_T* locals,
  pm_assoc_node_t* assoc,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  token_T* name_token = NULL;
  AST_RUBY_LITERAL_NODE_T* value_node = NULL;

  if (!extract_assoc_parts(
        assoc,
        source_offsets,
        erb_content_offset,
        erb_content_source,
        allocator,
        &name_token,
        &value_node
      )) {
    return;
  }

  position_T start = name_token ? name_token->location.start : (position_T) { .line = 1, .column = 1 };

  AST_RUBY_RENDER_LOCAL_NODE_T* local_node = ast_ruby_render_local_node_init(
    name_token,
    value_node,
    start,
    value_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_pointer_append(locals, local_node);
}

static hb_array_T* extract_locals_from_hash(
  pm_hash_node_t* hash,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  hb_array_T* elements = hb_array_pointer_new(hash->elements.size, allocator);
  append_keyword_elements(&hash->elements, elements);

  hb_array_T* locals = hb_array_pointer_new(hb_array_size(elements), allocator);

  for (size_t index = 0; index < hb_array_size(elements); index++) {
    pm_node_t* element = hb_array_pointer_get(elements, index);
    if (element->type != PM_ASSOC_NODE) { continue; }
    if (is_overridden_keyword(elements, (pm_assoc_node_t*) element, allocator)) { continue; }

    append_local_from_assoc(
      locals,
      (pm_assoc_node_t*) element,
      source_offsets,
      erb_content_offset,
      erb_content_source,
      allocator
    );
  }

  hb_array_free(&elements);

  return locals;
}

static token_T* extract_keyword_token(
  hb_array_T* keyword_elements,
  const char* keyword_name,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  keyword_result_T keyword = find_keyword_value(erb_content_source, keyword_elements, keyword_name, allocator);
  if (!keyword.value) { return NULL; }

  token_T* token = create_token_from_prism_node(
    keyword.value_node,
    keyword.value,
    TOKEN_IDENTIFIER,
    source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  hb_allocator_dealloc(allocator, keyword.value);
  return token;
}

static bool is_state_binding_assoc(pm_assoc_node_t* assoc, hb_allocator_T* allocator, const parser_options_T* options) {
  if (!options || !options->herb_directives) { return false; }
  if (!assoc->value || assoc->value->type != PM_HASH_NODE) { return false; }

  char* key = extract_string_value(assoc->key, allocator);
  if (!key) { return false; }

  bool matches = string_equals(key, "state");
  hb_allocator_dealloc(allocator, key);

  return matches;
}

static pm_assoc_node_t* find_state_assoc(
  hb_array_T* keyword_elements,
  hb_allocator_T* allocator,
  const parser_options_T* options
) {
  pm_assoc_node_t* assoc = find_keyword_assoc(keyword_elements, "state", allocator);
  if (!assoc || !is_state_binding_assoc(assoc, allocator, options)) { return NULL; }

  return assoc;
}

static void append_unusable_state_entry(
  hb_array_T* entries,
  pm_node_t* element,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  pm_node_t* named = element->type == PM_ASSOC_NODE ? ((pm_assoc_node_t*) element)->key : element;
  char* name = extract_source_expression(erb_content_source, named, allocator);

  if (!name) { return; }

  token_T* name_token = create_token_from_prism_node(
    named,
    name,
    TOKEN_IDENTIFIER,
    source_offsets,
    erb_content_offset,
    erb_content_source,
    allocator
  );

  position_T start = { .line = 1, .column = 1 };
  position_T end = start;

  if (source_offsets && erb_content_source) {
    size_t start_offset = element->location.start;
    size_t end_offset = herb_prism_location_end(element->location);

    start = source_offsets_position_at(source_offsets, erb_content_offset + start_offset);
    end = source_offsets_position_at(source_offsets, erb_content_offset + end_offset);
  }

  hb_array_pointer_append(
    entries,
    ast_herb_state_declaration_node_init(
      name_token,
      NULL,
      herb_directive_kind_for_prism_node(NULL),
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    )
  );

  hb_allocator_dealloc(allocator, name);
}

static hb_array_T* extract_state_entries(
  pm_assoc_node_t* state_assoc,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  if (!state_assoc) { return hb_array_pointer_new(0, allocator); }

  pm_hash_node_t* hash = (pm_hash_node_t*) state_assoc->value;
  hb_array_T* entries = hb_array_pointer_new(hash->elements.size, allocator);

  for (size_t index = 0; index < hash->elements.size; index++) {
    pm_node_t* element = hash->elements.nodes[index];

    if (element->type != PM_ASSOC_NODE || ((pm_assoc_node_t*) element)->key->type != PM_SYMBOL_NODE) {
      append_unusable_state_entry(entries, element, source_offsets, erb_content_offset, erb_content_source, allocator);
      continue;
    }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    token_T* name_token = NULL;
    AST_RUBY_LITERAL_NODE_T* value_node = NULL;

    if (!extract_assoc_parts(
          assoc,
          source_offsets,
          erb_content_offset,
          erb_content_source,
          allocator,
          &name_token,
          &value_node
        )) {
      continue;
    }

    position_T start = name_token ? name_token->location.start : (position_T) { .line = 1, .column = 1 };
    pm_node_t* value = assoc->value;

    if (value->type == PM_IMPLICIT_NODE) { value = ((pm_implicit_node_t*) value)->value; }

    AST_HERB_STATE_DECLARATION_NODE_T* entry = ast_herb_state_declaration_node_init(
      name_token,
      value_node,
      herb_directive_kind_for_prism_node(value),
      start,
      value_node->base.location.end,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    hb_array_pointer_append(entries, entry);
  }

  return entries;
}

static location_T* prism_node_location(
  pm_node_t* node,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  hb_allocator_T* allocator
) {
  if (!node || !source_offsets || !erb_content_source) { return NULL; }

  size_t start_offset = node->location.start;
  size_t end_offset = herb_prism_location_end(node->location);

  return location_create(
    source_offsets_position_at(source_offsets, erb_content_offset + start_offset),
    source_offsets_position_at(source_offsets, erb_content_offset + end_offset),
    allocator
  );
}

static void append_duplicate_keyword_errors(
  hb_array_T* keyword_elements,
  const uint8_t* erb_content_source,
  AST_ERB_CONTENT_NODE_T* erb_node,
  hb_allocator_T* allocator,
  hb_array_T** errors,
  const parser_options_T* options
) {
  for (size_t index = 0; index < hb_array_size(keyword_elements); index++) {
    pm_node_t* element = hb_array_pointer_get(keyword_elements, index);
    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    char* key = extract_string_value(assoc->key, allocator);
    if (!key) { continue; }

    bool repeated = false;

    if (!is_overridden_keyword(keyword_elements, assoc, allocator) && !has_splat_after(keyword_elements, index)) {
      for (size_t earlier = 0; earlier < index && !repeated; earlier++) {
        repeated = is_same_keyword(hb_array_pointer_get(keyword_elements, earlier), assoc, allocator);
      }
    }

    if (repeated) {
      bool shorthand = assoc->value->type == PM_IMPLICIT_NODE;

      append_render_duplicate_keyword_error(
        hb_string_from_c_string(key),
        shorthand ? hb_string_from_c_string(key)
                  : hb_string_from_data(
                      (const char*) (erb_content_source + assoc->value->location.start),
                      assoc->value->location.length
                    ),
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator,
        errors,
        options
      );
    }

    hb_allocator_dealloc(allocator, key);
  }
}

typedef struct {
  hb_array_T* block_body;
  hb_array_T* block_arguments;
  AST_ERB_RESCUE_NODE_T* rescue_clause;
  AST_ERB_ELSE_NODE_T* else_clause;
  AST_ERB_ENSURE_NODE_T* ensure_clause;
  AST_ERB_END_NODE_T* end_node;
} render_block_fields_T;

static AST_ERB_RENDER_NODE_T* create_render_node_from_call(
  AST_ERB_CONTENT_NODE_T* erb_node,
  pm_call_node_t* call_node,
  pm_parser_t* parser,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source,
  render_block_fields_T* block_fields,
  hb_allocator_T* allocator,
  const parser_options_T* options
) {

  pm_arguments_node_t* arguments = call_node->arguments;
  pm_keyword_hash_node_t* keyword_hash = arguments ? find_keyword_hash(arguments) : NULL;
  hb_array_T* keyword_elements = flatten_keyword_hash(keyword_hash, allocator);

  token_T* partial = NULL;
  token_T* template_path = NULL;
  token_T* layout = NULL;
  token_T* file = NULL;
  token_T* inline_template = NULL;
  token_T* body = NULL;
  token_T* plain = NULL;
  token_T* html = NULL;
  token_T* renderable = NULL;
  token_T* collection = NULL;
  token_T* object = NULL;
  token_T* as_name = NULL;
  token_T* spacer_template = NULL;
  token_T* formats = NULL;
  token_T* variants = NULL;
  token_T* handlers = NULL;
  token_T* content_type = NULL;

  pm_assoc_node_t* state_assoc = find_state_assoc(keyword_elements, allocator, options);
  hb_array_T* state =
    extract_state_entries(state_assoc, source_offsets, erb_content_offset, erb_content_source, allocator);
  location_T* state_location =
    prism_node_location((pm_node_t*) state_assoc, source_offsets, erb_content_offset, erb_content_source, allocator);

  hb_array_T* locals = NULL;
  bool has_keyword_partial = false;
  bool has_positional_partial = false;

  if (arguments && arguments->arguments.size >= 1) {
    pm_node_t* first_argument = arguments->arguments.nodes[0];

    if (first_argument->type == PM_STRING_NODE || first_argument->type == PM_INTERPOLATED_STRING_NODE) {
      char* partial_string = extract_string_value(first_argument, allocator);

      if (!partial_string) {
        partial_string = extract_source_expression(erb_content_source, first_argument, allocator);
      }

      if (partial_string) {
        has_positional_partial = true;

        partial = create_token_from_prism_node(
          first_argument,
          partial_string,
          TOKEN_IDENTIFIER,
          source_offsets,
          erb_content_offset,
          erb_content_source,
          allocator
        );

        hb_allocator_dealloc(allocator, partial_string);
      }
    } else if (first_argument->type != PM_KEYWORD_HASH_NODE) {
      char* object_string = extract_source_expression(erb_content_source, first_argument, allocator);

      if (object_string) {
        object = create_token_from_prism_node(
          first_argument,
          object_string,
          TOKEN_IDENTIFIER,
          source_offsets,
          erb_content_offset,
          erb_content_source,
          allocator
        );
        hb_allocator_dealloc(allocator, object_string);
      }
    }
  }

  if (keyword_hash) {
    if (has_positional_partial) {
      has_keyword_partial = find_keyword_value_node(erb_content_source, keyword_elements, "partial", allocator) != NULL;

      pm_hash_node_t* locals_hash = find_locals_hash(keyword_elements, allocator);

      if (locals_hash) {
        locals =
          extract_locals_from_hash(locals_hash, source_offsets, erb_content_offset, erb_content_source, allocator);
      } else {
        locals = hb_array_pointer_new(hb_array_size(keyword_elements), allocator);

        for (size_t index = 0; index < hb_array_size(keyword_elements); index++) {
          pm_node_t* element = hb_array_pointer_get(keyword_elements, index);
          if (element->type != PM_ASSOC_NODE) { continue; }
          if (element == (pm_node_t*) state_assoc) { continue; }
          if (is_overridden_keyword(keyword_elements, (pm_assoc_node_t*) element, allocator)) { continue; }

          append_local_from_assoc(
            locals,
            (pm_assoc_node_t*) element,
            source_offsets,
            erb_content_offset,
            erb_content_source,
            allocator
          );
        }
      }
    } else {
      keyword_field_T keyword_fields[] = {
        { "partial", &partial },
        { "template", &template_path },
        { "layout", &layout },
        { "file", &file },
        { "inline", &inline_template },
        { "body", &body },
        { "plain", &plain },
        { "html", &html },
        { "renderable", &renderable },
        { "collection", &collection },
        { "object", &object },
        { "as", &as_name },
        { "spacer_template", &spacer_template },
        { "formats", &formats },
        { "variants", &variants },
        { "handlers", &handlers },
        { "content_type", &content_type },
      };

      for (size_t index = 0; index < sizeof(keyword_fields) / sizeof(keyword_fields[0]); index++) {
        token_T* keyword_token = extract_keyword_token(
          keyword_elements,
          keyword_fields[index].name,
          source_offsets,
          erb_content_offset,
          erb_content_source,
          allocator
        );

        if (keyword_token) {
          token_free(*keyword_fields[index].target, allocator);
          *keyword_fields[index].target = keyword_token;
        }
      }

      if (partial) { has_keyword_partial = true; }

      pm_hash_node_t* locals_hash = find_locals_hash(keyword_elements, allocator);

      if (locals_hash) {
        locals =
          extract_locals_from_hash(locals_hash, source_offsets, erb_content_offset, erb_content_source, allocator);
      }
    }
  }

  if (!locals) { locals = hb_array_pointer_new(0, allocator); }

  hb_array_T* errors = NULL;

  append_duplicate_keyword_errors(keyword_elements, erb_content_source, erb_node, allocator, &errors, options);

  pm_assoc_node_t* locals_keyword_assoc = find_keyword_assoc(keyword_elements, "locals", allocator);

  if (locals_keyword_assoc && locals_keyword_assoc->value->type == PM_HASH_NODE) {
    pm_hash_node_t* locals_hash = (pm_hash_node_t*) locals_keyword_assoc->value;
    hb_array_T* locals_elements = hb_array_pointer_new(locals_hash->elements.size, allocator);
    append_keyword_elements(&locals_hash->elements, locals_elements);

    append_duplicate_keyword_errors(locals_elements, erb_content_source, erb_node, allocator, &errors, options);

    hb_array_free(&locals_elements);
  }

  if (!has_keyword_partial && partial && keyword_hash) {
    keyword_result_T locals_keyword = find_keyword_value(erb_content_source, keyword_elements, "locals", allocator);

    if (locals_keyword.value) {
      hb_buffer_T partial_buffer;
      hb_buffer_init(&partial_buffer, 64, allocator);
      append_ruby_string_argument(&partial_buffer, arguments->arguments.nodes[0], erb_content_source, allocator);

      append_render_ambiguous_locals_error(
        hb_string_from_data(hb_buffer_value(&partial_buffer), hb_buffer_length(&partial_buffer)),
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator,
        &errors,
        options
      );

      hb_buffer_free(&partial_buffer);

      hb_allocator_dealloc(allocator, locals_keyword.value);
    }
  }

  if (has_keyword_partial && !has_positional_partial && partial && keyword_hash) {
    hb_array_T stray_assocs;
    hb_array_T kept_elements;
    hb_array_pointer_init(&stray_assocs, hb_array_size(keyword_elements), allocator);
    hb_array_pointer_init(&kept_elements, hb_array_size(keyword_elements), allocator);
    pm_assoc_node_t* partial_assoc = find_keyword_assoc(keyword_elements, "partial", allocator);
    pm_assoc_node_t* locals_assoc = find_keyword_assoc(keyword_elements, "locals", allocator);
    pm_node_t* dynamic_argument = NULL;

    hb_array_T* existing_local_elements = NULL;

    if (locals_assoc && locals_assoc->value->type != PM_HASH_NODE) { dynamic_argument = locals_assoc->value; }

    if (locals_assoc && locals_assoc->value->type == PM_HASH_NODE) {
      pm_hash_node_t* locals_hash = (pm_hash_node_t*) locals_assoc->value;
      existing_local_elements = hb_array_pointer_new(locals_hash->elements.size, allocator);
      append_keyword_elements(&locals_hash->elements, existing_local_elements);

      for (size_t index = 0; !dynamic_argument && index < hb_array_size(existing_local_elements); index++) {
        pm_node_t* element = hb_array_pointer_get(existing_local_elements, index);

        if (element->type == PM_ASSOC_SPLAT_NODE) {
          dynamic_argument = element;
        } else if (element->type == PM_ASSOC_NODE) {
          pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
          char* key = extract_string_value(assoc->key, allocator);

          if (key) {
            hb_allocator_dealloc(allocator, key);
          } else {
            dynamic_argument = assoc->key;
          }
        }
      }
    }

    for (size_t index = 0; index < hb_array_size(keyword_elements); index++) {
      pm_node_t* element = hb_array_pointer_get(keyword_elements, index);

      if (element->type == PM_ASSOC_SPLAT_NODE) {
        if (!dynamic_argument) { dynamic_argument = element; }
        hb_array_pointer_append(&kept_elements, element);
        continue;
      }

      if (element == (pm_node_t*) state_assoc) {
        hb_array_pointer_append(&kept_elements, element);
        continue;
      }

      if (element->type != PM_ASSOC_NODE) { continue; }

      pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
      if (is_overridden_keyword(keyword_elements, assoc, allocator)) {
        if (!dynamic_argument && !is_side_effect_free(assoc->value)) { dynamic_argument = assoc->value; }
        continue;
      }

      char* key = extract_string_value(assoc->key, allocator);

      if (!key) {
        if (!dynamic_argument) { dynamic_argument = assoc->key; }
        hb_array_pointer_append(&kept_elements, element);
        continue;
      }

      bool is_known = false;

      for (size_t keyword_index = 0; render_keywords[keyword_index] != NULL; keyword_index++) {
        if (string_equals(key, render_keywords[keyword_index])) {
          is_known = true;
          break;
        }
      }

      if (!is_known) {
        hb_array_pointer_append(&stray_assocs, assoc);

        if (!dynamic_argument && existing_local_elements
            && find_keyword_assoc(existing_local_elements, key, allocator)) {
          dynamic_argument = element;
        }
      } else if (assoc != partial_assoc && assoc != locals_assoc) {
        hb_array_pointer_append(&kept_elements, element);
      }

      hb_allocator_dealloc(allocator, key);
    }

    if (hb_array_size(&stray_assocs) > 0) {
      if (!dynamic_argument) {
        dynamic_argument = find_heredoc(
          find_keyword_value_node(erb_content_source, keyword_elements, "partial", allocator),
          erb_content_source
        );
      }

      if (!dynamic_argument && locals_assoc) {
        dynamic_argument = find_heredoc(locals_assoc->value, erb_content_source);
      }

      for (size_t index = 0; !dynamic_argument && index < hb_array_size(&stray_assocs); index++) {
        dynamic_argument = find_heredoc(hb_array_pointer_get(&stray_assocs, index), erb_content_source);
      }

      for (size_t index = 0; !dynamic_argument && index < hb_array_size(&kept_elements); index++) {
        dynamic_argument = find_heredoc(hb_array_pointer_get(&kept_elements, index), erb_content_source);
      }

      hb_buffer_T keywords_buffer;
      hb_buffer_init(&keywords_buffer, 64, allocator);

      for (size_t index = 0; index < hb_array_size(&stray_assocs); index++) {
        pm_assoc_node_t* assoc = hb_array_pointer_get(&stray_assocs, index);
        char* key = extract_string_value(assoc->key, allocator);

        if (index > 0) { hb_buffer_append(&keywords_buffer, ", "); }
        hb_buffer_append(&keywords_buffer, key);

        hb_allocator_dealloc(allocator, key);
      }

      if (dynamic_argument) {
        append_render_dynamic_missing_locals_error(
          hb_string_from_data(hb_buffer_value(&keywords_buffer), hb_buffer_length(&keywords_buffer)),
          hb_string_from_data(
            (const char*) (erb_content_source + dynamic_argument->location.start),
            dynamic_argument->location.length
          ),
          erb_node->base.location.start,
          erb_node->base.location.end,
          allocator,
          &errors,
          options
        );
      } else {
        hb_buffer_T suggestion_buffer;
        hb_buffer_init(&suggestion_buffer, 128, allocator);

        hb_buffer_append(&suggestion_buffer, "partial: ");
        append_ruby_string_argument(
          &suggestion_buffer,
          find_keyword_value_node(erb_content_source, keyword_elements, "partial", allocator),
          erb_content_source,
          allocator
        );
        hb_buffer_append(&suggestion_buffer, ", locals: { ");

        pm_node_list_t* existing_locals = locals_assoc ? &((pm_hash_node_t*) locals_assoc->value)->elements : NULL;
        size_t existing_count = existing_locals ? existing_locals->size : 0;

        for (size_t index = 0; index < existing_count + hb_array_size(&stray_assocs); index++) {
          pm_node_t* element = index < existing_count ? existing_locals->nodes[index]
                                                      : hb_array_pointer_get(&stray_assocs, index - existing_count);

          if (index > 0) { hb_buffer_append(&suggestion_buffer, ", "); }

          hb_buffer_append_with_length(
            &suggestion_buffer,
            (const char*) (erb_content_source + element->location.start),
            element->location.length
          );
        }

        hb_buffer_append(&suggestion_buffer, " }");

        for (size_t index = 0; index < hb_array_size(&kept_elements); index++) {
          pm_node_t* element = hb_array_pointer_get(&kept_elements, index);

          hb_buffer_append(&suggestion_buffer, ", ");
          hb_buffer_append_with_length(
            &suggestion_buffer,
            (const char*) (erb_content_source + element->location.start),
            element->location.length
          );
        }

        append_render_missing_locals_error(
          hb_string_from_data(hb_buffer_value(&keywords_buffer), hb_buffer_length(&keywords_buffer)),
          hb_string_from_data(hb_buffer_value(&suggestion_buffer), hb_buffer_length(&suggestion_buffer)),
          erb_node->base.location.start,
          erb_node->base.location.end,
          allocator,
          &errors,
          options
        );

        hb_buffer_free(&suggestion_buffer);
      }

      hb_buffer_free(&keywords_buffer);
    }

    hb_array_deinit(&stray_assocs);
    hb_array_deinit(&kept_elements);
    if (existing_local_elements) { hb_array_free(&existing_local_elements); }
  }

  if (!partial && !template_path && !layout && !file && !inline_template && !body && !plain && !html && !renderable
      && !has_positional_partial && !object) {
    append_render_no_arguments_error(
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator,
      &errors,
      options
    );
  }

  if (has_positional_partial && has_keyword_partial && keyword_hash) {
    hb_buffer_T positional_buffer;
    hb_buffer_T keyword_buffer;
    hb_buffer_init(&positional_buffer, 64, allocator);
    hb_buffer_init(&keyword_buffer, 64, allocator);

    append_ruby_string_argument(&positional_buffer, arguments->arguments.nodes[0], erb_content_source, allocator);
    append_ruby_string_argument(
      &keyword_buffer,
      find_keyword_value_node(erb_content_source, keyword_elements, "partial", allocator),
      erb_content_source,
      allocator
    );

    append_render_conflicting_partial_error(
      hb_string_from_data(hb_buffer_value(&positional_buffer), hb_buffer_length(&positional_buffer)),
      hb_string_from_data(hb_buffer_value(&keyword_buffer), hb_buffer_length(&keyword_buffer)),
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator,
      &errors,
      options
    );

    hb_buffer_free(&positional_buffer);
    hb_buffer_free(&keyword_buffer);
  }

  if (as_name) {
    const char* as_value = as_name->value.data;
    uint32_t as_length = as_name->value.length;
    bool as_valid = as_length > 0;

    if (as_valid) {
      char first_char = as_value[0];
      as_valid = (first_char >= 'a' && first_char <= 'z') || first_char == '_';
    }

    for (uint32_t char_index = 1; as_valid && char_index < as_length; char_index++) {
      char character = as_value[char_index];
      as_valid = (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z')
              || (character >= '0' && character <= '9') || character == '_';
    }

    if (!as_valid) {
      append_render_invalid_as_option_error(
        as_name->value,
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator,
        &errors,
        options
      );
    }
  }

  if (object && collection) {
    append_render_object_and_collection_error(
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator,
      &errors,
      options
    );
  }

  bool has_block = block_fields ? block_fields->end_node != NULL : call_node->block != NULL;

  if (layout && !partial && !template_path && !has_block) {
    hb_buffer_T layout_buffer;
    hb_buffer_init(&layout_buffer, 64, allocator);
    append_ruby_string_argument(
      &layout_buffer,
      find_keyword_value_node(erb_content_source, keyword_elements, "layout", allocator),
      erb_content_source,
      allocator
    );

    append_render_layout_without_block_error(
      hb_string_from_data(hb_buffer_value(&layout_buffer), hb_buffer_length(&layout_buffer)),
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator,
      &errors,
      options
    );

    hb_buffer_free(&layout_buffer);
  }

  hb_array_free(&keyword_elements);

  herb_prism_node_T prism_node = erb_node->prism_node;

  hb_array_T* render_block_body = block_fields ? block_fields->block_body : NULL;
  hb_array_T* render_block_arguments = block_fields ? block_fields->block_arguments : NULL;

  AST_ERB_RESCUE_NODE_T* render_rescue_clause = block_fields ? block_fields->rescue_clause : NULL;
  AST_ERB_ELSE_NODE_T* render_else_clause = block_fields ? block_fields->else_clause : NULL;
  AST_ERB_ENSURE_NODE_T* render_ensure_clause = block_fields ? block_fields->ensure_clause : NULL;
  AST_ERB_END_NODE_T* render_end_node = block_fields ? block_fields->end_node : NULL;

  if (!block_fields) {
    pm_block_node_t* inline_block = find_block_on_render_call(call_node);

    if (inline_block) {
      const uint8_t* content_source = erb_content_source ? erb_content_source : pm_parser_start(parser);

      if (inline_block->parameters && inline_block->parameters->type == PM_BLOCK_PARAMETERS_NODE) {
        pm_block_parameters_node_t* block_parameters = (pm_block_parameters_node_t*) inline_block->parameters;

        hb_array_free(&render_block_arguments);

        render_block_arguments = extract_parameters_from_prism(
          block_parameters->parameters,
          parser,
          source_offsets,
          erb_content_offset,
          content_source,
          allocator
        );
      }

      if (inline_block->body) {
        char* body_source = hb_allocator_strndup(
          allocator,
          (const char*) (content_source + inline_block->body->location.start),
          inline_block->body->location.length
        );

        position_T body_start = { .line = 1, .column = 1 };
        position_T body_end = { .line = 1, .column = 1 };

        if (source_offsets && content_source) {
          size_t start_offset = inline_block->body->location.start;
          size_t end_offset = herb_prism_location_end(inline_block->body->location);
          body_start = source_offsets_position_at(source_offsets, erb_content_offset + start_offset);
          body_end = source_offsets_position_at(source_offsets, erb_content_offset + end_offset);
        }

        AST_RUBY_LITERAL_NODE_T* body_node = ast_ruby_literal_node_init(
          hb_string_from_c_string(body_source),
          body_start,
          body_end,
          hb_array_pointer_new(0, allocator),
          allocator
        );

        hb_array_free(&render_block_body);

        render_block_body = hb_array_pointer_new(1, allocator);
        hb_array_pointer_append(render_block_body, body_node);

        hb_allocator_dealloc(allocator, body_source);
      }
    }
  }

  AST_RUBY_RENDER_KEYWORDS_NODE_T* keywords_node = ast_ruby_render_keywords_node_init(
    partial,
    template_path,
    layout,
    file,
    inline_template,
    body,
    plain,
    html,
    renderable,
    collection,
    object,
    as_name,
    spacer_template,
    formats,
    variants,
    handlers,
    content_type,
    locals,
    state,
    state_location,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  if (!render_block_body) { render_block_body = hb_array_pointer_new(0, allocator); }
  if (!render_block_arguments) { render_block_arguments = hb_array_pointer_new(0, allocator); }

  return ast_erb_render_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    erb_node->analyzed_ruby,
    prism_node,
    keywords_node,
    render_block_body,
    render_block_arguments,
    render_rescue_clause,
    render_else_clause,
    render_ensure_clause,
    render_end_node,
    erb_node->base.location.start,
    erb_node->base.location.end,
    errors,
    allocator
  );
}

static bool is_erb_comment_tag(token_T* tag_opening) {
  if (!tag_opening || hb_string_is_empty(tag_opening->value)) { return false; }

  return hb_string_contains_character(tag_opening->value, '#');
}

static pm_call_node_t* find_branch_render_call(pm_node_t* node, pm_parser_t* parser) {
  while (node) {
    pm_statements_node_t* statements = NULL;

    if (node->type == PM_PROGRAM_NODE) {
      statements = ((pm_program_node_t*) node)->statements;
    } else if (node->type == PM_PARENTHESES_NODE) {
      pm_node_t* body = ((pm_parentheses_node_t*) node)->body;
      if (body && body->type == PM_STATEMENTS_NODE) { statements = (pm_statements_node_t*) body; }
    } else {
      return find_render_call(node, parser);
    }

    if (!statements || statements->body.size != 1) { return NULL; }

    node = statements->body.nodes[0];
  }

  return NULL;
}

static bool is_synthesized_branch(const AST_ERB_CONTENT_NODE_T* erb_node) {
  return !erb_node->analyzed_ruby && !erb_node->parsed && erb_node->valid && is_erb_output_tag(erb_node);
}

static size_t branch_source_offset(const token_T* content, const char* source) {
  size_t offset = content->range.from;
  bool has_added_space = content->value.data[0] == ' ' && source[offset] != ' ';

  return has_added_space ? offset - 1 : offset;
}

static AST_ERB_RENDER_NODE_T* try_transform_synthesized_branch(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context
) {
  if (!erb_node->content || hb_string_is_empty(erb_node->content->value)) { return NULL; }
  if (!hb_string_contains(erb_node->content->value, hb_string("render"))) { return NULL; }

  hb_string_T ruby = erb_node->content->value;
  range_T range = erb_node->content->range;

  pm_options_t* scope_options = build_scope_options_from_context(context, range.from, range.to);
  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser =
    scope_options ? herb_prism_parser_new_with_options(arena, (const uint8_t*) ruby.data, ruby.length, scope_options)
                  : herb_prism_parser_new(arena, (const uint8_t*) ruby.data, ruby.length, context->options);
  pm_node_t* root = pm_parse(parser);

  pm_call_node_t* render_call = find_branch_render_call(root, parser);
  AST_ERB_RENDER_NODE_T* render_node = NULL;

  if (render_call) {
    render_node = create_render_node_from_call(
      erb_node,
      render_call,
      parser,
      context->source_offsets,
      branch_source_offset(erb_node->content, context->source),
      pm_parser_start(parser),
      NULL,
      context->allocator,
      context->options
    );
  }

  pm_parser_free(parser);
  pm_arena_free(arena);
  if (scope_options) { pm_options_free(scope_options); }

  return render_node;
}

static AST_ERB_RENDER_NODE_T* try_transform_content_node(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context
) {
  if (is_synthesized_branch(erb_node)) { return try_transform_synthesized_branch(erb_node, context); }
  if (!erb_node->analyzed_ruby || !erb_node->analyzed_ruby->valid || !erb_node->analyzed_ruby->parsed) { return NULL; }
  if (is_erb_comment_tag(erb_node->tag_opening)) { return NULL; }
  if (token_is_escaped_erb_tag_opening(erb_node->tag_opening)) { return NULL; }

  pm_call_node_t* render_call = find_render_call(erb_node->analyzed_ruby->root, erb_node->analyzed_ruby->parser);
  if (!render_call) { return NULL; }

  size_t erb_content_offset = 0;

  if (erb_node->content) {
    erb_content_offset = source_offsets_offset_at(context->source_offsets, erb_node->content->location.start);
  }

  const uint8_t* erb_content_source = pm_parser_start(erb_node->analyzed_ruby->parser);

  return create_render_node_from_call(
    erb_node,
    render_call,
    erb_node->analyzed_ruby->parser,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    NULL,
    context->allocator,
    context->options
  );
}

static AST_ERB_RENDER_NODE_T* try_transform_block_node(
  AST_ERB_BLOCK_NODE_T* block_node,
  analyze_ruby_context_T* context
) {
  if (!block_node->content || hb_string_is_empty(block_node->content->value)) { return NULL; }
  if (token_is_escaped_erb_tag_opening(block_node->tag_opening)) { return NULL; }
  if (!hb_string_contains(block_node->content->value, hb_string("render"))) { return NULL; }

  const char* ruby_source = block_node->content->value.data;
  size_t ruby_length = block_node->content->value.length;

  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser = herb_prism_parser_new(arena, (const uint8_t*) ruby_source, ruby_length, context->options);
  pm_node_t* root = pm_parse(parser);

  pm_call_node_t* render_call = find_render_call(root, parser);

  if (!render_call) {
    pm_parser_free(parser);
    pm_arena_free(arena);
    return NULL;
  }

  AST_ERB_CONTENT_NODE_T content_view = {
    .base = block_node->base,
    .tag_opening = block_node->tag_opening,
    .content = block_node->content,
    .tag_closing = block_node->tag_closing,
    .analyzed_ruby = NULL,
    .parsed = true,
    .valid = true,
    .prism_node = block_node->prism_node,
  };

  size_t erb_content_offset = 0;

  if (block_node->content) {
    erb_content_offset = source_offsets_offset_at(context->source_offsets, block_node->content->location.start);
  }

  const uint8_t* erb_content_source = pm_parser_start(parser);

  render_block_fields_T block_fields = {
    .block_body = block_node->body,
    .block_arguments = block_node->block_arguments,
    .rescue_clause = block_node->rescue_clause,
    .else_clause = block_node->else_clause,
    .ensure_clause = block_node->ensure_clause,
    .end_node = block_node->end_node,
  };

  AST_ERB_RENDER_NODE_T* render_node = create_render_node_from_call(
    &content_view,
    render_call,
    parser,
    context->source_offsets,
    erb_content_offset,
    erb_content_source,
    &block_fields,
    context->allocator,
    context->options
  );

  pm_parser_free(parser);
  pm_arena_free(arena);

  return render_node;
}

static void release_replaced_node(AST_NODE_T* child, AST_ERB_RENDER_NODE_T* render_node, hb_allocator_T* allocator) {
  if (child->type == AST_ERB_CONTENT_NODE) {
    AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) child;

    if (render_node->analyzed_ruby == erb_node->analyzed_ruby) { erb_node->analyzed_ruby = NULL; }
  } else if (child->type == AST_ERB_BLOCK_NODE) {
    AST_ERB_BLOCK_NODE_T* block_node = (AST_ERB_BLOCK_NODE_T*) child;

    if (render_node->body == block_node->body) { block_node->body = NULL; }
    if (render_node->block_arguments == block_node->block_arguments) { block_node->block_arguments = NULL; }
    if (render_node->rescue_clause == block_node->rescue_clause) { block_node->rescue_clause = NULL; }
    if (render_node->else_clause == block_node->else_clause) { block_node->else_clause = NULL; }
    if (render_node->ensure_clause == block_node->ensure_clause) { block_node->ensure_clause = NULL; }
    if (render_node->end_node == block_node->end_node) { block_node->end_node = NULL; }
  }

  ast_node_free(child, allocator);
}

static void transform_render_nodes_in_array(hb_array_T* array, analyze_ruby_context_T* context) {
  if (!array) { return; }

  for (size_t index = 0; index < hb_array_size(array); index++) {
    AST_NODE_T* child = hb_array_pointer_get(array, index);
    if (!child) { continue; }

    AST_ERB_RENDER_NODE_T* render_node = NULL;

    if (child->type == AST_ERB_CONTENT_NODE) {
      render_node = try_transform_content_node((AST_ERB_CONTENT_NODE_T*) child, context);
    } else if (child->type == AST_ERB_BLOCK_NODE) {
      render_node = try_transform_block_node((AST_ERB_BLOCK_NODE_T*) child, context);
    }

    if (render_node) {
      hb_array_pointer_set(array, index, render_node);
      release_replaced_node(child, render_node, context->allocator);
    }
  }
}

static void transform_render_in_node(const AST_NODE_T* node, analyze_ruby_context_T* context) {
  if (!node || !context) { return; }

  transform_render_nodes_in_array(get_node_children_array(node), context);
}

bool transform_render_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  transform_render_in_node(node, context);

  herb_visit_child_nodes(node, transform_render_nodes, data);

  return false;
}
