#include "../include/parser/parser_helpers.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/lexer.h"
#include "../include/lexer/token.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/parser/foreign_content_elements.h"
#include "../include/parser/parser.h"

#include <stdarg.h>
#include <stdio.h>

void parser_push_open_tag(const parser_T* parser, token_T* tag_name) {
  token_T* copy = token_copy(tag_name, parser->allocator);
  hb_array_pointer_append(parser->open_tags_stack, copy);
}

bool parser_check_matching_tag(const parser_T* parser, hb_string_T tag_name) {
  if (hb_array_size(parser->open_tags_stack) == 0) { return false; }

  token_T* top_token = hb_array_pointer_last(parser->open_tags_stack);
  if (top_token == NULL || hb_string_is_empty(top_token->value)) { return false; }

  return hb_string_equals_case_insensitive(top_token->value, tag_name);
}

token_T* parser_pop_open_tag(const parser_T* parser) {
  token_T* top_token = NULL;
  hb_array_pop(parser->open_tags_stack, &top_token);

  return top_token;
}

/**
 * Checks if any element in the open tags stack is an SVG element.
 *
 * @param parser The parser containing the open tags stack.
 * @return true if an SVG tag is found in the stack, false otherwise.
 */
bool parser_in_svg_context(const parser_T* parser) {
  if (!parser || !parser->open_tags_stack) { return false; }
  if (parser->svg_depth > 0) { return true; }

  size_t stack_size = hb_array_size(parser->open_tags_stack);

  for (size_t i = 0; i < stack_size; i++) {
    token_T* tag = hb_array_pointer_get(parser->open_tags_stack, i);

    if (tag && !hb_string_is_empty(tag->value)) {
      if (hb_string_equals_case_insensitive(tag->value, hb_string("svg"))) { return true; }
    }
  }

  return false;
}

// ===== Foreign Content Handling =====

static const foreign_content_element_T* parser_find_foreign_content_element(hb_string_T tag_name) {
  if (hb_string_is_empty(tag_name)) { return NULL; }

  for (size_t i = 0; i < FOREIGN_CONTENT_ELEMENTS_COUNT; i++) {
    if (hb_string_equals_case_insensitive(tag_name, hb_string(FOREIGN_CONTENT_ELEMENTS[i].name))) {
      return &FOREIGN_CONTENT_ELEMENTS[i];
    }
  }

  return NULL;
}

// raise HERB_MAX_FOREIGN_CONTENT_ELEMENTS when config/html_elements.yml outgrows it
typedef char
  herb_foreign_content_capacity_check[(FOREIGN_CONTENT_ELEMENTS_COUNT <= HERB_MAX_FOREIGN_CONTENT_ELEMENTS) ? 1 : -1];

int parser_foreign_content_element_index(hb_string_T tag_name) {
  const foreign_content_element_T* element = parser_find_foreign_content_element(tag_name);

  return element ? (int) (element - FOREIGN_CONTENT_ELEMENTS) : -1;
}

foreign_content_kind_T parser_get_foreign_content_kind(hb_string_T tag_name) {
  const foreign_content_element_T* element = parser_find_foreign_content_element(tag_name);

  return element ? element->kind : FOREIGN_CONTENT_NONE;
}

bool parser_foreign_content_has_end_tag(hb_string_T tag_name) {
  const foreign_content_element_T* element = parser_find_foreign_content_element(tag_name);

  return element ? element->has_end_tag : false;
}

bool parser_foreign_content_is_html_only(hb_string_T tag_name) {
  const foreign_content_element_T* element = parser_find_foreign_content_element(tag_name);

  return element ? element->html_only : false;
}

bool parser_is_foreign_content_tag(hb_string_T tag_name) {
  return parser_get_foreign_content_kind(tag_name) != FOREIGN_CONTENT_NONE;
}

