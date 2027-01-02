#include "../../include/analyze/action_view/attribute_extraction_helpers.h"
#include "../../include/analyze/action_view/tag_helper_node_builders.h"
#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_array.h"
#include "../../include/lib/hb_buffer.h"
#include "../../include/lib/hb_string.h"
#include "../../include/prism/prism_helpers.h"
#include "../../include/util/html_util.h"
#include "../../include/util/util.h"

#include <prism.h>
#include <prism/internal/integer.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

static char* extract_string_from_prism_node(pm_node_t* node, hb_allocator_T* allocator) {
  const uint8_t* source = NULL;
  size_t length = 0;

  if (node->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol = (pm_symbol_node_t*) node;
    source = pm_string_source(&symbol->unescaped);
    length = pm_string_length(&symbol->unescaped);
  } else if (node->type == PM_STRING_NODE) {
    pm_string_node_t* string_node = (pm_string_node_t*) node;
    source = pm_string_source(&string_node->unescaped);
    length = pm_string_length(&string_node->unescaped);
  } else {
    return NULL;
  }

  return hb_allocator_strndup(allocator, (const char*) source, length);
}

static char* extract_decimal_from_integer_node(pm_integer_node_t* node, hb_allocator_T* allocator) {
  pm_buffer_t* buffer = pm_buffer_new();
  if (!buffer) { return NULL; }

  pm_integer_string(buffer, &node->value);

  hb_string_T value = hb_string_from_data(pm_buffer_value(buffer), pm_buffer_length(buffer));
  if (hb_string_equals(value, hb_string("-0"))) { value = hb_string("0"); }

  char* decimal = hb_allocator_strndup(allocator, value.data, value.length);

  pm_buffer_free(buffer);

  return decimal;
}

static void compute_position_pair(
  const pm_location_t* location,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  position_T* out_start,
  position_T* out_end
) {
  *out_start = prism_location_to_position_with_offset(location, source_offsets, erb_content_offset, source);
  pm_location_t end_location = { .start = herb_prism_location_end(*location), .length = 0 };
  *out_end = prism_location_to_position_with_offset(&end_location, source_offsets, erb_content_offset, source);
}

static void extract_key_name_location(pm_node_t* key, pm_location_t* out_name_loc) {
  if (key->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol = (pm_symbol_node_t*) key;
    *out_name_loc = symbol->content_loc;
  } else if (key->type == PM_STRING_NODE) {
    pm_string_node_t* string_node = (pm_string_node_t*) key;
    *out_name_loc = string_node->content_loc;
  } else {
    *out_name_loc = key->location;
  }
}

static void compute_separator_info(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  position_T key_end,
  const char** out_separator_string,
  token_type_T* out_separator_type,
  position_T* out_separator_start,
  position_T* out_separator_end
) {
  *out_separator_end =
    prism_location_to_position_with_offset(&assoc->value->location, source_offsets, erb_content_offset, source);

  if (herb_prism_location_assigned(assoc->operator_loc)) {
    *out_separator_string = " => ";
    *out_separator_type = TOKEN_EQUALS;
    *out_separator_start = key_end;
  } else {
    *out_separator_string = ": ";
    *out_separator_type = TOKEN_COLON;

    pm_location_t colon_loc = {
      .start = herb_prism_location_end(assoc->key->location) - 1,
      .length = 0,
    };

    *out_separator_start =
      prism_location_to_position_with_offset(&colon_loc, source_offsets, erb_content_offset, source);
  }
}

static void extract_delimited_locations(
  pm_node_t* node,
  const pm_location_t** out_opening,
  const pm_location_t** out_closing,
  const pm_location_t** out_content
) {
  if (node->type == PM_STRING_NODE) {
    pm_string_node_t* string_node = (pm_string_node_t*) node;
    *out_opening = &string_node->opening_loc;
    *out_closing = &string_node->closing_loc;
    *out_content = &string_node->content_loc;
  } else if (node->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol_node = (pm_symbol_node_t*) node;
    *out_opening = &symbol_node->opening_loc;
    *out_closing = &symbol_node->closing_loc;
    *out_content = &symbol_node->content_loc;
  } else if (node->type == PM_INTERPOLATED_STRING_NODE) {
    pm_interpolated_string_node_t* interpolated_node = (pm_interpolated_string_node_t*) node;
    *out_opening = &interpolated_node->opening_loc;
    *out_closing = &interpolated_node->closing_loc;
    *out_content = NULL;
  } else {
    *out_opening = NULL;
    *out_closing = NULL;
    *out_content = NULL;
  }
}

static void compute_value_positions(
  pm_node_t* value_node,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  position_T* out_value_start,
  position_T* out_value_end,
  position_T* out_content_start,
  position_T* out_content_end,
  bool* out_quoted
) {
  const pm_location_t* opening_loc;
  const pm_location_t* closing_loc;
  const pm_location_t* content_loc;

  extract_delimited_locations(value_node, &opening_loc, &closing_loc, &content_loc);

  if (opening_loc && herb_prism_location_assigned(*opening_loc) && closing_loc
      && herb_prism_location_assigned(*closing_loc)) {
    compute_position_pair(
      &*opening_loc,
      source,
      source_offsets,
      erb_content_offset,
      out_value_start,
      out_content_start
    );

    compute_position_pair(&*closing_loc, source, source_offsets, erb_content_offset, out_content_end, out_value_end);
    *out_quoted = true;
  } else {
    const pm_location_t* fallback_loc = content_loc ? content_loc : &value_node->location;
    compute_position_pair(fallback_loc, source, source_offsets, erb_content_offset, out_value_start, out_value_end);
    *out_content_start = *out_value_start;
    *out_content_end = *out_value_end;
    *out_quoted = false;
  }
}

static void fill_attribute_positions(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  attribute_positions_T* positions
) {
  pm_location_t name_loc;
  extract_key_name_location(assoc->key, &name_loc);
  compute_position_pair(
    &name_loc,
    source,
    source_offsets,
    erb_content_offset,
    &positions->name_start,
    &positions->name_end
  );

  position_T key_end;
  pm_location_t key_end_loc = { .start = herb_prism_location_end(assoc->key->location), .length = 0 };
  key_end = prism_location_to_position_with_offset(&key_end_loc, source_offsets, erb_content_offset, source);

  compute_separator_info(
    assoc,
    source,
    source_offsets,
    erb_content_offset,
    key_end,
    &positions->separator_string,
    &positions->separator_type,
    &positions->separator_start,
    &positions->separator_end
  );

  compute_value_positions(
    assoc->value,
    source,
    source_offsets,
    erb_content_offset,
    &positions->value_start,
    &positions->value_end,
    &positions->content_start,
    &positions->content_end,
    &positions->quoted
  );
}

