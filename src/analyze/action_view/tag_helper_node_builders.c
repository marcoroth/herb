#include "../../include/analyze/action_view/tag_helper_node_builders.h"
#include "../../include/ast/ast_nodes.h"
#include "../../include/lexer/token_struct.h"
#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_array.h"
#include "../../include/lib/hb_buffer.h"
#include "../../include/lib/hb_string.h"
#include "../../include/location/location.h"
#include "../../include/location/position.h"
#include "../../include/location/range.h"
#include "../../include/prism/herb_prism_node.h"

#include <prism.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

token_T* create_synthetic_token(
  hb_allocator_T* allocator,
  const char* value,
  token_type_T type,
  position_T start,
  position_T end
) {
  token_T* token = hb_allocator_alloc(allocator, sizeof(token_T));
  if (!token) { return NULL; }

  if (value) {
    size_t length = strlen(value);
    char* copied = hb_allocator_strndup(allocator, value, length);
    token->value = hb_string_from_data(copied, length);
    token->owns_value = true;
  } else {
    token->value = HB_STRING_EMPTY;
    token->owns_value = false;
  }

  token->type = type;
  location_from_positions(&token->location, start, end);
  token->range = (range_T) { .from = 0, .to = 0 };

  return token;
}

token_T* create_synthetic_token_with_range(
  hb_allocator_T* allocator,
  const char* value,
  token_type_T type,
  position_T start,
  position_T end,
  range_T range
) {
  token_T* token = create_synthetic_token(allocator, value, type, start, end);
  if (token) { token->range = range; }

  return token;
}