void parser_enter_foreign_content(parser_T* parser, foreign_content_kind_T kind, hb_string_T tag_name) {
  if (parser == NULL) { return; }

  parser->state = PARSER_STATE_FOREIGN_CONTENT;
  parser->foreign_content_kind = kind;
  parser->foreign_content_tag_name = tag_name;
}

void parser_exit_foreign_content(parser_T* parser) {
  if (parser == NULL) { return; }

  parser->state = PARSER_STATE_DATA;
  parser->foreign_content_kind = FOREIGN_CONTENT_NONE;
  parser->foreign_content_tag_name = HB_STRING_NULL;
}

void parser_append_unexpected_error_impl(
  parser_T* parser,
  hb_array_T** errors,
  const char* description,
  token_type_T first_token,
  ...
) {
  token_T* token = parser_advance(parser);

  va_list arguments;
  va_start(arguments, first_token);
  char* expected = token_types_to_friendly_string_valist(parser->allocator, first_token, arguments);
  va_end(arguments);

  append_unexpected_error(
    hb_string(description),
    hb_string(expected),
    token_type_to_friendly_string(token->type),
    token->location.start,
    token->location.end,
    parser->allocator,
    errors,
    &parser->options
  );

  hb_allocator_dealloc(parser->allocator, expected);
  token_release(token, parser->lexer);
}

void parser_append_unexpected_error_string(
  parser_T* parser,
  hb_array_T** errors,
  const char* description,
  const char* expected
) {
  token_T* token = parser_advance(parser);

  append_unexpected_error(
    hb_string(description),
    hb_string(expected),
    token_type_to_friendly_string(token->type),
    token->location.start,
    token->location.end,
    parser->allocator,
    errors,
    &parser->options
  );

  token_release(token, parser->lexer);
}

void parser_append_unexpected_token_error(parser_T* parser, token_type_T expected_type, hb_array_T** errors) {
  append_unexpected_token_error(
    expected_type,
    parser->current_token,
    parser->current_token->location.start,
    parser->current_token->location.end,
    parser->allocator,
    errors,
    &parser->options
  );
}

parser_text_T parser_text_init(const parser_T* parser) {
  return (parser_text_T) { .allocator = parser->allocator, .span = HB_STRING_EMPTY };
}

void parser_text_append(parser_text_T* text, hb_string_T value) {
  if (hb_string_is_empty(value)) { return; }

  if (!text->buffer.value) {
    if (hb_string_is_empty(text->span)) {
      text->span = value;

      return;
    }

    if (text->span.data + text->span.length == value.data) {
      text->span.length += value.length;

      return;
    }

    hb_buffer_init(&text->buffer, text->span.length + value.length, text->allocator);
    hb_buffer_append_string(&text->buffer, text->span);
  }

  hb_buffer_append_string(&text->buffer, value);
}

hb_string_T parser_text_value(const parser_text_T* text) {
  if (!text->buffer.value) { return text->span; }

  return hb_string_from_data(text->buffer.value, text->buffer.length);
}

void parser_text_clear(parser_text_T* text) {
  if (text->buffer.value) { hb_buffer_free(&text->buffer); }

  text->span = HB_STRING_EMPTY;
}

void parser_append_literal_node_from_text(
  const parser_T* parser,
  parser_text_T* text,
  hb_array_T* children,
  position_T start
) {
  hb_string_T content = parser_text_value(text);

  if (hb_string_is_empty(content)) { return; }

  AST_LITERAL_NODE_T* literal =
    ast_literal_node_init(content, start, parser->current_token->location.start, NULL, parser->allocator);

  if (children != NULL) { hb_array_pointer_append(children, literal); }

  parser_text_clear(text);
}

token_T* parser_advance(parser_T* parser) {
  token_T* token = parser->current_token;
  parser->current_token = lexer_next_token(parser->lexer);
  return token;
}

token_T* parser_consume_if_present(parser_T* parser, const token_type_T type) {
  if (parser->current_token->type != type) { return NULL; }
  return parser_advance(parser);
}