static void fill_shorthand_positions(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  attribute_positions_T* positions
) {
  pm_location_t name_loc;
  position_T name_start, name_end;

  extract_key_name_location(assoc->key, &name_loc);
  compute_position_pair(&name_loc, source, source_offsets, erb_content_offset, &name_start, &name_end);

  *positions = (attribute_positions_T) {
    .name_start = name_start,
    .name_end = name_end,
    .separator_string = ":",
    .separator_type = TOKEN_COLON,
    .separator_start = name_end,
    .separator_end = name_end,
    .value_start = name_end,
    .value_end = name_end,
    .content_start = name_end,
    .content_end = name_end,
    .quoted = false,
  };
}

static char* build_prefixed_key(const char* prefix, const char* raw_key, hb_allocator_T* allocator) {
  char* dashed_key = convert_underscores_to_dashes(raw_key);
  const char* key = dashed_key ? dashed_key : raw_key;
  size_t prefix_length = strlen(prefix);
  size_t key_length = strlen(key);
  size_t total = prefix_length + 1 + key_length + 1;
  char* result = hb_allocator_alloc(allocator, total);

  if (result) { snprintf(result, total, "%s-%s", prefix, key); }
  if (dashed_key) { free(dashed_key); }

  return result;
}

static bool is_static_string_array(pm_array_node_t* array) {
  if (!array || array->elements.size == 0) { return false; }

  for (size_t i = 0; i < array->elements.size; i++) {
    pm_node_t* element = array->elements.nodes[i];

    if (element->type != PM_STRING_NODE && element->type != PM_SYMBOL_NODE) { return false; }
  }

  return true;
}

static char* join_static_string_array(pm_array_node_t* array, hb_allocator_T* allocator) {
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, 64, allocator);

  for (size_t i = 0; i < array->elements.size; i++) {
    if (i > 0) { hb_buffer_append(&buffer, " "); }

    char* value = extract_string_from_prism_node(array->elements.nodes[i], allocator);

    if (value) {
      hb_buffer_append(&buffer, value);
      hb_allocator_dealloc(allocator, value);
    }
  }

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));

  hb_buffer_free(&buffer);

  return result;
}

