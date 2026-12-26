#include "../../include/analyze/action_view/attribute_extraction_helpers.h"
#include "../../include/analyze/action_view/tag_helper_node_builders.h"
#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_array.h"
#include "../../include/lib/hb_buffer.h"
#include "../../include/lib/hb_string.h"
#include "../../include/lib/string.h"
#include "../../include/prism/prism_helpers.h"
#include "../../include/prism/prism_walk.h"
#include "../../include/util/html_util.h"
#include "../../include/util/util.h"

#include <prism.h>
#include <prism/internal/integer.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char* extract_string_from_prism_node(pm_node_t* node, hb_allocator_T* allocator) {
  const uint8_t* source = NULL;
  size_t length = 0;

  if (node->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol = (pm_symbol_node_t*) node;
    source = pm_string_source(&symbol->unescaped);
    length = pm_string_length(&symbol->unescaped);
  } else {
    return herb_prism_static_string_value(node, allocator);
  }

  return hb_allocator_strndup(allocator, (const char*) source, length);
}

static const pm_string_node_t* static_string_edge(const pm_node_t* node, bool last) {
  while (node->type == PM_INTERPOLATED_STRING_NODE) {
    const pm_node_list_t* parts = &((const pm_interpolated_string_node_t*) node)->parts;
    if (parts->size == 0) { return NULL; }

    node = parts->nodes[last ? parts->size - 1 : 0];
  }

  return node->type == PM_STRING_NODE ? (const pm_string_node_t*) node : NULL;
}