token_T* parser_consume_expected(parser_T* parser, const token_type_T expected_type, hb_array_T** array) {
  token_T* token = parser_consume_if_present(parser, expected_type);

  if (token == NULL) {
    token = parser_advance(parser);

    append_unexpected_token_error(
      expected_type,
      token,
      token->location.start,
      token->location.end,
      parser->allocator,
      array,
      &parser->options
    );
  }

  return token;
}

AST_HTML_ELEMENT_NODE_T* parser_handle_missing_close_tag(
  parser_T* parser,
  AST_HTML_OPEN_TAG_NODE_T* open_tag,
  hb_array_T* body,
  hb_array_T** errors
) {
  append_missing_closing_tag_error(
    open_tag->tag_name,
    open_tag->tag_name->location.start,
    open_tag->tag_name->location.end,
    parser->allocator,
    errors,
    &parser->options
  );

  return ast_html_element_node_init(
    (AST_NODE_T*) open_tag,
    token_copy(open_tag->tag_name, parser->allocator),
    body,
    NULL,
    false,
    hb_string("HTML"),
    open_tag->base.location.start,
    open_tag->base.location.end,
    *errors,
    parser->allocator
  );
}

void parser_handle_mismatched_tags(
  const parser_T* parser,
  const AST_HTML_CLOSE_TAG_NODE_T* close_tag,
  hb_array_T** errors
) {
  if (hb_array_size(parser->open_tags_stack) > 0) {
    token_T* expected_tag = hb_array_pointer_last(parser->open_tags_stack);
    token_T* actual_tag = close_tag->tag_name;

    append_tag_names_mismatch_error(
      expected_tag,
      actual_tag,
      actual_tag->location.start,
      actual_tag->location.end,
      parser->allocator,
      errors,
      &parser->options
    );
  } else {
    append_missing_opening_tag_error(
      close_tag->tag_name,
      close_tag->tag_name->location.start,
      close_tag->tag_name->location.end,
      parser->allocator,
      errors,
      &parser->options
    );
  }
}

bool parser_is_foreign_content_closing_tag_name(const parser_T* parser, hb_string_T tag_name) {
  if (hb_string_is_empty(tag_name) || hb_string_is_empty(parser->foreign_content_tag_name)) { return false; }

  return hb_string_equals_case_insensitive(parser->foreign_content_tag_name, tag_name);
}

void parser_synchronize(parser_T* parser, hb_array_T** errors) {
  (void) errors;

  while (parser->current_token->type != TOKEN_EOF) {
    token_type_T type = parser->current_token->type;

    if (type == TOKEN_HTML_TAG_START || type == TOKEN_HTML_TAG_START_CLOSE || type == TOKEN_ERB_START
        || type == TOKEN_HTML_COMMENT_START || type == TOKEN_HTML_DOCTYPE) {
      return;
    }

    token_T* skipped = parser_advance(parser);
    token_release(skipped, parser->lexer);
  }
}

bool parser_can_close_ancestor(const parser_T* parser, hb_string_T tag_name) {
  size_t stack_size = hb_array_size(parser->open_tags_stack);

  for (size_t i = stack_size; i > 0; i--) {
    token_T* open = hb_array_pointer_get(parser->open_tags_stack, i - 1);

    if (open && !hb_string_is_empty(open->value) && hb_string_equals_case_insensitive(open->value, tag_name)) {
      return true;
    }
  }

  return false;
}

size_t parser_find_ancestor_depth(const parser_T* parser, hb_string_T tag_name) {
  size_t stack_size = hb_array_size(parser->open_tags_stack);

  for (size_t i = stack_size; i > 0; i--) {
    token_T* open = hb_array_pointer_get(parser->open_tags_stack, i - 1);

    if (open && !hb_string_is_empty(open->value) && hb_string_equals_case_insensitive(open->value, tag_name)) {
      return stack_size - i;
    }
  }

  return (size_t) -1;
}