AST_HTML_ATTRIBUTE_NAME_NODE_T* create_attribute_name_node(
  const char* name_string,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  AST_LITERAL_NODE_T* name_literal = ast_literal_node_init(
    hb_string_from_c_string(name_string),
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_T* name_children = hb_array_pointer_new(1, allocator);
  hb_array_pointer_append(name_children, (AST_NODE_T*) name_literal);

  return ast_html_attribute_name_node_init(
    name_children,
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

hb_array_T* prepend_attribute(hb_array_T* attributes, AST_NODE_T* attribute, hb_allocator_T* allocator) {
  hb_array_T* new_attributes = hb_array_pointer_new(hb_array_size(attributes) + 1, allocator);
  hb_array_pointer_append(new_attributes, attribute);

  for (size_t i = 0; i < hb_array_size(attributes); i++) {
    hb_array_pointer_append(new_attributes, hb_array_pointer_get(attributes, i));
  }

  hb_array_free(&attributes);
  return new_attributes;
}

AST_HTML_ATTRIBUTE_NODE_T* create_html_attribute_node_precise(
  const char* name_string,
  const char* value_string,
  attribute_positions_T* positions,
  hb_allocator_T* allocator
) {
  if (!name_string) { return NULL; }

  AST_HTML_ATTRIBUTE_NAME_NODE_T* name_node =
    create_attribute_name_node(name_string, positions->name_start, positions->name_end, allocator);

  token_T* equals_token = value_string ? create_synthetic_token(
                                           allocator,
                                           positions->separator_string,
                                           positions->separator_type,
                                           positions->separator_start,
                                           positions->separator_end
                                         )
                                       : NULL;

  AST_HTML_ATTRIBUTE_VALUE_NODE_T* value_node = NULL;

  if (value_string) {
    token_T* open_quote =
      positions->quoted
        ? create_synthetic_token(allocator, "\"", TOKEN_QUOTE, positions->value_start, positions->content_start)
        : NULL;

    token_T* close_quote =
      positions->quoted
        ? create_synthetic_token(allocator, "\"", TOKEN_QUOTE, positions->content_end, positions->value_end)
        : NULL;

    AST_LITERAL_NODE_T* value_literal = ast_literal_node_init(
      hb_string_from_c_string(value_string),
      positions->content_start,
      positions->content_end,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    hb_array_T* value_children = hb_array_pointer_new(1, allocator);
    hb_array_pointer_append(value_children, (AST_NODE_T*) value_literal);

    value_node = ast_html_attribute_value_node_init(
      open_quote,
      value_children,
      close_quote,
      true,
      positions->value_start,
      positions->value_end,
      hb_array_pointer_new(0, allocator),
      allocator
    );
  }

  position_T attribute_end = value_string ? positions->value_end : positions->name_end;

  return ast_html_attribute_node_init(
    name_node,
    equals_token,
    value_node,
    positions->name_start,
    attribute_end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

AST_HTML_ATTRIBUTE_NODE_T* create_html_attribute_with_ruby_literal_precise(
  const char* name_string,
  const char* ruby_content,
  attribute_positions_T* positions,
  hb_allocator_T* allocator
) {
  if (!name_string || !ruby_content) { return NULL; }

  AST_HTML_ATTRIBUTE_NAME_NODE_T* name_node =
    create_attribute_name_node(name_string, positions->name_start, positions->name_end, allocator);

  token_T* equals_token = create_synthetic_token(
    allocator,
    positions->separator_string,
    positions->separator_type,
    positions->separator_start,
    positions->separator_end
  );

  AST_RUBY_LITERAL_NODE_T* ruby_node = ast_ruby_literal_node_init(
    hb_string_from_c_string(ruby_content),
    positions->content_start,
    positions->content_end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_T* value_children = hb_array_pointer_new(1, allocator);
  hb_array_pointer_append(value_children, (AST_NODE_T*) ruby_node);

  AST_HTML_ATTRIBUTE_VALUE_NODE_T* value_node = ast_html_attribute_value_node_init(
    NULL,
    value_children,
    NULL,
    true,
    positions->content_start,
    positions->content_end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  return ast_html_attribute_node_init(
    name_node,
    equals_token,
    value_node,
    positions->name_start,
    positions->content_end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

AST_NODE_T* create_conditional_boolean_attribute(
  const char* name_string,
  const char* condition_source,
  attribute_positions_T* positions,
  hb_allocator_T* allocator
) {
  if (!name_string || !condition_source) { return NULL; }

  AST_HTML_ATTRIBUTE_NODE_T* attribute = create_html_attribute_node_precise(name_string, NULL, positions, allocator);
  if (!attribute) { return NULL; }

  hb_array_T* statements = hb_array_pointer_new(1, allocator);
  hb_array_pointer_append(statements, (AST_NODE_T*) attribute);

  position_T start = positions->name_start;
  position_T end = positions->content_end;

  hb_buffer_T condition_buffer;
  hb_buffer_init(&condition_buffer, strlen(condition_source) + 16, allocator);
  hb_buffer_append(&condition_buffer, " if (");
  hb_buffer_append(&condition_buffer, condition_source);
  hb_buffer_append(&condition_buffer, ") ");

  AST_ERB_END_NODE_T* end_node = ast_erb_end_node_init(
    create_synthetic_token(allocator, "<%", TOKEN_ERB_START, end, end),
    create_synthetic_token(allocator, " end ", TOKEN_ERB_CONTENT, end, end),
    create_synthetic_token(allocator, "%>", TOKEN_ERB_END, end, end),
    end,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  AST_ERB_IF_NODE_T* if_node = ast_erb_if_node_init(
    create_synthetic_token(allocator, "<%", TOKEN_ERB_START, start, start),
    create_synthetic_token(allocator, hb_buffer_value(&condition_buffer), TOKEN_ERB_CONTENT, start, end),
    create_synthetic_token(allocator, "%>", TOKEN_ERB_END, end, end),
    NULL,
    HERB_PRISM_NODE_EMPTY,
    statements,
    NULL,
    end_node,
    start,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_buffer_free(&condition_buffer);

  return (AST_NODE_T*) if_node;
}

AST_HTML_ATTRIBUTE_NODE_T* create_html_attribute_node(
  const char* name_string,
  const char* value_string,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  attribute_positions_T positions = {
    .name_start = start_position,
    .name_end = end_position,
    .separator_string = "=",
    .separator_type = TOKEN_EQUALS,
    .separator_start = start_position,
    .separator_end = end_position,
    .value_start = start_position,
    .value_end = end_position,
    .content_start = start_position,
    .content_end = end_position,
    .quoted = true,
  };

  return create_html_attribute_node_precise(name_string, value_string, &positions, allocator);
}

AST_HTML_ATTRIBUTE_NODE_T* create_html_attribute_with_ruby_literal(
  const char* name_string,
  const char* ruby_content,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  attribute_positions_T positions = {
    .name_start = start_position,
    .name_end = end_position,
    .separator_string = ":",
    .separator_type = TOKEN_COLON,
    .separator_start = start_position,
    .separator_end = end_position,
    .value_start = start_position,
    .value_end = end_position,
    .content_start = start_position,
    .content_end = end_position,
    .quoted = false,
  };

  return create_html_attribute_with_ruby_literal_precise(name_string, ruby_content, &positions, allocator);
}

static void flush_literal_part(
  hb_array_T* children,
  hb_buffer_T* literal,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  if (hb_buffer_length(literal) == 0) { return; }

  AST_LITERAL_NODE_T* literal_node = ast_literal_node_init(
    hb_string_from_c_string(hb_buffer_value(literal)),
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  if (literal_node) { hb_array_pointer_append(children, (AST_NODE_T*) literal_node); }

  hb_buffer_clear(literal);
}

static void append_interpolated_parts(
  hb_array_T* children,
  hb_buffer_T* literal,
  const pm_node_list_t* parts,
  const uint8_t* source,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  for (size_t index = 0; index < parts->size; index++) {
    const pm_node_t* part = parts->nodes[index];
    pm_location_t ruby_location;

    if (part->type == PM_STRING_NODE) {
      const pm_string_t* unescaped = &((const pm_string_node_t*) part)->unescaped;
      hb_buffer_append_with_length(literal, (const char*) pm_string_source(unescaped), pm_string_length(unescaped));

      continue;
    }

    if (part->type == PM_INTERPOLATED_STRING_NODE) {
      const pm_node_list_t* nested_parts = &((const pm_interpolated_string_node_t*) part)->parts;
      append_interpolated_parts(children, literal, nested_parts, source, start_position, end_position, allocator);

      continue;
    }

    if (part->type == PM_EMBEDDED_VARIABLE_NODE) {
      ruby_location = ((const pm_embedded_variable_node_t*) part)->variable->location;
    } else if (part->type == PM_EMBEDDED_STATEMENTS_NODE) {
      const pm_embedded_statements_node_t* embedded = (const pm_embedded_statements_node_t*) part;
      if (!embedded->statements) { continue; }

      ruby_location = embedded->statements->base.location;
    } else {
      continue;
    }

    flush_literal_part(children, literal, start_position, end_position, allocator);

    char* ruby_content =
      hb_allocator_strndup(allocator, (const char*) (source + ruby_location.start), ruby_location.length);

    if (!ruby_content) { continue; }

    AST_RUBY_LITERAL_NODE_T* ruby_node = ast_ruby_literal_node_init(
      hb_string_from_c_string(ruby_content),
      start_position,
      end_position,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    if (ruby_node) { hb_array_pointer_append(children, (AST_NODE_T*) ruby_node); }

    hb_allocator_dealloc(allocator, ruby_content);
  }
}

static AST_HTML_ATTRIBUTE_VALUE_NODE_T* create_interpolated_attribute_value(
  pm_interpolated_string_node_t* interpolated_node,
  const uint8_t* source,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  if (!interpolated_node) { return NULL; }

  hb_array_T* value_children = hb_array_pointer_new(8, allocator);

  hb_buffer_T literal;
  hb_buffer_init(&literal, 64, allocator);

  append_interpolated_parts(
    value_children,
    &literal,
    &interpolated_node->parts,
    source,
    start_position,
    end_position,
    allocator
  );

  flush_literal_part(value_children, &literal, start_position, end_position, allocator);
  hb_buffer_free(&literal);

  token_T* open_quote = create_synthetic_token(allocator, "\"", TOKEN_QUOTE, start_position, start_position);
  token_T* close_quote = create_synthetic_token(allocator, "\"", TOKEN_QUOTE, end_position, end_position);

  return ast_html_attribute_value_node_init(
    open_quote,
    value_children,
    close_quote,
    true,
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

AST_HTML_ATTRIBUTE_NODE_T* create_html_attribute_with_interpolated_value(
  const char* name_string,
  pm_interpolated_string_node_t* interpolated_node,
  const uint8_t* source,
  attribute_positions_T* positions,
  hb_allocator_T* allocator
) {
  if (!name_string || !interpolated_node) { return NULL; }

  position_T start_position = positions->name_start;
  position_T end_position = positions->value_end;

  AST_HTML_ATTRIBUTE_NAME_NODE_T* name_node =
    create_attribute_name_node(name_string, start_position, end_position, allocator);

  AST_HTML_ATTRIBUTE_VALUE_NODE_T* value_node =
    create_interpolated_attribute_value(interpolated_node, source, start_position, end_position, allocator);

  token_T* equals_token = create_synthetic_token(
    allocator,
    positions->separator_string,
    positions->separator_type,
    positions->separator_start,
    positions->separator_end
  );

  return ast_html_attribute_node_init(
    name_node,
    equals_token,
    value_node,
    start_position,
    end_position,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

AST_HTML_ATTRIBUTE_NODE_T* create_href_attribute(
  const char* href,
  bool is_ruby_expression,
  position_T start_position,
  position_T end_position,
  hb_allocator_T* allocator
) {
  return is_ruby_expression
         ? create_html_attribute_with_ruby_literal("href", href, start_position, end_position, allocator)
         : create_html_attribute_node("href", href, start_position, end_position, allocator);
}

void append_body_content_node(
  hb_array_T* body,
  const char* content,
  bool is_ruby_expression,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  if (!content || !body) { return; }

  if (is_ruby_expression) {
    AST_RUBY_LITERAL_NODE_T* ruby_node = ast_ruby_literal_node_init(
      hb_string_from_c_string(content),
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    if (ruby_node) { hb_array_pointer_append(body, (AST_NODE_T*) ruby_node); }
  } else {
    AST_HTML_TEXT_NODE_T* text_node = ast_html_text_node_init(
      hb_string_from_c_string(content),
      start,
      end,
      hb_array_pointer_new(0, allocator),
      allocator
    );

    if (text_node) { hb_array_pointer_append(body, (AST_NODE_T*) text_node); }
  }
}

AST_CDATA_NODE_T* create_javascript_cdata_node(
  hb_array_T* children,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  token_T* cdata_opening = create_synthetic_token(allocator, "\n//<![CDATA[\n", TOKEN_CDATA_START, start, end);

  token_T* cdata_closing = create_synthetic_token(allocator, "\n//]]>\n", TOKEN_CDATA_END, start, end);

  return ast_cdata_node_init(
    cdata_opening,
    children,
    cdata_closing,
    start,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}