static AST_NODE_T* create_attribute_from_value(
  const char* name_string,
  pm_node_t* value_node,
  const uint8_t* source,
  attribute_positions_T* positions,
  hb_allocator_T* allocator,
  bool is_nested
) {
  if (value_node->type == PM_ARRAY_NODE && !is_nested && is_static_string_array((pm_array_node_t*) value_node)) {
    char* joined = join_static_string_array((pm_array_node_t*) value_node, allocator);
    if (!joined) { return NULL; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute =
      create_html_attribute_node_precise(name_string, joined, positions, allocator);
    hb_allocator_dealloc(allocator, joined);

    return (AST_NODE_T*) attribute;
  }

  if (value_node->type == PM_SYMBOL_NODE || value_node->type == PM_STRING_NODE) {
    char* value_string = extract_string_from_prism_node(value_node, allocator);
    if (!value_string) { return NULL; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute =
      create_html_attribute_node_precise(name_string, value_string, positions, allocator);
    hb_allocator_dealloc(allocator, value_string);

    return (AST_NODE_T*) attribute;
  } else if (value_node->type == PM_TRUE_NODE) {
    if (is_action_view_boolean_attribute(hb_string((char*) name_string))) {
      return (AST_NODE_T*) create_html_attribute_node_precise(name_string, NULL, positions, allocator);
    }

    return (AST_NODE_T*) create_html_attribute_node_precise(name_string, "true", positions, allocator);
  } else if (value_node->type == PM_FALSE_NODE) {
    if (is_action_view_boolean_attribute(hb_string((char*) name_string))) { return NULL; }

    return (AST_NODE_T*) create_html_attribute_node_precise(name_string, "false", positions, allocator);
  } else if (value_node->type == PM_INTEGER_NODE) {
    char* value_string = extract_decimal_from_integer_node((pm_integer_node_t*) value_node, allocator);
    if (!value_string) { return NULL; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute =
      create_html_attribute_node_precise(name_string, value_string, positions, allocator);
    hb_allocator_dealloc(allocator, value_string);

    return (AST_NODE_T*) attribute;
  } else if (value_node->type == PM_INTERPOLATED_STRING_NODE) {
    return (AST_NODE_T*) create_html_attribute_with_interpolated_value(
      name_string,
      (pm_interpolated_string_node_t*) value_node,
      source,
      positions,
      allocator
    );
  } else {
    size_t value_length = value_node->location.length;
    char* raw_content =
      hb_allocator_strndup(allocator, (const char*) (source + value_node->location.start), value_length);

    if (raw_content && herb_prism_location_assigned(value_node->location)) {
      char* ruby_content = raw_content;
      hb_buffer_T wrapper;
      bool wrapped = false;

      if (!is_nested && is_action_view_boolean_attribute(hb_string((char*) name_string))) {
        AST_NODE_T* conditional_attribute =
          create_conditional_boolean_attribute(name_string, raw_content, positions, allocator);

        hb_allocator_dealloc(allocator, raw_content);

        return conditional_attribute;
      }

      if (!is_nested && strcmp(name_string, "class") == 0
          && (value_node->type == PM_HASH_NODE || value_node->type == PM_ARRAY_NODE)) {
        hb_buffer_init(&wrapper, value_length + 16, allocator);
        hb_buffer_append(&wrapper, "token_list(");
        hb_buffer_append(&wrapper, raw_content);
        hb_buffer_append(&wrapper, ")");

        ruby_content = hb_buffer_value(&wrapper);
        wrapped = true;
      }

      // Rails calls .to_json on non-string/symbol values inside data:/aria: hashes
      if (is_nested) {
        hb_buffer_init(&wrapper, value_length + 64, allocator);
        hb_buffer_append(&wrapper, "::Herb::Engine.nested_attribute_value(");
        hb_buffer_append(&wrapper, raw_content);
        hb_buffer_append(&wrapper, ")");

        ruby_content = hb_buffer_value(&wrapper);
        wrapped = true;
      }

      AST_HTML_ATTRIBUTE_NODE_T* attribute =
        create_html_attribute_with_ruby_literal_precise(name_string, ruby_content, positions, allocator);

      if (wrapped) { hb_buffer_free(&wrapper); }

      hb_allocator_dealloc(allocator, raw_content);

      return (AST_NODE_T*) attribute;
    }

    return NULL;
  }
}

static const char* get_attribute_name_string(AST_HTML_ATTRIBUTE_NODE_T* attribute) {
  if (!attribute || !attribute->name || !attribute->name->children) { return NULL; }
  if (hb_array_size(attribute->name->children) == 0) { return NULL; }

  AST_NODE_T* first_child = (AST_NODE_T*) hb_array_pointer_get(attribute->name->children, 0);
  if (!first_child || first_child->type != AST_LITERAL_NODE) { return NULL; }

  AST_LITERAL_NODE_T* literal = (AST_LITERAL_NODE_T*) first_child;
  return (const char*) literal->content.data;
}

static bool is_method_receiver_without_parentheses(pm_node_t* node) {
  switch (node->type) {
    case PM_CLASS_VARIABLE_READ_NODE:
    case PM_CONSTANT_PATH_NODE:
    case PM_CONSTANT_READ_NODE:
    case PM_GLOBAL_VARIABLE_READ_NODE:
    case PM_HASH_NODE:
    case PM_INSTANCE_VARIABLE_READ_NODE:
    case PM_INTERPOLATED_STRING_NODE:
    case PM_LOCAL_VARIABLE_READ_NODE:
    case PM_NIL_NODE:
    case PM_PARENTHESES_NODE:
    case PM_SELF_NODE: return true;

    case PM_CALL_NODE: {
      pm_call_node_t* call = (pm_call_node_t*) node;

      if (PM_NODE_FLAG_P(node, PM_CALL_NODE_FLAGS_ATTRIBUTE_WRITE)) { return false; }

      return !call->receiver || herb_prism_location_assigned(call->call_operator_loc)
          || herb_prism_location_assigned(call->opening_loc);
    }

    default: return false;
  }
}

static char* expression_as_receiver(pm_node_t* node, const uint8_t* source, hb_allocator_T* allocator) {
  const char* node_source = (const char*) (source + node->location.start);

  if (is_method_receiver_without_parentheses(node)) {
    return hb_allocator_strndup(allocator, node_source, node->location.length);
  }

  hb_buffer_T buffer;
  if (!hb_buffer_init(&buffer, node->location.length + 3, allocator)) { return NULL; }

  hb_buffer_append(&buffer, "(");
  hb_buffer_append_with_length(&buffer, node_source, node->location.length);
  hb_buffer_append(&buffer, ")");

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));
  hb_buffer_free(&buffer);

  return result;
}

static pm_node_list_t* find_option_elements(pm_call_node_t* call_node) {
  if (!call_node || !call_node->arguments) { return NULL; }

  pm_node_list_t* arguments = &call_node->arguments->arguments;
  if (arguments->size == 0) { return NULL; }

  pm_node_t* last_argument = arguments->nodes[arguments->size - 1];

  switch (last_argument->type) {
    case PM_KEYWORD_HASH_NODE: return &((pm_keyword_hash_node_t*) last_argument)->elements;
    case PM_HASH_NODE: return &((pm_hash_node_t*) last_argument)->elements;
    default: return NULL;
  }
}

static pm_node_t* option_element_value(pm_node_t* element, const char* option_name, hb_allocator_T* allocator) {
  if (element->type != PM_ASSOC_NODE) { return NULL; }

  pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
  char* key = extract_string_from_prism_node(assoc->key, allocator);
  if (!key) { return NULL; }

  bool matches = strcmp(key, option_name) == 0;
  hb_allocator_dealloc(allocator, key);

  return matches ? assoc->value : NULL;
}

static pm_node_t* find_option_value(pm_call_node_t* call_node, const char* option_name, hb_allocator_T* allocator) {
  pm_node_list_t* elements = find_option_elements(call_node);
  if (!elements) { return NULL; }

  for (size_t index = 0; index < elements->size; index++) {
    pm_node_t* value = option_element_value(elements->nodes[index], option_name, allocator);
    if (value) { return value; }
  }

  return NULL;
}

typedef struct {
  const char* name;
  size_t first_folded_argument;
  size_t options_start;
  bool skips_keyword_hash;
  const char* const* source_options;
} helper_arguments_T;

static const char* const IMAGE_TAG_SOURCE_OPTIONS[] = { "size", "skip_pipeline", NULL };
static const char* const ASSET_TAG_SOURCE_OPTIONS[] = { "extname", "host", "protocol", "skip_pipeline", NULL };

static const helper_arguments_T HELPER_ARGUMENTS[] = {
  { .name = "content_tag", .first_folded_argument = 1, .options_start = 2, .skips_keyword_hash = true },
  { .name = "image_tag", .first_folded_argument = 1, .options_start = 1, .source_options = IMAGE_TAG_SOURCE_OPTIONS },
  { .name = "javascript_include_tag",
    .first_folded_argument = 1,
    .options_start = 1,
    .source_options = ASSET_TAG_SOURCE_OPTIONS },
  { .name = "javascript_tag", .first_folded_argument = 0, .options_start = 1, .skips_keyword_hash = true },
  { .name = "link_to", .first_folded_argument = 0, .options_start = 2 },
  { .name = "stylesheet_link_tag",
    .first_folded_argument = 1,
    .options_start = 1,
    .source_options = ASSET_TAG_SOURCE_OPTIONS },
  { .name = "tag", .first_folded_argument = 0, .options_start = 1, .skips_keyword_hash = true },
  { .name = "turbo_frame_tag", .first_folded_argument = 0, .options_start = 1 },
};

static bool find_helper_arguments(
  const pm_call_node_t* call_node,
  const char* helper_name,
  helper_arguments_T* helper_arguments
) {
  size_t count = sizeof(HELPER_ARGUMENTS) / sizeof(HELPER_ARGUMENTS[0]);

  for (size_t index = 0; index < count; index++) {
    if (strcmp(HELPER_ARGUMENTS[index].name, helper_name) != 0) { continue; }

    *helper_arguments = HELPER_ARGUMENTS[index];

    if (strcmp(helper_name, "link_to") == 0 && call_node->block && call_node->block->type == PM_BLOCK_NODE) {
      helper_arguments->options_start = 1;
    }

    return true;
  }

  return false;
}

static bool is_source_option(const helper_arguments_T* helper_arguments, const char* option_name) {
  if (!helper_arguments->source_options) { return false; }

  for (const char* const* option = helper_arguments->source_options; *option; option++) {
    if (strcmp(*option, option_name) == 0) { return true; }
  }

  return false;
}

static bool value_folds_heredocs(const pm_node_t* value, const uint8_t* source, bool is_nested) {
  if (!herb_prism_node_contains_heredoc(value, source)) { return true; }

  switch (value->type) {
    case PM_STRING_NODE: return true;
    case PM_ARRAY_NODE: return !is_nested && is_static_string_array((pm_array_node_t*) value);

    case PM_INTERPOLATED_STRING_NODE: {
      const pm_node_list_t* parts = &((const pm_interpolated_string_node_t*) value)->parts;

      for (size_t index = 0; index < parts->size; index++) {
        const pm_node_t* part = parts->nodes[index];

        if (part->type == PM_STRING_NODE) { continue; }
        if (part->type != PM_EMBEDDED_STATEMENTS_NODE) { return false; }
        if (herb_prism_node_contains_heredoc(part, source)) { return false; }
      }

      return true;
    }

    default: return false;
  }
}

static bool options_fold_heredocs(
  const pm_node_list_t* elements,
  const helper_arguments_T* helper_arguments,
  const uint8_t* source,
  bool is_nested,
  hb_allocator_T* allocator
) {
  for (size_t index = 0; index < elements->size; index++) {
    const pm_node_t* element = elements->nodes[index];

    if (!herb_prism_node_contains_heredoc(element, source)) { continue; }
    if (element->type != PM_ASSOC_NODE) { return false; }

    const pm_assoc_node_t* assoc = (const pm_assoc_node_t*) element;
    if (herb_prism_node_contains_heredoc(assoc->key, source)) { return false; }

    char* key = extract_string_from_prism_node(assoc->key, allocator);
    if (!key) { return false; }

    bool is_source = !is_nested && is_source_option(helper_arguments, key);
    bool is_prefix = !is_nested && (strcmp(key, "data") == 0 || strcmp(key, "aria") == 0);
    hb_allocator_dealloc(allocator, key);

    if (is_source) { return false; }

    if (is_prefix && assoc->value->type == PM_HASH_NODE) {
      const pm_node_list_t* nested = &((const pm_hash_node_t*) assoc->value)->elements;
      if (!options_fold_heredocs(nested, helper_arguments, source, true, allocator)) { return false; }
    } else if (!value_folds_heredocs(assoc->value, source, is_nested)) {
      return false;
    }
  }

  return true;
}

static bool block_folds_heredocs(const pm_node_t* block, const uint8_t* source) {
  if (!herb_prism_node_contains_heredoc(block, source)) { return true; }
  if (block->type != PM_BLOCK_NODE) { return false; }

  const pm_block_node_t* block_node = (const pm_block_node_t*) block;

  if (herb_prism_node_contains_heredoc(block_node->parameters, source)) { return false; }
  if (!block_node->body || block_node->body->type != PM_STATEMENTS_NODE) { return false; }

  const pm_node_list_t* statements = &((const pm_statements_node_t*) block_node->body)->body;

  return statements->size == 1 && statements->nodes[0]->type == PM_STRING_NODE;
}

bool call_folds_heredocs(
  const pm_call_node_t* call_node,
  const char* helper_name,
  const uint8_t* source,
  hb_allocator_T* allocator
) {
  if (!herb_prism_node_contains_heredoc((const pm_node_t*) call_node, source)) { return true; }

  helper_arguments_T helper_arguments;

  if (!find_helper_arguments(call_node, helper_name, &helper_arguments)) { return false; }
  if (herb_prism_node_contains_heredoc(call_node->receiver, source)) { return false; }
  if (!block_folds_heredocs(call_node->block, source)) { return false; }
  if (!call_node->arguments) { return true; }

  const pm_node_list_t* arguments = &call_node->arguments->arguments;

  for (size_t index = 0; index < arguments->size; index++) {
    const pm_node_t* argument = arguments->nodes[index];
    bool is_last = index == arguments->size - 1;

    if (!herb_prism_node_contains_heredoc(argument, source)) { continue; }

    const pm_node_list_t* options = NULL;

    if (is_last && argument->type == PM_KEYWORD_HASH_NODE
        && (index >= helper_arguments.options_start || helper_arguments.skips_keyword_hash)) {
      options = &((const pm_keyword_hash_node_t*) argument)->elements;
    } else if (is_last && argument->type == PM_HASH_NODE && index >= helper_arguments.options_start) {
      options = &((const pm_hash_node_t*) argument)->elements;
    }

    if (options) {
      if (!options_fold_heredocs(options, &helper_arguments, source, false, allocator)) { return false; }
      continue;
    }

    if (argument->type != PM_STRING_NODE) { return false; }
    if (index < helper_arguments.first_folded_argument || index >= helper_arguments.options_start) { return false; }
  }

  return true;
}

static size_t count_option(pm_call_node_t* call_node, const char* option_name, hb_allocator_T* allocator) {
  pm_node_list_t* elements = find_option_elements(call_node);
  if (!elements) { return 0; }

  size_t count = 0;

  for (size_t index = 0; index < elements->size; index++) {
    if (option_element_value(elements->nodes[index], option_name, allocator)) { count++; }
  }

  return count;
}

static bool option_contains_heredoc(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  hb_allocator_T* allocator
) {
  pm_node_t* value = find_option_value(call_node, option_name, allocator);

  return value && herb_prism_node_contains_heredoc(value, source);
}

static bool converted_option_resolves_at_render_time(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  const char* attribute_name,
  hb_allocator_T* allocator
) {
  return count_option(call_node, option_name, allocator) > 1 || find_option_value(call_node, attribute_name, allocator)
      || option_contains_heredoc(call_node, source, option_name, allocator);
}

bool link_to_resolves_at_render_time(pm_call_node_t* call_node, const uint8_t* source, hb_allocator_T* allocator) {
  if (find_option_value(call_node, "remote", allocator)
      && converted_option_resolves_at_render_time(call_node, source, "remote", "data-remote", allocator)) {
    return true;
  }

  if (!find_option_value(call_node, "method", allocator)) { return false; }

  return converted_option_resolves_at_render_time(call_node, source, "method", "data-method", allocator)
      || count_option(call_node, "rel", allocator) > 1 || option_contains_heredoc(call_node, source, "rel", allocator);
}

char* extract_dynamic_option_as_receiver(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  hb_allocator_T* allocator
) {
  pm_node_t* value = find_option_value(call_node, option_name, allocator);
  if (!value) { return NULL; }

  switch (value->type) {
    case PM_ARRAY_NODE:
    case PM_FALSE_NODE:
    case PM_IMPLICIT_NODE:
    case PM_INTEGER_NODE:
    case PM_STRING_NODE:
    case PM_SYMBOL_NODE:
    case PM_TRUE_NODE: return NULL;

    default: break;
  }

  return expression_as_receiver(value, source, allocator);
}

void resolve_nonce_attribute(hb_array_T* attributes, hb_allocator_T* allocator) {
  if (!attributes) { return; }

  for (size_t index = 0; index < hb_array_size(attributes); index++) {
    AST_NODE_T* node = hb_array_pointer_get(attributes, index);
    if (!node || node->type != AST_HTML_ATTRIBUTE_NODE) { continue; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute = (AST_HTML_ATTRIBUTE_NODE_T*) node;
    const char* name = get_attribute_name_string(attribute);
    if (!name || strcmp(name, "nonce") != 0) { continue; }

    if (!attribute->value || !attribute->value->children) { continue; }
    if (hb_array_size(attribute->value->children) == 0) { continue; }

    AST_NODE_T* value_child = (AST_NODE_T*) hb_array_pointer_get(attribute->value->children, 0);
    if (!value_child || value_child->type != AST_LITERAL_NODE) { continue; }

    AST_LITERAL_NODE_T* literal = (AST_LITERAL_NODE_T*) value_child;

    if (hb_string_equals(literal->content, hb_string("true"))) {
      AST_RUBY_LITERAL_NODE_T* ruby_node = ast_ruby_literal_node_init(
        hb_string_from_c_string("content_security_policy_nonce"),
        attribute->value->base.location.start,
        attribute->value->base.location.end,
        hb_array_pointer_new(0, allocator),
        allocator
      );

      for (size_t child = 0; child < hb_array_size(attribute->value->children); child++) {
        ast_node_free(hb_array_pointer_get(attribute->value->children, child), allocator);
      }

      attribute->value->children->size = 0;
      hb_array_pointer_append(attribute->value->children, (AST_NODE_T*) ruby_node);

      return;
    }

    if (hb_string_equals(literal->content, hb_string("false"))) {
      hb_array_remove(attributes, index);
      ast_node_free(node, allocator);

      return;
    }
  }
}

static bool is_escape_option(const pm_assoc_node_t* assoc) {
  if (!assoc->key || assoc->key->type != PM_SYMBOL_NODE) { return false; }

  const pm_string_t* name = &((const pm_symbol_node_t*) assoc->key)->unescaped;

  return pm_string_length(name) == strlen("escape") && memcmp(pm_string_source(name), "escape", strlen("escape")) == 0;
}

static const pm_node_t* unwrap_parentheses(const pm_node_t* node) {
  while (node && node->type == PM_PARENTHESES_NODE) {
    const pm_node_t* body = ((const pm_parentheses_node_t*) node)->body;
    if (!body || body->type != PM_STATEMENTS_NODE) { return body; }

    const pm_statements_node_t* statements = (const pm_statements_node_t*) body;
    if (statements->body.size == 0) { return NULL; }

    node = statements->body.nodes[statements->body.size - 1];
  }

  return node;
}

static bool has_leading_statements(const pm_node_t* node) {
  while (node && node->type == PM_PARENTHESES_NODE) {
    const pm_node_t* body = ((const pm_parentheses_node_t*) node)->body;
    if (!body || body->type != PM_STATEMENTS_NODE) { return false; }

    const pm_statements_node_t* statements = (const pm_statements_node_t*) body;
    if (statements->body.size != 1) { return statements->body.size > 1; }

    node = statements->body.nodes[0];
  }

  return false;
}

static const char* mapped_attribute_name(const helper_registry_entry_T* helper, const char* option_name) {
  if (!helper) { return NULL; }

  for (size_t i = 0; i < helper->options_count; i++) {
    const helper_option_T* option = &helper->options[i];

    if (!option->maps_to || strchr(option->maps_to, '*')) { continue; }
    if (strcmp(option->name, option_name) == 0) { return option->maps_to; }
  }

  return NULL;
}

AST_NODE_T* extract_html_attribute_from_assoc(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  if (!assoc) { return NULL; }

  char* name_string = extract_string_from_prism_node(assoc->key, allocator);
  if (!name_string) { return NULL; }

  if (is_escape_option(assoc)) {
    hb_allocator_dealloc(allocator, name_string);
    return NULL;
  }

  if (!assoc->value) {
    hb_allocator_dealloc(allocator, name_string);
    return NULL;
  }

  if (assoc->value->type == PM_IMPLICIT_NODE) {
    attribute_positions_T positions;
    fill_shorthand_positions(assoc, source, source_offsets, erb_content_offset, &positions);

    AST_NODE_T* attribute;

    if (is_action_view_boolean_attribute(hb_string(name_string))) {
      attribute = create_conditional_boolean_attribute(name_string, name_string, &positions, allocator);
    } else {
      attribute = (AST_NODE_T*) create_html_attribute_with_ruby_literal(
        name_string,
        name_string,
        positions.name_start,
        positions.name_start,
        allocator
      );
    }

    hb_allocator_dealloc(allocator, name_string);

    return attribute;
  }

  if ((strcmp(name_string, "data") == 0 || strcmp(name_string, "aria") == 0) && assoc->value->type == PM_HASH_NODE) {
    hb_allocator_dealloc(allocator, name_string);
    return NULL;
  }

  attribute_positions_T positions;
  fill_attribute_positions(assoc, source, source_offsets, erb_content_offset, &positions);

  AST_NODE_T* attribute_node =
    create_attribute_from_value(name_string, assoc->value, source, &positions, allocator, false);

  hb_allocator_dealloc(allocator, name_string);

  return attribute_node;
}

typedef enum {
  OPTION_ABSENT,
  OPTION_PRESENT,
  OPTION_DYNAMIC,
} option_presence_T;

typedef struct {
  const uint8_t* source;
  const source_offsets_T* source_offsets;
  size_t erb_content_offset;
  hb_allocator_T* allocator;
} extraction_context_T;

typedef struct {
  pm_assoc_node_t* method;
  pm_assoc_node_t* remote;
  pm_assoc_node_t* rel;
  const char* method_name;
  const char* remote_name;
  bool has_splat;
} link_options_T;

static option_presence_T option_presence(const pm_assoc_node_t* assoc) {
  const pm_node_t* value = assoc ? unwrap_parentheses(assoc->value) : NULL;
  if (!value) { return OPTION_ABSENT; }

  switch (value->type) {
    case PM_FALSE_NODE:
    case PM_NIL_NODE: return OPTION_ABSENT;

    case PM_ARRAY_NODE:
    case PM_FLOAT_NODE:
    case PM_HASH_NODE:
    case PM_INTEGER_NODE:
    case PM_INTERPOLATED_STRING_NODE:
    case PM_INTERPOLATED_SYMBOL_NODE:
    case PM_STRING_NODE:
    case PM_SYMBOL_NODE:
    case PM_TRUE_NODE: return OPTION_PRESENT;

    default: return OPTION_DYNAMIC;
  }
}

static option_presence_T nofollow_presence(const pm_assoc_node_t* method, hb_allocator_T* allocator) {
  option_presence_T presence = option_presence(method);
  if (presence != OPTION_PRESENT) { return presence; }

  pm_node_t* value = (pm_node_t*) unwrap_parentheses(method->value);
  if (value->type == PM_TRUE_NODE || value->type == PM_INTEGER_NODE) { return OPTION_PRESENT; }

  char* name = extract_string_from_prism_node(value, allocator);
  if (!name) { return OPTION_DYNAMIC; }

  bool is_get = strcasecmp(name, "get") == 0;
  hb_allocator_dealloc(allocator, name);

  return is_get ? OPTION_ABSENT : OPTION_PRESENT;
}

static link_options_T find_link_options(
  const pm_node_list_t* elements,
  const helper_registry_entry_T* helper,
  hb_allocator_T* allocator
) {
  link_options_T options = {
    .method_name = mapped_attribute_name(helper, "method"),
    .remote_name = mapped_attribute_name(helper, "remote"),
  };

  for (size_t index = 0; index < elements->size; index++) {
    pm_node_t* element = elements->nodes[index];

    if (element->type == PM_ASSOC_SPLAT_NODE) { options.has_splat = true; }
    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    char* key = extract_string_from_prism_node(assoc->key, allocator);
    if (!key) { continue; }

    if (options.method_name && strcmp(key, "method") == 0) { options.method = assoc; }
    if (options.remote_name && strcmp(key, "remote") == 0) { options.remote = assoc; }
    if (options.method_name && strcmp(key, "rel") == 0) { options.rel = assoc; }

    hb_allocator_dealloc(allocator, key);
  }

  return options;
}

static void fill_option_positions(
  pm_assoc_node_t* assoc,
  const extraction_context_T* context,
  attribute_positions_T* positions
) {
  if (assoc->value->type == PM_IMPLICIT_NODE) {
    fill_shorthand_positions(assoc, context->source, context->source_offsets, context->erb_content_offset, positions);
  } else {
    fill_attribute_positions(assoc, context->source, context->source_offsets, context->erb_content_offset, positions);
  }
}

static pm_node_t* option_value(pm_assoc_node_t* assoc) {
  if (assoc->value->type == PM_IMPLICIT_NODE) { return ((pm_implicit_node_t*) assoc->value)->value; }

  return assoc->value;
}

static char* option_value_source(pm_assoc_node_t* assoc, const extraction_context_T* context) {
  if (assoc->value->type == PM_IMPLICIT_NODE) { return extract_string_from_prism_node(assoc->key, context->allocator); }

  return hb_allocator_strndup(
    context->allocator,
    (const char*) (context->source + assoc->value->location.start),
    assoc->value->location.length
  );
}

static void append_option_attribute(
  hb_array_T* attributes,
  AST_NODE_T* attribute,
  pm_assoc_node_t* assoc,
  attribute_positions_T* positions,
  bool is_conditional,
  const extraction_context_T* context
) {
  if (!attribute) { return; }

  if (is_conditional) {
    char* condition = option_value_source(assoc, context);
    attribute = create_conditional_attribute(attribute, condition, positions, context->allocator);
    hb_allocator_dealloc(context->allocator, condition);
  }

  hb_array_pointer_append(attributes, attribute);
}

static void append_remote_attribute(
  hb_array_T* attributes,
  const link_options_T* options,
  const extraction_context_T* context
) {
  bool has_statements = has_leading_statements(options->remote->value);
  if (option_presence(options->remote) == OPTION_ABSENT && !has_statements) { return; }

  attribute_positions_T positions;
  fill_option_positions(options->remote, context, &positions);

  AST_NODE_T* attribute =
    (AST_NODE_T*) create_html_attribute_node_precise(options->remote_name, "true", &positions, context->allocator);

  const pm_node_t* value = unwrap_parentheses(options->remote->value);
  bool is_conditional =
    has_statements || (value->type != PM_STRING_NODE && !PM_NODE_FLAG_P(value, PM_NODE_FLAG_STATIC_LITERAL));

  append_option_attribute(attributes, attribute, options->remote, &positions, is_conditional, context);
}

static void append_method_attribute(
  hb_array_T* attributes,
  const link_options_T* options,
  const extraction_context_T* context
) {
  option_presence_T presence = option_presence(options->method);
  if (presence == OPTION_ABSENT && !has_leading_statements(options->method->value)) { return; }

  attribute_positions_T positions;
  fill_option_positions(options->method, context, &positions);

  AST_NODE_T* attribute = NULL;

  if (options->method->value->type == PM_IMPLICIT_NODE) {
    char* source = option_value_source(options->method, context);

    attribute = (AST_NODE_T*)
      create_html_attribute_with_ruby_literal_precise(options->method_name, source, &positions, context->allocator);

    hb_allocator_dealloc(context->allocator, source);
  } else {
    attribute = create_attribute_from_value(
      options->method_name,
      options->method->value,
      context->source,
      &positions,
      context->allocator,
      false
    );
  }

  bool is_conditional = presence != OPTION_PRESENT;

  append_option_attribute(attributes, attribute, options->method, &positions, is_conditional, context);
}

static void append_nofollow_attribute(
  hb_array_T* attributes,
  const link_options_T* options,
  const extraction_context_T* context
) {
  option_presence_T presence = nofollow_presence(options->method, context->allocator);
  if (presence == OPTION_ABSENT) { return; }

  hb_allocator_T* allocator = context->allocator;
  attribute_positions_T positions;
  fill_option_positions(options->method, context, &positions);

  position_T start = positions.name_start;
  AST_NODE_T* attribute = (AST_NODE_T*) create_html_attribute_node("rel", "nofollow", start, start, allocator);

  if (attribute && presence == OPTION_DYNAMIC) {
    char* receiver = options->method->value->type == PM_IMPLICIT_NODE
                     ? option_value_source(options->method, context)
                     : expression_as_receiver(option_value(options->method), context->source, allocator);

    hb_buffer_T condition;
    hb_buffer_init(&condition, strlen(receiver) + 48, allocator);
    hb_buffer_append(&condition, "(");
    hb_buffer_append(&condition, receiver);
    hb_buffer_append(&condition, " || \"get\").to_s.downcase != \"get\"");

    attribute = create_conditional_attribute(attribute, hb_buffer_value(&condition), &positions, allocator);

    hb_buffer_free(&condition);
    hb_allocator_dealloc(allocator, receiver);
  }

  if (attribute) { hb_array_pointer_append(attributes, attribute); }
}

static bool is_blank(const char* string) {
  return string[strspn(string, " \t\n\v\f\r")] == '\0';
}

static AST_NODE_T* create_merged_rel_attribute(const link_options_T* options, const extraction_context_T* context) {
  hb_allocator_T* allocator = context->allocator;
  attribute_positions_T positions;
  fill_option_positions(options->rel, context, &positions);

  hb_buffer_T buffer;
  AST_NODE_T* attribute = NULL;
  pm_node_t* value = option_value(options->rel);
  char* rel = extract_string_from_prism_node(value, allocator);

  if (rel && nofollow_presence(options->method, allocator) == OPTION_PRESENT) {
    hb_buffer_init(&buffer, strlen(rel) + 16, allocator);

    if (!is_blank(rel)) { hb_buffer_append(&buffer, rel); }

    if (!strstr(rel, "nofollow")) {
      if (!is_blank(rel)) { hb_buffer_append(&buffer, " "); }
      hb_buffer_append(&buffer, "nofollow");
    }

    attribute =
      (AST_NODE_T*) create_html_attribute_node_precise("rel", hb_buffer_value(&buffer), &positions, allocator);
  } else {
    char* rel_source = option_value_source(options->rel, context);
    char* method_source = option_value_source(options->method, context);

    hb_buffer_init(&buffer, strlen(rel_source) + strlen(method_source) + 224, allocator);
    hb_buffer_append(&buffer, "[");
    hb_buffer_append(&buffer, rel_source);
    hb_buffer_append(&buffer, ", ");
    hb_buffer_append(&buffer, method_source);
    hb_buffer_append(&buffer, "].then { |rel, method| (method || \"get\").to_s.downcase == \"get\" || ");
    hb_buffer_append(&buffer, "rel.to_s.include?(\"nofollow\") ? ");
    hb_buffer_append(&buffer, rel ? "rel : " : "(rel.is_a?(Array) ? rel.join(\" \") : rel) : ");
    hb_buffer_append(&buffer, "rel.blank? ? \"nofollow\" : \"#{rel} nofollow\" }");

    attribute = (AST_NODE_T*)
      create_html_attribute_with_ruby_literal_precise("rel", hb_buffer_value(&buffer), &positions, allocator);

    hb_allocator_dealloc(allocator, rel_source);
    hb_allocator_dealloc(allocator, method_source);
  }

  hb_buffer_free(&buffer);
  if (rel) { hb_allocator_dealloc(allocator, rel); }

  return attribute;
}

static bool append_link_option(
  hb_array_T* attributes,
  pm_assoc_node_t* assoc,
  const char* key,
  const link_options_T* options,
  const extraction_context_T* context
) {
  if (options->method && strcmp(key, "method") == 0) {
    if (options->has_splat && assoc == options->method) { append_method_attribute(attributes, options, context); }

    return true;
  }

  if (options->remote && strcmp(key, "remote") == 0) {
    if (options->has_splat && assoc == options->remote) { append_remote_attribute(attributes, options, context); }

    return true;
  }

  if (assoc == options->rel && nofollow_presence(options->method, context->allocator) != OPTION_ABSENT) {
    AST_NODE_T* attribute = create_merged_rel_attribute(options, context);
    if (attribute) { hb_array_pointer_append(attributes, attribute); }

    return true;
  }

  return false;
}

static void append_trailing_link_options(
  hb_array_T* attributes,
  const link_options_T* options,
  const extraction_context_T* context
) {
  if (options->remote && !options->has_splat) { append_remote_attribute(attributes, options, context); }
  if (options->method && !options->rel) { append_nofollow_attribute(attributes, options, context); }
  if (options->method && !options->has_splat) { append_method_attribute(attributes, options, context); }
}

hb_array_T* extract_html_attributes_from_keyword_hash(
  pm_keyword_hash_node_t* keyword_hash,
  const helper_registry_entry_T* helper,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  if (!keyword_hash) { return NULL; }

  hb_array_T* attributes = hb_array_pointer_new(8, allocator);
  if (!attributes) { return NULL; }

  link_options_T link_options = find_link_options(&keyword_hash->elements, helper, allocator);
  extraction_context_T context = {
    .source = source,
    .source_offsets = source_offsets,
    .erb_content_offset = erb_content_offset,
    .allocator = allocator,
  };

  for (size_t i = 0; i < keyword_hash->elements.size; i++) {
    pm_node_t* element = keyword_hash->elements.nodes[i];

    if (element->type == PM_ASSOC_SPLAT_NODE) {
      pm_assoc_splat_node_t* splat = (pm_assoc_splat_node_t*) element;

      if (splat->value) {
        size_t value_length = splat->value->location.length;
        char* value_source =
          hb_allocator_strndup(allocator, (const char*) (source + splat->value->location.start), value_length);

        if (value_source) {
          hb_buffer_T wrapped;
          hb_buffer_init(&wrapped, value_length + 32, allocator);
          hb_buffer_append(&wrapped, "tag.attributes({**");
          hb_buffer_append(&wrapped, value_source);
          hb_buffer_append(&wrapped, "})");

          position_T splat_start =
            prism_location_to_position_with_offset(&splat->base.location, source_offsets, erb_content_offset, source);

          AST_RUBY_HTML_ATTRIBUTES_SPLAT_NODE_T* splat_node = ast_ruby_html_attributes_splat_node_init(
            hb_string_from_c_string(hb_buffer_value(&wrapped)),
            HB_STRING_EMPTY,
            splat_start,
            splat_start,
            hb_array_pointer_new(0, allocator),
            allocator
          );

          if (splat_node) { hb_array_pointer_append(attributes, (AST_NODE_T*) splat_node); }

          hb_buffer_free(&wrapped);
          hb_allocator_dealloc(allocator, value_source);
        }
      }
    } else if (element->type == PM_ASSOC_NODE) {
      pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;

      char* key_string = extract_string_from_prism_node(assoc->key, allocator);

      if (key_string && (strcmp(key_string, "data") == 0 || strcmp(key_string, "aria") == 0)
          && assoc->value->type == PM_HASH_NODE) {
        pm_hash_node_t* hash = (pm_hash_node_t*) assoc->value;

        for (size_t j = 0; j < hash->elements.size; j++) {
          pm_node_t* hash_element = hash->elements.nodes[j];

          if (hash_element->type == PM_ASSOC_SPLAT_NODE) {
            pm_assoc_splat_node_t* splat = (pm_assoc_splat_node_t*) hash_element;

            if (splat->value) {
              size_t value_length = splat->value->location.length;
              char* value_source =
                hb_allocator_strndup(allocator, (const char*) (source + splat->value->location.start), value_length);

              if (value_source) {
                hb_buffer_T wrapped;
                hb_buffer_init(&wrapped, value_length + 48, allocator);
                hb_buffer_append(&wrapped, "tag.attributes(");
                hb_buffer_append(&wrapped, key_string);
                hb_buffer_append(&wrapped, ": ");
                hb_buffer_append(&wrapped, value_source);
                hb_buffer_append(&wrapped, ")");

                position_T splat_start = prism_location_to_position_with_offset(
                  &splat->base.location,
                  source_offsets,
                  erb_content_offset,
                  source
                );

                AST_RUBY_HTML_ATTRIBUTES_SPLAT_NODE_T* splat_node = ast_ruby_html_attributes_splat_node_init(
                  hb_string_from_c_string(hb_buffer_value(&wrapped)),
                  hb_string_from_c_string(key_string),
                  splat_start,
                  splat_start,
                  hb_array_pointer_new(0, allocator),
                  allocator
                );

                if (splat_node) { hb_array_pointer_append(attributes, (AST_NODE_T*) splat_node); }

                hb_buffer_free(&wrapped);
                hb_allocator_dealloc(allocator, value_source);
              }
            }

            continue;
          }

          if (hash_element->type != PM_ASSOC_NODE) { continue; }

          pm_assoc_node_t* hash_assoc = (pm_assoc_node_t*) hash_element;
          char* raw_key = extract_string_from_prism_node(hash_assoc->key, allocator);
          if (!raw_key) { continue; }

          char* attribute_key_string = build_prefixed_key(key_string, raw_key, allocator);
          hb_allocator_dealloc(allocator, raw_key);

          if (attribute_key_string) {
            attribute_positions_T hash_positions;
            fill_attribute_positions(hash_assoc, source, source_offsets, erb_content_offset, &hash_positions);

            AST_NODE_T* attribute = create_attribute_from_value(
              attribute_key_string,
              hash_assoc->value,
              source,
              &hash_positions,
              allocator,
              true
            );

            if (attribute) { hb_array_pointer_append(attributes, attribute); }
            hb_allocator_dealloc(allocator, attribute_key_string);
          }
        }
      } else if (!key_string || !append_link_option(attributes, assoc, key_string, &link_options, &context)) {
        AST_NODE_T* attribute =
          extract_html_attribute_from_assoc(assoc, source, source_offsets, erb_content_offset, allocator);

        if (attribute) { hb_array_pointer_append(attributes, attribute); }
      }

      if (key_string) { hb_allocator_dealloc(allocator, key_string); }
    }
  }

  append_trailing_link_options(attributes, &link_options, &context);

  return attributes;
}

bool has_html_attributes_in_call(pm_call_node_t* call_node) {
  if (!call_node || !call_node->arguments) { return false; }

  pm_arguments_node_t* arguments = call_node->arguments;
  if (arguments->arguments.size == 0) { return false; }

  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];

  return last_argument && (last_argument->type == PM_KEYWORD_HASH_NODE || last_argument->type == PM_HASH_NODE);
}

static escape_option_T escape_option_from_value(const pm_node_t* value, bool ignores_nil) {
  const pm_node_t* unwrapped = unwrap_parentheses(value);
  if (!unwrapped || unwrapped->type == PM_NIL_NODE) { return ignores_nil ? ESCAPE_ENABLED : ESCAPE_DISABLED; }

  switch (unwrapped->type) {
    case PM_FALSE_NODE: return ESCAPE_DISABLED;
    case PM_TRUE_NODE:
    case PM_STRING_NODE:
    case PM_SYMBOL_NODE:
    case PM_INTEGER_NODE: return ESCAPE_ENABLED;
    default: return ESCAPE_DYNAMIC;
  }
}

escape_option_T extract_escape_option(pm_call_node_t* call_node, bool ignores_nil) {
  if (!has_html_attributes_in_call(call_node)) { return ESCAPE_ENABLED; }

  pm_arguments_node_t* arguments = call_node->arguments;
  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];
  if (last_argument->type != PM_KEYWORD_HASH_NODE) { return ESCAPE_ENABLED; }

  pm_keyword_hash_node_t* keyword_hash = (pm_keyword_hash_node_t*) last_argument;
  escape_option_T escape_option = ESCAPE_ENABLED;

  for (size_t index = 0; index < keyword_hash->elements.size; index++) {
    pm_node_t* element = keyword_hash->elements.nodes[index];

    if (element->type == PM_ASSOC_SPLAT_NODE) {
      escape_option = ESCAPE_DYNAMIC;
      continue;
    }

    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    if (is_escape_option(assoc)) { escape_option = escape_option_from_value(assoc->value, ignores_nil); }
  }

  return escape_option;
}

hb_array_T* extract_html_attributes_from_call_node(
  pm_call_node_t* call_node,
  const tag_helper_handler_T* handler,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  if (!has_html_attributes_in_call(call_node)) { return NULL; }

  const helper_registry_entry_T* helper = handler ? helper_registry_find_by_source(handler->source.data) : NULL;
  pm_arguments_node_t* arguments = call_node->arguments;
  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];

  if (last_argument->type == PM_HASH_NODE) {
    pm_hash_node_t* hash_node = (pm_hash_node_t*) last_argument;
    pm_keyword_hash_node_t synthetic = { .base = hash_node->base, .elements = hash_node->elements };

    return extract_html_attributes_from_keyword_hash(
      &synthetic,
      helper,
      source,
      source_offsets,
      erb_content_offset,
      allocator
    );
  }

  return extract_html_attributes_from_keyword_hash(
    (pm_keyword_hash_node_t*) last_argument,
    helper,
    source,
    source_offsets,
    erb_content_offset,
    allocator
  );
}