static bool adjacent_string_locations(
  const pm_node_t* node,
  pm_location_t* out_opening,
  pm_location_t* out_closing,
  pm_location_t* out_content
) {
  if (node->type != PM_INTERPOLATED_STRING_NODE || !herb_prism_is_static_string(node)) { return false; }

  const pm_interpolated_string_node_t* interpolated = (const pm_interpolated_string_node_t*) node;
  if (herb_prism_location_assigned(interpolated->opening_loc)) { return false; }

  const pm_string_node_t* first = static_string_edge(node, false);
  const pm_string_node_t* last = static_string_edge(node, true);

  if (!first || !last) { return false; }
  if (!herb_prism_location_assigned(first->opening_loc) || !herb_prism_location_assigned(last->closing_loc)) {
    return false;
  }

  uint32_t content_start = herb_prism_location_end(first->opening_loc);

  *out_opening = first->opening_loc;
  *out_closing = last->closing_loc;
  *out_content = (pm_location_t) { .start = content_start, .length = last->closing_loc.start - content_start };

  return true;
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
    pm_location_t opening_loc;
    pm_location_t closing_loc;

    if (!adjacent_string_locations(key, &opening_loc, &closing_loc, out_name_loc)) { *out_name_loc = key->location; }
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
  pm_location_t* out_opening,
  pm_location_t* out_closing,
  pm_location_t* out_content
) {
  if (node->type == PM_STRING_NODE) {
    pm_string_node_t* string_node = (pm_string_node_t*) node;
    *out_opening = string_node->opening_loc;
    *out_closing = string_node->closing_loc;
    *out_content = string_node->content_loc;
  } else if (node->type == PM_SYMBOL_NODE) {
    pm_symbol_node_t* symbol_node = (pm_symbol_node_t*) node;
    *out_opening = symbol_node->opening_loc;
    *out_closing = symbol_node->closing_loc;
    *out_content = symbol_node->content_loc;
  } else if (!adjacent_string_locations(node, out_opening, out_closing, out_content)) {
    *out_opening = (pm_location_t) { 0 };
    *out_closing = (pm_location_t) { 0 };
    *out_content = node->location;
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
  pm_location_t opening_loc;
  pm_location_t closing_loc;
  pm_location_t content_loc;

  extract_delimited_locations(value_node, &opening_loc, &closing_loc, &content_loc);

  if (herb_prism_location_assigned(opening_loc) && herb_prism_location_assigned(closing_loc)) {
    compute_position_pair(&opening_loc, source, source_offsets, erb_content_offset, out_value_start, out_content_start);

    compute_position_pair(&closing_loc, source, source_offsets, erb_content_offset, out_content_end, out_value_end);
    *out_quoted = true;
  } else {
    compute_position_pair(&content_loc, source, source_offsets, erb_content_offset, out_value_start, out_value_end);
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

static char* build_prefixed_key(const char* prefix, const char* raw_key, hb_allocator_T* allocator) {
  char* dashed_key = convert_underscores_to_dashes(raw_key);
  const char* key = dashed_key ? dashed_key : raw_key;
  size_t prefix_len = strlen(prefix);
  size_t key_len = strlen(key);
  size_t total = prefix_len + 1 + key_len + 1;
  char* result = hb_allocator_alloc(allocator, total);

  if (result) { snprintf(result, total, "%s-%s", prefix, key); }
  if (dashed_key) { free(dashed_key); }

  return result;
}

static bool is_static_string_array(pm_array_node_t* array) {
  if (!array || array->elements.size == 0) { return false; }

  for (size_t i = 0; i < array->elements.size; i++) {
    pm_node_t* element = array->elements.nodes[i];

    if (element->type != PM_SYMBOL_NODE && !herb_prism_is_static_string(element)) { return false; }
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

  if (value_node->type == PM_SYMBOL_NODE || herb_prism_is_static_string(value_node)) {
    char* value_string = extract_string_from_prism_node(value_node, allocator);
    if (!value_string) { return NULL; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute =
      create_html_attribute_node_precise(name_string, value_string, positions, allocator);
    hb_allocator_dealloc(allocator, value_string);

    return (AST_NODE_T*) attribute;
  } else if (value_node->type == PM_TRUE_NODE) {
    if (is_boolean_attribute(hb_string((char*) name_string))) {
      return (AST_NODE_T*) create_html_attribute_node_precise(name_string, NULL, positions, allocator);
    }

    return (AST_NODE_T*) create_html_attribute_node_precise(name_string, "true", positions, allocator);
  } else if (value_node->type == PM_FALSE_NODE) {
    if (is_boolean_attribute(hb_string((char*) name_string))) { return NULL; }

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

      if (!is_nested && is_boolean_attribute(hb_string((char*) name_string))) {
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

static pm_node_t* find_option_value(pm_call_node_t* call_node, const char* option_name, hb_allocator_T* allocator) {
  if (!call_node || !call_node->arguments) { return NULL; }

  pm_node_list_t* arguments = &call_node->arguments->arguments;
  if (arguments->size == 0) { return NULL; }

  pm_node_t* last_argument = arguments->nodes[arguments->size - 1];
  pm_node_list_t* elements = NULL;

  if (last_argument->type == PM_KEYWORD_HASH_NODE) {
    elements = &((pm_keyword_hash_node_t*) last_argument)->elements;
  } else if (last_argument->type == PM_HASH_NODE) {
    elements = &((pm_hash_node_t*) last_argument)->elements;
  } else {
    return NULL;
  }

  for (size_t index = 0; index < elements->size; index++) {
    pm_node_t* element = elements->nodes[index];
    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;
    char* key = extract_string_from_prism_node(assoc->key, allocator);
    if (!key) { continue; }

    bool matches = strcmp(key, option_name) == 0;
    hb_allocator_dealloc(allocator, key);

    if (matches) { return assoc->value; }
  }

  return NULL;
}

typedef struct {
  const uint8_t* source;
  bool found;
} heredoc_search_T;

static pm_visit_result_t search_heredoc(const pm_node_t* node, void* data) {
  heredoc_search_T* search = (heredoc_search_T*) data;
  pm_location_t opening = { 0 };

  switch (node->type) {
    case PM_STRING_NODE: opening = ((const pm_string_node_t*) node)->opening_loc; break;
    case PM_INTERPOLATED_STRING_NODE: opening = ((const pm_interpolated_string_node_t*) node)->opening_loc; break;
    case PM_X_STRING_NODE: opening = ((const pm_x_string_node_t*) node)->opening_loc; break;
    case PM_INTERPOLATED_X_STRING_NODE: opening = ((const pm_interpolated_x_string_node_t*) node)->opening_loc; break;
    default: break;
  }

  if (opening.length > 2 && memcmp(search->source + opening.start, "<<", 2) == 0) { search->found = true; }

  return search->found ? PM_VISIT_STOP : PM_VISIT_DESCEND;
}

bool option_contains_heredoc(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  hb_allocator_T* allocator
) {
  pm_node_t* value = find_option_value(call_node, option_name, allocator);
  if (!value) { return false; }

  heredoc_search_T search = { .source = source, .found = false };
  herb_prism_walk(value, search_heredoc, &search);

  return search.found;
}

char* extract_dynamic_option_as_receiver(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  hb_allocator_T* allocator
) {
  pm_node_t* value = find_option_value(call_node, option_name, allocator);
  if (!value || herb_prism_is_static_string(value)) { return NULL; }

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

  const char* value_source = (const char*) (source + value->location.start);

  if (is_method_receiver_without_parentheses(value)) {
    return hb_allocator_strndup(allocator, value_source, value->location.length);
  }

  hb_buffer_T buffer;
  if (!hb_buffer_init(&buffer, value->location.length + 3, allocator)) { return NULL; }

  hb_buffer_append(&buffer, "(");
  hb_buffer_append_with_length(&buffer, value_source, value->location.length);
  hb_buffer_append(&buffer, ")");

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));
  hb_buffer_free(&buffer);

  return result;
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
    pm_location_t name_loc;
    extract_key_name_location(assoc->key, &name_loc);
    position_T name_start, name_end;
    compute_position_pair(&name_loc, source, source_offsets, erb_content_offset, &name_start, &name_end);

    AST_NODE_T* attribute;

    if (is_boolean_attribute(hb_string(name_string))) {
      attribute_positions_T positions = {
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

      attribute = create_conditional_boolean_attribute(name_string, name_string, &positions, allocator);
    } else {
      attribute = (AST_NODE_T*)
        create_html_attribute_with_ruby_literal(name_string, name_string, name_start, name_start, allocator);
    }

    hb_allocator_dealloc(allocator, name_string);

    return attribute;
  }

  // Rails converts `method:` and `remote:` to `data-*` attributes
  if (strcmp(name_string, "method") == 0 || strcmp(name_string, "remote") == 0) {
    size_t name_len = strlen(name_string);
    size_t prefixed_len = 5 + name_len + 1;
    char* prefixed = hb_allocator_alloc(allocator, prefixed_len);
    snprintf(prefixed, prefixed_len, "data-%s", name_string);
    hb_allocator_dealloc(allocator, name_string);
    name_string = prefixed;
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

static AST_NODE_T* create_dynamic_key_attribute(
  pm_assoc_node_t* assoc,
  const char* prefix,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  hb_buffer_T wrapped;
  hb_buffer_init(&wrapped, assoc->base.location.length + 48, allocator);
  hb_buffer_append(&wrapped, "tag.attributes(");

  if (prefix) {
    hb_buffer_append(&wrapped, prefix);
    hb_buffer_append(&wrapped, ": ");
  }

  hb_buffer_append(&wrapped, prefix ? "{ " : "{**{ ");
  hb_buffer_append_with_length(
    &wrapped,
    (const char*) (source + assoc->base.location.start),
    assoc->base.location.length
  );
  hb_buffer_append(&wrapped, prefix ? " })" : " }})");

  position_T position =
    prism_location_to_position_with_offset(&assoc->base.location, source_offsets, erb_content_offset, source);

  AST_RUBY_HTML_ATTRIBUTES_SPLAT_NODE_T* splat_node = ast_ruby_html_attributes_splat_node_init(
    hb_string_from_c_string(hb_buffer_value(&wrapped)),
    prefix ? hb_string_from_c_string(prefix) : HB_STRING_EMPTY,
    position,
    position,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_buffer_free(&wrapped);

  return (AST_NODE_T*) splat_node;
}

hb_array_T* extract_html_attributes_from_keyword_hash(
  pm_keyword_hash_node_t* kw_hash,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  if (!kw_hash) { return NULL; }

  hb_array_T* attributes = hb_array_pointer_new(8, allocator);
  if (!attributes) { return NULL; }

  for (size_t i = 0; i < kw_hash->elements.size; i++) {
    pm_node_t* element = kw_hash->elements.nodes[i];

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

          if (!raw_key) {
            AST_NODE_T* attribute = create_dynamic_key_attribute(
              hash_assoc,
              key_string,
              source,
              source_offsets,
              erb_content_offset,
              allocator
            );

            if (attribute) { hb_array_pointer_append(attributes, attribute); }

            continue;
          }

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
      } else {
        AST_NODE_T* attribute =
          key_string ? extract_html_attribute_from_assoc(assoc, source, source_offsets, erb_content_offset, allocator)
                     : create_dynamic_key_attribute(assoc, NULL, source, source_offsets, erb_content_offset, allocator);

        if (attribute) { hb_array_pointer_append(attributes, attribute); }
      }

      if (key_string) { hb_allocator_dealloc(allocator, key_string); }
    }
  }

  return attributes;
}

bool has_html_attributes_in_call(pm_call_node_t* call_node) {
  if (!call_node || !call_node->arguments) { return false; }

  pm_arguments_node_t* arguments = call_node->arguments;
  if (arguments->arguments.size == 0) { return false; }

  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];

  return last_argument && (last_argument->type == PM_KEYWORD_HASH_NODE || last_argument->type == PM_HASH_NODE);
}

static bool copied_node_splits_heredoc(const pm_node_t* node, const hb_array_T* heredocs) {
  if (node->type == PM_SYMBOL_NODE || herb_prism_is_static_string(node)) { return false; }

  return herb_prism_slice_splits_heredoc(node->location, heredocs);
}

static bool interpolated_parts_split_heredoc(const pm_node_list_t* parts, const hb_array_T* heredocs) {
  for (size_t index = 0; index < parts->size; index++) {
    const pm_node_t* part = parts->nodes[index];

    if (part->type == PM_INTERPOLATED_STRING_NODE) {
      const pm_node_list_t* nested_parts = &((const pm_interpolated_string_node_t*) part)->parts;
      if (interpolated_parts_split_heredoc(nested_parts, heredocs)) { return true; }
    } else if (part->type == PM_EMBEDDED_STATEMENTS_NODE) {
      const pm_statements_node_t* statements = ((const pm_embedded_statements_node_t*) part)->statements;
      if (statements && herb_prism_slice_splits_heredoc(statements->base.location, heredocs)) { return true; }
    }
  }

  return false;
}

static bool attribute_value_splits_heredoc(const pm_node_t* value, bool is_nested, const hb_array_T* heredocs) {
  if (value->type == PM_INTERPOLATED_STRING_NODE) {
    return interpolated_parts_split_heredoc(&((const pm_interpolated_string_node_t*) value)->parts, heredocs);
  }

  if (value->type == PM_ARRAY_NODE && !is_nested && is_static_string_array((pm_array_node_t*) value)) { return false; }

  return copied_node_splits_heredoc(value, heredocs);
}

static bool key_matches_any(const pm_node_t* key, const char* const* names) {
  if (key->type != PM_SYMBOL_NODE && key->type != PM_STRING_NODE) { return false; }

  const pm_string_t* unescaped = key->type == PM_SYMBOL_NODE ? &((const pm_symbol_node_t*) key)->unescaped
                                                             : &((const pm_string_node_t*) key)->unescaped;
  hb_string_T key_name = hb_string_from_data((const char*) pm_string_source(unescaped), pm_string_length(unescaped));

  for (const char* const* name = names; name && *name; name++) {
    if (hb_string_equals(key_name, hb_string((char*) *name))) { return true; }
  }

  return false;
}

static bool attributes_split_heredoc(
  const pm_node_list_t* elements,
  const char* const* path_options,
  bool is_nested,
  const hb_array_T* heredocs
) {
  static const char* const nested_attributes[] = { "data", "aria", NULL };

  for (size_t index = 0; index < elements->size; index++) {
    const pm_node_t* element = elements->nodes[index];

    if (element->type != PM_ASSOC_NODE) {
      if (herb_prism_slice_splits_heredoc(element->location, heredocs)) { return true; }
      continue;
    }

    const pm_assoc_node_t* assoc = (const pm_assoc_node_t*) element;
    bool has_static_key = assoc->key->type == PM_SYMBOL_NODE || herb_prism_is_static_string(assoc->key);

    if (!has_static_key || key_matches_any(assoc->key, path_options)) {
      if (herb_prism_slice_splits_heredoc(assoc->base.location, heredocs)) { return true; }
    } else if (!is_nested && assoc->value->type == PM_HASH_NODE && key_matches_any(assoc->key, nested_attributes)) {
      const pm_node_list_t* nested = &((const pm_hash_node_t*) assoc->value)->elements;
      if (attributes_split_heredoc(nested, NULL, true, heredocs)) { return true; }
    } else if (attribute_value_splits_heredoc(assoc->value, is_nested, heredocs)) {
      return true;
    }
  }

  return false;
}

static bool copies_hash_argument(const char* helper_name, const pm_call_node_t* call_node, size_t index) {
  bool is_keyword_hash = call_node->arguments->arguments.nodes[index]->type == PM_KEYWORD_HASH_NODE;

  if (string_equals(helper_name, "link_to")) {
    bool has_inline_block = call_node->block && call_node->block->type == PM_BLOCK_NODE;

    return index == 0 || (index == 1 && !has_inline_block);
  }

  if (string_equals(helper_name, "turbo_frame_tag")) { return index == 0; }

  if (is_keyword_hash) { return false; }

  if (string_equals(helper_name, "javascript_include_tag") || string_equals(helper_name, "stylesheet_link_tag")) {
    return true;
  }

  return index == (string_equals(helper_name, "content_tag") ? 1 : 0);
}

static bool arguments_split_heredoc(
  const pm_call_node_t* call_node,
  const char* helper_name,
  const char* const* path_options,
  const hb_array_T* heredocs
) {
  if (!call_node->arguments) { return false; }

  const pm_node_list_t* arguments = &call_node->arguments->arguments;

  for (size_t index = 0; index < arguments->size; index++) {
    const pm_node_t* argument = arguments->nodes[index];
    bool is_hash = argument->type == PM_KEYWORD_HASH_NODE || argument->type == PM_HASH_NODE;
    bool is_attributes = is_hash && index == arguments->size - 1;

    if (!is_attributes || copies_hash_argument(helper_name, call_node, index)) {
      if (copied_node_splits_heredoc(argument, heredocs)) { return true; }
    }

    if (is_attributes) {
      const pm_node_list_t* elements = argument->type == PM_HASH_NODE
                                       ? &((const pm_hash_node_t*) argument)->elements
                                       : &((const pm_keyword_hash_node_t*) argument)->elements;

      if (attributes_split_heredoc(elements, path_options, false, heredocs)) { return true; }
    }
  }

  return false;
}

static bool inline_block_splits_heredoc(const pm_call_node_t* call_node, const hb_array_T* heredocs) {
  if (!call_node->block || call_node->block->type != PM_BLOCK_NODE) { return false; }

  const pm_node_t* body = ((const pm_block_node_t*) call_node->block)->body;
  if (!body || body->type != PM_STATEMENTS_NODE) { return false; }

  const pm_node_list_t* statements = &((const pm_statements_node_t*) body)->body;

  return statements->size == 1 && copied_node_splits_heredoc(statements->nodes[0], heredocs);
}

bool has_heredoc_split_by_copied_slice(
  const pm_call_node_t* call_node,
  const char* helper_name,
  const char* const* path_options,
  const uint8_t* source,
  hb_allocator_T* allocator
) {
  if (!call_node) { return false; }

  hb_array_T heredocs;
  herb_prism_collect_heredocs((const pm_node_t*) call_node, source, &heredocs, allocator);

  bool is_split = hb_array_size(&heredocs) > 0
               && (arguments_split_heredoc(call_node, helper_name, path_options, &heredocs)
                   || inline_block_splits_heredoc(call_node, &heredocs));

  hb_array_deinit(&heredocs);

  return is_split;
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
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
) {
  if (!has_html_attributes_in_call(call_node)) { return NULL; }

  pm_arguments_node_t* arguments = call_node->arguments;
  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];

  if (last_argument->type == PM_HASH_NODE) {
    pm_hash_node_t* hash_node = (pm_hash_node_t*) last_argument;
    pm_keyword_hash_node_t synthetic = { .base = hash_node->base, .elements = hash_node->elements };

    return extract_html_attributes_from_keyword_hash(&synthetic, source, source_offsets, erb_content_offset, allocator);
  }

  return extract_html_attributes_from_keyword_hash(
    (pm_keyword_hash_node_t*) last_argument,
    source,
    source_offsets,
    erb_content_offset,
    allocator
  );
}
