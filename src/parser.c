#include "include/parser/parser.h"
#include "include/analyze/action_view/tag_helper_handler.h"
#include "include/ast/ast_nodes.h"
#include "include/errors.h"
#include "include/lexer/lexer.h"
#include "include/lexer/lexer_peek_helpers.h"
#include "include/lexer/token.h"
#include "include/lexer/token_matchers.h"
#include "include/lib/hb_array.h"
#include "include/lib/hb_string.h"
#include "include/parser/dot_notation.h"
#include "include/parser/parser_helpers.h"
#include "include/util/html_element_info.h"
#include "include/util/html_util.h"
#include "include/util/util.h"
#include "include/visitor.h"
#include "include/warnings.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_CONSECUTIVE_ERRORS 10
static void parser_parse_in_data_state(parser_T* parser, hb_array_T* children, hb_array_T** errors);
static void parser_parse_foreign_content(parser_T* parser, hb_array_T* children, hb_array_T** errors);
static bool parser_element_has_foreign_content(parser_T* parser, hb_string_T tag_name);
static AST_NODE_T* parser_parse_erb_tag(parser_T* parser);
static void parser_handle_whitespace(parser_T* parser, token_T* whitespace_token, hb_array_T* children);
static void parser_consume_whitespace(parser_T* parser, hb_array_T* children);
static void parser_skip_erb_content(lexer_T* lexer);
static bool parser_lookahead_erb_is_attribute(lexer_T* lexer);
static bool parser_lookahead_erb_is_control_flow(const lexer_T* lexer);
static void parser_handle_erb_in_open_tag(parser_T* parser, hb_array_T* children);
static void parser_handle_whitespace_in_open_tag(parser_T* parser, hb_array_T* children);

size_t parser_sizeof(void) {
  return sizeof(struct PARSER_STRUCT);
}

void herb_parser_init(parser_T* parser, lexer_T* lexer, parser_options_T options) {
  parser->allocator = lexer->allocator;
  parser->lexer = lexer;
  parser->current_token = lexer_next_token(lexer);
  parser->open_tags_stack = hb_array_pointer_new(16, parser->allocator);
  parser->state = PARSER_STATE_DATA;
  parser->foreign_content_kind = FOREIGN_CONTENT_NONE;
  parser->foreign_content_tag_name = HB_STRING_NULL;
  parser->svg_depth = 0;
  parser->xml_document = false;
  parser->options = options;
  parser->consecutive_error_count = 0;
  parser->in_recovery_mode = false;

  for (size_t index = 0; index < HERB_MAX_FOREIGN_CONTENT_ELEMENTS; index++) {
    parser->foreign_content_absent_from[index] = UINT32_MAX;
  }
}

static AST_CDATA_NODE_T* parser_parse_cdata(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  parser_text_T content = parser_text_init(parser);

  token_T* tag_opening = parser_consume_expected(parser, TOKEN_CDATA_START, &errors);
  position_T start = parser->current_token->location.start;

  while (token_is_none_of(parser, TOKEN_CDATA_END, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &content, children, start);
      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);
      start = parser->current_token->location.start;
      continue;
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &content, children, start);
  token_T* tag_closing = parser_consume_expected(parser, TOKEN_CDATA_END, &errors);

  AST_CDATA_NODE_T* cdata = ast_cdata_node_init(
    tag_opening,
    children,
    tag_closing,
    tag_opening->location.start,
    tag_closing->location.end,
    errors,
    parser->allocator
  );

  parser_text_clear(&content);

  return cdata;
}

// <!-- a <!-->
static token_T* parser_parse_html_comment_abrupt_end(
  parser_T* parser,
  parser_text_T* comment,
  hb_array_T* children,
  position_T start
) {
  token_T* nested_start = parser_advance(parser);
  token_T* tag_end = parser_advance(parser);

  position_T dashes_start = nested_start->location.start;
  dashes_start.column += 2;

  parser_text_append(comment, hb_string("<!"));

  hb_string_T content = parser_text_value(comment);
  hb_array_pointer_append(children, ast_literal_node_init(content, start, dashes_start, NULL, parser->allocator));
  parser_text_clear(comment);

  token_T* comment_end = hb_allocator_alloc(parser->allocator, sizeof(token_T));

  comment_end->type = TOKEN_HTML_COMMENT_END;
  comment_end->value = hb_string_from_data(hb_allocator_strndup(parser->allocator, "-->", 3), 3);
  comment_end->owns_value = true;
  comment_end->location = (location_T) { .start = dashes_start, .end = tag_end->location.end };
  comment_end->range = (range_T) { .from = nested_start->range.from + 2, .to = tag_end->range.to };

  token_release(nested_start, parser->lexer);
  token_release(tag_end, parser->lexer);

  return comment_end;
}

static AST_HTML_COMMENT_NODE_T* parser_parse_html_comment(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  token_T* comment_start = parser_consume_expected(parser, TOKEN_HTML_COMMENT_START, &errors);
  position_T start = parser->current_token->location.start;

  parser_text_T comment = parser_text_init(parser);

  token_T* comment_end = NULL;

  while (token_is_none_of(parser, TOKEN_HTML_COMMENT_END, TOKEN_HTML_COMMENT_INVALID_END, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &comment, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      start = parser->current_token->location.start;

      continue;
    }

    if (token_is(parser, TOKEN_HTML_COMMENT_START)) {
      lexer_T lexer_copy = *parser->lexer;
      token_T* next_token = lexer_next_token(&lexer_copy);
      token_type_T next_type = next_token ? next_token->type : TOKEN_EOF;

      if (next_token) { token_release(next_token, parser->lexer); }

      // <!--[if !mso]><!--><meta><!--<![endif]-->
      if (next_type == TOKEN_HTML_TAG_END) {
        comment_end = parser_parse_html_comment_abrupt_end(parser, &comment, children, start);
        break;
      }

      // <!-- outer <!-- inner -->
      if (next_type != TOKEN_EOF && parser->options.strict) {
        append_nested_comment_error(
          comment_start,
          parser->current_token,
          parser->current_token->location.start,
          parser->current_token->location.end,
          parser->allocator,
          &errors,
          &parser->options
        );
      }
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&comment, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &comment, children, start);

  if (comment_end != NULL) {
    // closed by <!-->
  } else if (token_is(parser, TOKEN_HTML_COMMENT_INVALID_END)) {
    comment_end = parser_advance(parser);
    append_invalid_comment_closing_tag_error(
      comment_end,
      comment_end->location.start,
      comment_end->location.end,
      parser->allocator,
      &errors,
      &parser->options
    );
  } else if (token_is(parser, TOKEN_EOF)) {
    append_unclosed_comment_error(
      comment_start,
      comment_start->location.start,
      parser->current_token->location.start,
      parser->allocator,
      &errors,
      &parser->options
    );

    comment_end = parser_advance(parser);
  } else {
    comment_end = parser_consume_expected(parser, TOKEN_HTML_COMMENT_END, &errors);
  }

  AST_HTML_COMMENT_NODE_T* comment_node = ast_html_comment_node_init(
    comment_start,
    children,
    comment_end,
    comment_start->location.start,
    comment_end->location.end,
    errors,
    parser->allocator
  );

  parser_text_clear(&comment);

  return comment_node;
}

static AST_HTML_DOCTYPE_NODE_T* parser_parse_html_doctype(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  parser_text_T content = parser_text_init(parser);

  token_T* tag_opening = parser_consume_expected(parser, TOKEN_HTML_DOCTYPE, &errors);

  position_T start = parser->current_token->location.start;

  while (token_is_none_of(parser, TOKEN_HTML_TAG_END, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &content, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      continue;
    }

    token_T* token = parser_consume_expected(parser, parser->current_token->type, &errors);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &content, children, start);

  token_T* tag_closing = parser_consume_expected(parser, TOKEN_HTML_TAG_END, &errors);

  AST_HTML_DOCTYPE_NODE_T* doctype = ast_html_doctype_node_init(
    tag_opening,
    children,
    tag_closing,
    tag_opening->location.start,
    tag_closing->location.end,
    errors,
    parser->allocator
  );

  parser_text_clear(&content);

  return doctype;
}

static AST_XML_DECLARATION_NODE_T* parser_parse_xml_declaration(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  parser_text_T content = parser_text_init(parser);

  token_T* tag_opening = parser_consume_expected(parser, TOKEN_XML_DECLARATION, &errors);

  parser->xml_document = true;

  position_T start = parser->current_token->location.start;

  while (token_is_none_of(parser, TOKEN_XML_DECLARATION_END, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &content, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      start = parser->current_token->location.start;

      continue;
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &content, children, start);

  token_T* tag_closing = parser_consume_expected(parser, TOKEN_XML_DECLARATION_END, &errors);

  AST_XML_DECLARATION_NODE_T* xml_declaration = ast_xml_declaration_node_init(
    tag_opening,
    children,
    tag_closing,
    tag_opening->location.start,
    tag_closing->location.end,
    errors,
    parser->allocator
  );

  parser_text_clear(&content);

  return xml_declaration;
}

static AST_XML_PROCESSING_INSTRUCTION_NODE_T* parser_parse_xml_processing_instruction(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  parser_text_T content = parser_text_init(parser);

  token_T* tag_opening = parser_consume_expected(parser, TOKEN_XML_PROCESSING_INSTRUCTION_START, &errors);
  token_T* target = parser_consume_expected(parser, TOKEN_IDENTIFIER, &errors);

  position_T start = parser->current_token->location.start;

  while (token_is_none_of(parser, TOKEN_XML_DECLARATION_END, TOKEN_HTML_TAG_END, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &content, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      start = parser->current_token->location.start;

      continue;
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &content, children, start);

  token_type_T closing_type = token_is(parser, TOKEN_HTML_TAG_END) ? TOKEN_HTML_TAG_END : TOKEN_XML_DECLARATION_END;
  token_T* tag_closing = parser_consume_expected(parser, closing_type, &errors);

  AST_XML_PROCESSING_INSTRUCTION_NODE_T* processing_instruction = ast_xml_processing_instruction_node_init(
    tag_opening,
    target,
    children,
    tag_closing,
    tag_opening->location.start,
    tag_closing->location.end,
    errors,
    parser->allocator
  );

  parser_text_clear(&content);

  return processing_instruction;
}

static AST_HTML_TEXT_NODE_T* parser_parse_text_content(parser_T* parser, hb_array_T** document_errors) {
  position_T start = parser->current_token->location.start;

  parser_text_T content = parser_text_init(parser);

  while (token_is_none_of(
    parser,
    TOKEN_HTML_TAG_START,
    TOKEN_HTML_TAG_START_CLOSE,
    TOKEN_HTML_DOCTYPE,
    TOKEN_HTML_COMMENT_START,
    TOKEN_XML_DECLARATION,
    TOKEN_XML_PROCESSING_INSTRUCTION_START,
    TOKEN_ERB_START,
    TOKEN_EOF
  )) {
    if (token_is(parser, TOKEN_ERROR)) {
      parser_text_clear(&content);

      parser_append_unexpected_error_string(parser, document_errors, "Token Error", "not an error token");

      return NULL;
    }

    if (parser->options.strict && parser->current_token->type == TOKEN_PERCENT) {
      lexer_T lexer_copy = *parser->lexer;
      token_T* peek_token = lexer_next_token(&lexer_copy);

      if (peek_token && peek_token->type == TOKEN_HTML_TAG_END) {
        position_T stray_start = parser->current_token->location.start;
        position_T stray_end = peek_token->location.end;
        token_release(peek_token, parser->lexer);

        append_stray_erb_closing_tag_error(
          stray_start,
          stray_end,
          parser->allocator,
          document_errors,
          &parser->options
        );

        token_T* percent = parser_advance(parser);
        parser_text_append(&content, percent->value);
        token_release(percent, parser->lexer);

        token_T* greater_than = parser_advance(parser);
        parser_text_append(&content, greater_than->value);
        token_release(greater_than, parser->lexer);

        continue;
      }

      token_release(peek_token, parser->lexer);
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  hb_array_T* errors = NULL;

  AST_HTML_TEXT_NODE_T* text_node = ast_html_text_node_init(
    parser_text_value(&content),
    start,
    parser->current_token->location.start,
    errors,
    parser->allocator
  );

  parser_text_clear(&content);

  return text_node;
}

static bool parser_token_starts_tag(const parser_T* parser) {
  return token_is_any_of(
    parser,
    TOKEN_HTML_TAG_START,
    TOKEN_HTML_TAG_START_CLOSE,
    TOKEN_HTML_COMMENT_START,
    TOKEN_HTML_DOCTYPE,
    TOKEN_XML_PROCESSING_INSTRUCTION_START
  );
}

static AST_HTML_ATTRIBUTE_NAME_NODE_T* parser_parse_html_attribute_name(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(1, parser->allocator);
  parser_text_T text = parser_text_init(parser);
  position_T start = parser->current_token->location.start;

  // <div =foo>
  if (token_is(parser, TOKEN_EQUALS)) {
    token_T* equals = parser_advance(parser);
    parser_text_append(&text, equals->value);
    token_release(equals, parser->lexer);
  }

  while (token_is_none_of(
           parser,
           TOKEN_EQUALS,
           TOKEN_WHITESPACE,
           TOKEN_NEWLINE,
           TOKEN_SLASH,
           TOKEN_HTML_TAG_END,
           TOKEN_HTML_TAG_SELF_CLOSE,
           TOKEN_EOF
         )
         && !parser_token_starts_tag(parser)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      hb_string_T tag = parser->current_token->value;
      bool is_output_tag = (tag.length >= 3 && tag.data[2] == '=');

      if (!is_output_tag) {
        bool is_control_flow = parser_lookahead_erb_is_control_flow(parser->lexer);

        if (hb_string_is_empty(parser_text_value(&text)) && hb_array_size(children) == 0) { break; }
        if (is_control_flow) { break; }
      }

      parser_append_literal_node_from_text(parser, &text, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      start = parser->current_token->location.start;
      continue;
    }

    if (token_is(parser, TOKEN_QUOTE)) {
      append_unexpected_character_in_attribute_name_error(
        parser->current_token,
        parser->current_token->location.start,
        parser->current_token->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&text, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &text, children, start);

  position_T node_start = { 0 };
  position_T node_end = { 0 };

  if (hb_array_size(children) > 0) {
    AST_NODE_T* first_child = hb_array_pointer_first(children);
    AST_NODE_T* last_child = hb_array_pointer_last(children);

    node_start = first_child->location.start;
    node_end = last_child->location.end;
  } else {
    node_start = parser->current_token->location.start;
    node_end = parser->current_token->location.start;
  }

  AST_HTML_ATTRIBUTE_NAME_NODE_T* attribute_name =
    ast_html_attribute_name_node_init(children, node_start, node_end, errors, parser->allocator);

  parser_text_clear(&text);

  return attribute_name;
}

static AST_HTML_ATTRIBUTE_VALUE_NODE_T* parser_parse_quoted_html_attribute_value(
  parser_T* parser,
  hb_array_T* children,
  hb_array_T** errors
) {
  parser_text_T text = parser_text_init(parser);
  token_T* opening_quote = parser_consume_expected(parser, TOKEN_QUOTE, errors);
  position_T start = parser->current_token->location.start;

  while (!token_is(parser, TOKEN_EOF)
         && !(token_is(parser, TOKEN_QUOTE) && hb_string_equals(parser->current_token->value, opening_quote->value))) {
    if (token_is(parser, TOKEN_HTML_TAG_END) || token_is(parser, TOKEN_HTML_TAG_SELF_CLOSE)) {
      lexer_state_snapshot_T saved_state = lexer_save_state(parser->lexer);
      bool found_closing_quote = false;
      token_T* lookahead = lexer_next_token(parser->lexer);

      while (lookahead && lookahead->type != TOKEN_EOF) {
        if (lookahead->type == TOKEN_QUOTE && hb_string_equals(lookahead->value, opening_quote->value)) {
          found_closing_quote = true;
          token_release(lookahead, parser->lexer);
          break;
        }

        token_release(lookahead, parser->lexer);

        lookahead = lexer_next_token(parser->lexer);
      }

      if (lookahead && !found_closing_quote && lookahead->type == TOKEN_EOF) {
        token_release(lookahead, parser->lexer);
      }

      lexer_restore_state(parser->lexer, saved_state);

      if (found_closing_quote) {
        parser_text_append(&text, parser->current_token->value);
        token_release(parser->current_token, parser->lexer);
        parser->current_token = lexer_next_token(parser->lexer);
        continue;
      }

      append_unclosed_quote_error(
        opening_quote,
        opening_quote->location.start,
        parser->current_token->location.start,
        parser->allocator,
        errors,
        &parser->options
      );

      parser_append_literal_node_from_text(parser, &text, children, start);
      parser_text_clear(&text);

      return ast_html_attribute_value_node_init(
        opening_quote,
        children,
        NULL,
        true,
        opening_quote->location.start,
        parser->current_token->location.start,
        *errors,
        parser->allocator
      );
    }

    hb_string_T value = parser_text_value(&text);
    bool text_ends_with_whitespace = !hb_string_is_empty(value) && is_whitespace(value.data[value.length - 1]);

    if (token_is(parser, TOKEN_IDENTIFIER) && text_ends_with_whitespace) {
      lexer_state_snapshot_T saved_state = lexer_save_state(parser->lexer);
      token_T* equals_token = lexer_next_token(parser->lexer);
      bool looks_like_new_attribute = false;

      if (equals_token && equals_token->type == TOKEN_EQUALS) {
        token_T* after_equals = lexer_next_token(parser->lexer);
        looks_like_new_attribute =
          (after_equals && after_equals->type == TOKEN_QUOTE
           && hb_string_equals(after_equals->value, opening_quote->value));

        if (after_equals) { token_release(after_equals, parser->lexer); }
      }

      if (equals_token) { token_release(equals_token, parser->lexer); }
      lexer_restore_state(parser->lexer, saved_state);

      if (looks_like_new_attribute) {
        append_unclosed_quote_error(
          opening_quote,
          opening_quote->location.start,
          parser->current_token->location.start,
          parser->allocator,
          errors,
          &parser->options
        );

        parser_append_literal_node_from_text(parser, &text, children, start);
        parser_text_clear(&text);

        return ast_html_attribute_value_node_init(
          opening_quote,
          children,
          NULL,
          true,
          opening_quote->location.start,
          parser->current_token->location.start,
          *errors,
          parser->allocator
        );
      }
    }

    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &text, children, start);

      hb_array_pointer_append(children, parser_parse_erb_tag(parser));

      start = parser->current_token->location.start;

      continue;
    }

    parser_text_append(&text, parser->current_token->value);
    token_release(parser->current_token, parser->lexer);

    parser->current_token = lexer_next_token(parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &text, children, start);
  parser_text_clear(&text);

  token_T* closing_quote = parser_consume_expected(parser, TOKEN_QUOTE, errors);

  return ast_html_attribute_value_node_init(
    opening_quote,
    children,
    closing_quote,
    true,
    opening_quote->location.start,
    closing_quote->location.end,
    *errors,
    parser->allocator
  );
}

static bool parser_attribute_value_is_missing(const parser_T* parser) {
  return token_is_any_of(parser, TOKEN_HTML_TAG_END, TOKEN_HTML_TAG_SELF_CLOSE, TOKEN_EOF)
      || parser_token_starts_tag(parser);
}

static AST_HTML_ATTRIBUTE_VALUE_NODE_T* parser_parse_html_attribute_value(parser_T* parser) {
  hb_array_T* children = hb_array_pointer_new(1, parser->allocator);
  hb_array_T* errors = NULL;

  // <div id="home">
  if (token_is(parser, TOKEN_QUOTE)) { return parser_parse_quoted_html_attribute_value(parser, children, &errors); }

  // <div id=home> or <div id=<%= "home" %>>
  parser_text_T text = parser_text_init(parser);
  position_T value_start = parser->current_token->location.start;
  position_T value_end = value_start;
  position_T start = value_start;

  while (
    token_is_none_of(parser, TOKEN_WHITESPACE, TOKEN_NEWLINE, TOKEN_HTML_TAG_END, TOKEN_HTML_TAG_SELF_CLOSE, TOKEN_EOF)
    && !parser_token_starts_tag(parser)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_literal_node_from_text(parser, &text, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      value_end = erb_node->location.end;
      start = parser->current_token->location.start;

      continue;
    }

    if (token_is_any_of(parser, TOKEN_QUOTE, TOKEN_BACKTICK, TOKEN_EQUALS)) {
      append_unexpected_character_in_unquoted_attribute_value_error(
        parser->current_token,
        parser->current_token->location.start,
        parser->current_token->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&text, token->value);
    value_end = token->location.end;
    token_release(token, parser->lexer);
  }

  parser_append_literal_node_from_text(parser, &text, children, start);
  parser_text_clear(&text);

  return ast_html_attribute_value_node_init(
    NULL,
    children,
    NULL,
    false,
    value_start,
    value_end,
    errors,
    parser->allocator
  );
}

static AST_HTML_ATTRIBUTE_NODE_T* parser_parse_html_attribute_missing_value(
  parser_T* parser,
  AST_HTML_ATTRIBUTE_NAME_NODE_T* attribute_name,
  token_T* equals
) {
  hb_array_T* errors = NULL;
  hb_string_T attribute_name_string = hb_string("unknown");

  if (hb_array_size(attribute_name->children) > 0) {
    AST_LITERAL_NODE_T* first_child = (AST_LITERAL_NODE_T*) hb_array_pointer_get(attribute_name->children, 0);

    if (first_child && first_child->base.type == AST_LITERAL_NODE && !hb_string_is_empty(first_child->content)) {
      attribute_name_string = first_child->content;
    }
  }

  append_missing_attribute_value_error(
    attribute_name_string,
    equals->location.start,
    parser->current_token->location.start,
    parser->allocator,
    &errors,
    &parser->options
  );

  AST_HTML_ATTRIBUTE_VALUE_NODE_T* empty_value = ast_html_attribute_value_node_init(
    NULL,
    hb_array_pointer_new(8, parser->allocator),
    NULL,
    false,
    equals->location.end,
    parser->current_token->location.start,
    errors,
    parser->allocator
  );

  return ast_html_attribute_node_init(
    attribute_name,
    equals,
    empty_value,
    attribute_name->base.location.start,
    parser->current_token->location.start,
    NULL,
    parser->allocator
  );
}

static AST_HTML_ATTRIBUTE_NODE_T* parser_parse_html_attribute(parser_T* parser) {
  AST_HTML_ATTRIBUTE_NAME_NODE_T* attribute_name = parser_parse_html_attribute_name(parser);

  if (parser->options.track_whitespace) {
    bool has_equals = (parser->current_token->type == TOKEN_EQUALS)
                   || lexer_peek_for_token_type_after_whitespace(parser->lexer, TOKEN_EQUALS);

    if (has_equals) {
      parser_text_T equals_text = parser_text_init(parser);
      position_T equals_start = { 0 };
      position_T equals_end = { 0 };
      uint32_t range_start = 0;
      uint32_t range_end = 0;

      bool equals_start_present = false;
      while (token_is_any_of(parser, TOKEN_WHITESPACE, TOKEN_NEWLINE)) {
        token_T* whitespace = parser_advance(parser);

        if (equals_start_present == false) {
          equals_start_present = true;
          equals_start = whitespace->location.start;
          range_start = whitespace->range.from;
        }

        parser_text_append(&equals_text, whitespace->value);
        token_release(whitespace, parser->lexer);
      }

      token_T* equals = parser_advance(parser);

      if (equals_start_present == false) {
        equals_start = equals->location.start;
        range_start = equals->range.from;
      }

      parser_text_append(&equals_text, equals->value);
      equals_end = equals->location.end;
      range_end = equals->range.to;
      token_release(equals, parser->lexer);

      while (token_is_any_of(parser, TOKEN_WHITESPACE, TOKEN_NEWLINE)) {
        token_T* whitespace = parser_advance(parser);
        parser_text_append(&equals_text, whitespace->value);
        equals_end = whitespace->location.end;
        range_end = whitespace->range.to;
        token_release(whitespace, parser->lexer);
      }

      token_T* equals_with_whitespace = hb_allocator_alloc(parser->allocator, sizeof(token_T));

      if (!equals_with_whitespace) {
        parser_text_clear(&equals_text);

        return ast_html_attribute_node_init(
          attribute_name,
          NULL,
          NULL,
          attribute_name->base.location.start,
          attribute_name->base.location.end,
          NULL,
          parser->allocator
        );
      }

      equals_with_whitespace->type = TOKEN_EQUALS;

      hb_string_T equals_value = parser_text_value(&equals_text);
      char* arena_copy = hb_allocator_strndup(parser->allocator, equals_value.data, equals_value.length);
      equals_with_whitespace->value = hb_string_from_data(arena_copy, equals_value.length);
      equals_with_whitespace->owns_value = true;

      parser_text_clear(&equals_text);

      equals_with_whitespace->location = (location_T) { .start = equals_start, .end = equals_end };
      equals_with_whitespace->range = (range_T) { .from = range_start, .to = range_end };

      // <div class = >
      if (parser_attribute_value_is_missing(parser)) {
        return parser_parse_html_attribute_missing_value(parser, attribute_name, equals_with_whitespace);
      }

      AST_HTML_ATTRIBUTE_VALUE_NODE_T* attribute_value = parser_parse_html_attribute_value(parser);

      return ast_html_attribute_node_init(
        attribute_name,
        equals_with_whitespace,
        attribute_value,
        attribute_name->base.location.start,
        attribute_value->base.location.end,
        NULL,
        parser->allocator
      );
    } else {
      return ast_html_attribute_node_init(
        attribute_name,
        NULL,
        NULL,
        attribute_name->base.location.start,
        attribute_name->base.location.end,
        NULL,
        parser->allocator
      );
    }
  } else {
    parser_consume_whitespace(parser, NULL);
  }

  token_T* equals = parser_consume_if_present(parser, TOKEN_EQUALS);

  if (equals != NULL) {
    parser_consume_whitespace(parser, NULL);

    // <div class= >
    if (parser_attribute_value_is_missing(parser)) {
      return parser_parse_html_attribute_missing_value(parser, attribute_name, equals);
    }

    AST_HTML_ATTRIBUTE_VALUE_NODE_T* attribute_value = parser_parse_html_attribute_value(parser);

    return ast_html_attribute_node_init(
      attribute_name,
      equals,
      attribute_value,
      attribute_name->base.location.start,
      attribute_value->base.location.end,
      NULL,
      parser->allocator
    );
  }

  return ast_html_attribute_node_init(
    attribute_name,
    NULL,
    NULL,
    attribute_name->base.location.start,
    attribute_name->base.location.end,
    NULL,
    parser->allocator
  );
}

static void parser_skip_erb_content(lexer_T* lexer) {
  token_T* token = NULL;

  do {
    token = lexer_next_token(lexer);

    if (token->type == TOKEN_ERB_END || token->type == TOKEN_EOF) {
      token_release(token, lexer);
      break;
    }

    token_release(token, lexer);
  } while (true);
}

static bool parser_lookahead_erb_is_attribute(lexer_T* lexer) {
  token_T* after = NULL;
  bool has_name_suffix = false;
  bool seen_whitespace = false;

  do {
    after = lexer_next_token(lexer);

    if (after->type == TOKEN_EOF) {
      token_release(after, lexer);
      return false;
    }

    if (after->type == TOKEN_EQUALS) {
      token_release(after, lexer);
      return true;
    }

    if (after->type == TOKEN_WHITESPACE || after->type == TOKEN_NEWLINE) {
      seen_whitespace = true;
      token_release(after, lexer);
      continue;
    }

    if (seen_whitespace) {
      token_release(after, lexer);
      return has_name_suffix;
    }

    if (after->type == TOKEN_IDENTIFIER || after->type == TOKEN_CHARACTER || after->type == TOKEN_DASH
        || after->type == TOKEN_UNDERSCORE || after->type == TOKEN_COLON || after->type == TOKEN_AT
        || after->type == TOKEN_ERB_START) {

      if (after->type == TOKEN_ERB_START) {
        bool is_output_tag = hb_string_starts_with(after->value, hb_string("<%="));
        token_release(after, lexer);

        if (!is_output_tag && parser_lookahead_erb_is_control_flow(lexer)) { return has_name_suffix; }

        parser_skip_erb_content(lexer);
      } else {
        has_name_suffix = true;
        token_release(after, lexer);
      }
      continue;
    }

    token_release(after, lexer);
    return has_name_suffix;

  } while (true);
}

static bool starts_with_keyword(hb_string_T string, const char* keyword) {
  hb_string_T prefix = hb_string(keyword);

  if (string.length < prefix.length) { return false; }
  if (strncmp(string.data, prefix.data, prefix.length) != 0) { return false; }
  if (string.length == prefix.length) { return true; }

  return is_whitespace(string.data[prefix.length]);
}

static AST_HTML_TEXT_NODE_T* parser_advance_as_text(parser_T* parser) {
  token_T* token = parser_advance(parser);

  AST_HTML_TEXT_NODE_T* text = ast_html_text_node_init(
    token->value,
    token->location.start,
    token->location.end,
    hb_array_pointer_new(0, parser->allocator),
    parser->allocator
  );

  token_release(token, parser->lexer);

  return text;
}

// TODO: ideally we could avoid basing this off of strings, and use the step in analyze.c
static bool parser_lookahead_erb_is_control_flow(const lexer_T* lexer) {
  lexer_T lexer_copy = *lexer;
  token_T* content = lexer_next_token(&lexer_copy);

  if (content == NULL || content->type != TOKEN_ERB_CONTENT) {
    if (content) { token_release(content, &lexer_copy); }

    return false;
  }

  hb_string_T trimmed = hb_string_trim_start(content->value);

  bool is_control_flow = starts_with_keyword(trimmed, "end") || starts_with_keyword(trimmed, "else")
                      || starts_with_keyword(trimmed, "elsif") || starts_with_keyword(trimmed, "in")
                      || starts_with_keyword(trimmed, "when") || starts_with_keyword(trimmed, "rescue")
                      || starts_with_keyword(trimmed, "ensure");

  token_release(content, &lexer_copy);

  return is_control_flow;
}

static void parser_handle_erb_in_open_tag(parser_T* parser, hb_array_T* children) {
  bool is_output_tag = !hb_string_is_empty(parser->current_token->value)
                    && hb_string_starts_with(parser->current_token->value, hb_string("<%="));

  if (!is_output_tag) {
    hb_array_pointer_append(children, parser_parse_erb_tag(parser));

    return;
  }

  lexer_T lexer_copy = *parser->lexer;

  token_T* erb_start = lexer_next_token(&lexer_copy);
  token_release(erb_start, parser->lexer);
  parser_skip_erb_content(&lexer_copy);

  bool looks_like_attribute = parser_lookahead_erb_is_attribute(&lexer_copy);

  if (looks_like_attribute) {
    hb_array_pointer_append(children, parser_parse_html_attribute(parser));
  } else {
    hb_array_pointer_append(children, parser_parse_erb_tag(parser));
  }
}

static void parser_handle_whitespace_in_open_tag(parser_T* parser, hb_array_T* children) {
  token_T* whitespace = parser_consume_if_present(parser, TOKEN_WHITESPACE);

  if (whitespace != NULL) {
    parser_handle_whitespace(parser, whitespace, children);
    return;
  }

  token_T* newline = parser_consume_if_present(parser, TOKEN_NEWLINE);

  if (newline != NULL) { parser_handle_whitespace(parser, newline, children); }
}

static AST_HTML_OPEN_TAG_NODE_T* parser_parse_html_open_tag(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(0, parser->allocator);

  token_T* tag_start = parser_consume_expected(parser, TOKEN_HTML_TAG_START, &errors);
  token_T* tag_name = parser_consume_expected(parser, TOKEN_IDENTIFIER, &errors);

  parser_consume_dot_notation_segments(parser, tag_name, &errors);

  bool previous_was_quoted_value = false;

  while (token_is_none_of(parser, TOKEN_HTML_TAG_END, TOKEN_HTML_TAG_SELF_CLOSE, TOKEN_EOF)) {
    if (parser_token_starts_tag(parser)) {
      append_unclosed_open_tag_error(
        tag_name,
        tag_name->location.start,
        parser->current_token->location.start,
        parser->allocator,
        &errors,
        &parser->options
      );

      return ast_html_open_tag_node_init(
        tag_start,
        tag_name,
        NULL,
        children,
        false,
        tag_start->location.start,
        parser->current_token->location.start,
        errors,
        parser->allocator
      );
    }

    if (token_is_any_of(parser, TOKEN_WHITESPACE, TOKEN_NEWLINE)) {
      previous_was_quoted_value = false;
      parser_handle_whitespace_in_open_tag(parser, children);
      continue;
    }

    if (token_is(parser, TOKEN_ERB_START)) {
      previous_was_quoted_value = false;
      parser_handle_erb_in_open_tag(parser, children);
      continue;
    }

    if (token_is(parser, TOKEN_PERCENT)) {
      lexer_T lexer_copy = *parser->lexer;
      token_T* peek_token = lexer_next_token(&lexer_copy);

      if (peek_token && peek_token->type == TOKEN_HTML_TAG_END) {
        position_T stray_start = parser->current_token->location.start;
        position_T stray_end = peek_token->location.end;
        token_release(peek_token, parser->lexer);

        append_stray_erb_closing_tag_error(stray_start, stray_end, parser->allocator, &errors, &parser->options);

        token_T* percent = parser_advance(parser);
        token_T* greater_than = parser_advance(parser);

        AST_LITERAL_NODE_T* literal =
          ast_literal_node_init(hb_string("%>"), stray_start, stray_end, NULL, parser->allocator);
        hb_array_pointer_append(children, literal);

        token_release(percent, parser->lexer);
        token_release(greater_than, parser->lexer);

        previous_was_quoted_value = false;
        continue;
      }

      token_release(peek_token, parser->lexer);
    }

    // <div / class="a">
    if (token_is(parser, TOKEN_SLASH)) {
      token_T* solidus = parser_advance(parser);

      append_unexpected_solidus_in_tag_error(
        solidus,
        solidus->location.start,
        solidus->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );

      token_release(solidus, parser->lexer);
      previous_was_quoted_value = false;
      continue;
    }

    if (token_is(parser, TOKEN_ERROR)) {
      parser_append_unexpected_error(
        parser,
        &errors,
        "Unexpected Token",
        TOKEN_IDENTIFIER,
        TOKEN_AT,
        TOKEN_ERB_START,
        TOKEN_WHITESPACE,
        TOKEN_NEWLINE
      );
      continue;
    }

    // <div class="a"id="b">
    if (previous_was_quoted_value) {
      append_missing_whitespace_between_attributes_error(
        parser->current_token,
        parser->current_token->location.start,
        parser->current_token->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );
    }

    // <div =foo>
    if (token_is(parser, TOKEN_EQUALS)) {
      append_unexpected_equals_sign_before_attribute_name_error(
        parser->current_token,
        parser->current_token->location.start,
        parser->current_token->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );
    }

    AST_HTML_ATTRIBUTE_NODE_T* attribute = parser_parse_html_attribute(parser);
    hb_array_pointer_append(children, attribute);

    previous_was_quoted_value = attribute->value != NULL && attribute->value->close_quote != NULL;
  }

  if (token_is(parser, TOKEN_EOF)) {
    append_unclosed_open_tag_error(
      tag_name,
      tag_name->location.start,
      parser->current_token->location.start,
      parser->allocator,
      &errors,
      &parser->options
    );

    return ast_html_open_tag_node_init(
      tag_start,
      tag_name,
      NULL,
      children,
      false,
      tag_start->location.start,
      parser->current_token->location.start,
      errors,
      parser->allocator
    );
  }

  bool is_self_closing = false;

  token_T* tag_end = parser_consume_if_present(parser, TOKEN_HTML_TAG_END);

  if (tag_end == NULL) {
    tag_end = parser_consume_expected(parser, TOKEN_HTML_TAG_SELF_CLOSE, &errors);

    if (tag_end == NULL) {
      token_release(tag_start, parser->lexer);
      token_release(tag_name, parser->lexer);

      hb_array_free(&children);
      hb_array_free(&errors);

      return NULL;
    }

    is_self_closing = true;
  }

  return ast_html_open_tag_node_init(
    tag_start,
    tag_name,
    tag_end,
    children,
    is_self_closing,
    tag_start->location.start,
    tag_end->location.end,
    errors,
    parser->allocator
  );
}

static AST_HTML_CLOSE_TAG_NODE_T* parser_parse_html_close_tag(parser_T* parser) {
  hb_array_T* errors = NULL;
  hb_array_T* children = hb_array_pointer_new(0, parser->allocator);

  token_T* tag_opening = parser_consume_expected(parser, TOKEN_HTML_TAG_START_CLOSE, &errors);

  parser_consume_whitespace(parser, children);

  token_T* tag_name = parser_consume_expected(parser, TOKEN_IDENTIFIER, &errors);

  parser_consume_dot_notation_segments(parser, tag_name, &errors);

  if (parser->svg_depth > 0 && hb_string_equals_case_insensitive(tag_name->value, hb_string("svg"))) {
    parser->svg_depth--;
  }

  parser_consume_whitespace(parser, children);

  token_T* tag_closing = parser_consume_if_present(parser, TOKEN_HTML_TAG_END);

  // </div/>
  if (tag_closing == NULL && token_is(parser, TOKEN_HTML_TAG_SELF_CLOSE)) {
    tag_closing = parser_advance(parser);

    append_end_tag_with_trailing_solidus_error(
      tag_name,
      tag_closing->location.start,
      tag_closing->location.end,
      parser->allocator,
      &errors,
      &parser->options
    );
  }

  if (tag_closing == NULL) {
    append_unclosed_close_tag_error(
      tag_name,
      tag_opening->location.start,
      tag_name->location.end,
      parser->allocator,
      &errors,
      &parser->options
    );
  }

  if (tag_closing != NULL && is_void_element(tag_name->value) && parser_in_svg_context(parser) == false) {
    hb_string_T expected = html_self_closing_tag_string(tag_name->value, parser->allocator);
    hb_string_T got = html_closing_tag_string(tag_name->value, parser->allocator);

    append_void_element_closing_tag_error(
      tag_name,
      expected,
      got,
      tag_opening->location.start,
      tag_closing->location.end,
      parser->allocator,
      &errors,
      &parser->options
    );

    hb_allocator_dealloc(parser->allocator, expected.data);
    hb_allocator_dealloc(parser->allocator, got.data);
  }

  position_T end_position = tag_closing != NULL ? tag_closing->location.end : tag_name->location.end;

  return ast_html_close_tag_node_init(
    tag_opening,
    tag_name,
    children,
    tag_closing,
    tag_opening->location.start,
    end_position,
    errors,
    parser->allocator
  );
}

// TODO: this should probably be AST_HTML_ELEMENT_NODE_T with a AST_HTML_SELF_CLOSING_TAG_NODE_T
static AST_HTML_ELEMENT_NODE_T* parser_parse_html_self_closing_element(
  const parser_T* parser,
  AST_HTML_OPEN_TAG_NODE_T* open_tag
) {
  return ast_html_element_node_init(
    (AST_NODE_T*) open_tag,
    token_copy(open_tag->tag_name, parser->allocator),
    NULL,
    NULL,
    true,
    hb_string("HTML"),
    open_tag->base.location.start,
    open_tag->base.location.end,
    NULL,
    parser->allocator
  );
}

static AST_HTML_ELEMENT_NODE_T* parser_parse_html_regular_element(
  parser_T* parser,
  AST_HTML_OPEN_TAG_NODE_T* open_tag
) {
  hb_array_T* errors = NULL;
  hb_array_T* body = hb_array_pointer_new(8, parser->allocator);

  parser_push_open_tag(parser, open_tag->tag_name);

  if (parser_element_has_foreign_content(parser, open_tag->tag_name->value)) {
    hb_string_T tag_name = open_tag->tag_name->value;
    hb_string_T end_tag_name = parser_foreign_content_has_end_tag(tag_name) ? tag_name : HB_STRING_NULL;

    parser_enter_foreign_content(parser, parser_get_foreign_content_kind(tag_name), end_tag_name);
    parser_parse_foreign_content(parser, body, &errors);
  } else {
    parser_parse_in_data_state(parser, body, &errors);
  }

  if (!token_is(parser, TOKEN_HTML_TAG_START_CLOSE)) {
    return parser_handle_missing_close_tag(parser, open_tag, body, &errors);
  }

  AST_HTML_CLOSE_TAG_NODE_T* close_tag = parser_parse_html_close_tag(parser);

  if (parser_in_svg_context(parser) == false && is_void_element(close_tag->tag_name->value)) {
    hb_array_pointer_append(body, close_tag);
    parser_parse_in_data_state(parser, body, &errors);
    close_tag = parser_parse_html_close_tag(parser);
  }

  bool matches_stack = parser_check_matching_tag(parser, close_tag->tag_name->value);

  if (matches_stack) {
    token_T* popped_token = parser_pop_open_tag(parser);
    token_release(popped_token, parser->lexer);
  } else if (parser_can_close_ancestor(parser, close_tag->tag_name->value)) {
    size_t depth = parser_find_ancestor_depth(parser, close_tag->tag_name->value);

    for (size_t i = 0; i < depth; i++) {
      token_T* unclosed = parser_pop_open_tag(parser);

      if (unclosed != NULL) {
        append_missing_closing_tag_error(
          unclosed,
          unclosed->location.start,
          unclosed->location.end,
          parser->allocator,
          &errors,
          &parser->options
        );
        token_release(unclosed, parser->lexer);
      }
    }

    token_T* popped_token = parser_pop_open_tag(parser);
    token_release(popped_token, parser->lexer);
  } else {
    parser_handle_mismatched_tags(parser, close_tag, &errors);
  }

  return ast_html_element_node_init(
    (AST_NODE_T*) open_tag,
    token_copy(open_tag->tag_name, parser->allocator),
    body,
    (AST_NODE_T*) close_tag,
    false,
    hb_string("HTML"),
    open_tag->base.location.start,
    close_tag->base.location.end,
    errors,
    parser->allocator
  );
}

static AST_NODE_T* parser_parse_html_element(parser_T* parser) {
  AST_HTML_OPEN_TAG_NODE_T* open_tag = parser_parse_html_open_tag(parser);

  if (open_tag->tag_closing == NULL) { return (AST_NODE_T*) open_tag; }

  // <tag />
  if (open_tag->is_void) { return (AST_NODE_T*) parser_parse_html_self_closing_element(parser, open_tag); }

  if (hb_string_equals_case_insensitive(open_tag->tag_name->value, hb_string("svg"))) { parser->svg_depth++; }

  // <tag>, in void element list, and not in inside an <svg> element
  if (!open_tag->is_void && is_void_element(open_tag->tag_name->value) && !parser_in_svg_context(parser)) {
    return (AST_NODE_T*) parser_parse_html_self_closing_element(parser, open_tag);
  }

  if (parser_element_has_foreign_content(parser, open_tag->tag_name->value)) {
    AST_HTML_ELEMENT_NODE_T* regular_element = parser_parse_html_regular_element(parser, open_tag);

    if (regular_element != NULL) { return (AST_NODE_T*) regular_element; }
  }

  return (AST_NODE_T*) open_tag;
}

static AST_NODE_T* parser_parse_erb_tag(parser_T* parser) {
  hb_array_T* errors = NULL;

  token_T* opening_tag = parser_consume_expected(parser, TOKEN_ERB_START, &errors);
  token_T* content = parser_consume_expected(parser, TOKEN_ERB_CONTENT, &errors);

  token_T* closing_tag = NULL;
  position_T end_position;

  if (token_is(parser, TOKEN_ERB_END)) {
    closing_tag = parser_consume_expected(parser, TOKEN_ERB_END, &errors);
    end_position = closing_tag->location.end;

    bool is_well_formed = hb_string_equals(closing_tag->value, hb_string("%>"))
                       || hb_string_equals(closing_tag->value, hb_string("-%>"))
                       || hb_string_equals(closing_tag->value, hb_string("=%>"))
                       || hb_string_equals(closing_tag->value, hb_string("%%>"));

    if (!is_well_formed) {
      append_malformed_erb_closing_tag_error(
        opening_tag,
        closing_tag,
        opening_tag->location.start,
        closing_tag->location.end,
        parser->allocator,
        &errors,
        &parser->options
      );
    }
  } else if (token_is(parser, TOKEN_ERB_START)) {
    append_nested_erb_tag_error(
      opening_tag,
      parser->current_token->location.start.line,
      parser->current_token->location.start.column,
      parser->current_token->location.start,
      parser->current_token->location.end,
      parser->allocator,
      &errors,
      &parser->options
    );
    end_position = parser->current_token->location.start;
  } else {
    append_unclosed_erb_tag_error(
      opening_tag,
      opening_tag->location.start,
      parser->current_token->location.start,
      parser->allocator,
      &errors,
      &parser->options
    );
    end_position = parser->current_token->location.start;
  }

  if (hb_string_equals(opening_tag->value, hb_string("<%#"))) {
    return (AST_NODE_T*) ast_erb_comment_node_init(
      opening_tag,
      content,
      closing_tag,
      opening_tag->location.start,
      end_position,
      errors,
      parser->allocator
    );
  }

  return (AST_NODE_T*) ast_erb_content_node_init(
    opening_tag,
    content,
    closing_tag,
    NULL,
    false,
    false,
    HERB_PRISM_NODE_EMPTY,
    opening_tag->location.start,
    end_position,
    errors,
    parser->allocator
  );
}

static bool is_tag_name_character(char character) {
  return (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z')
      || (character >= '0' && character <= '9') || character == '-';
}

static bool parser_scan_for_end_tag(const parser_T* parser, hb_string_T tag_name) {
  hb_string_T source = parser->lexer->source;

  if (hb_string_is_empty(source) || hb_string_is_empty(tag_name)) { return false; }

  for (uint32_t index = parser->current_token->range.from; index + 2 < source.length; index++) {
    if (source.data[index] != '<' || source.data[index + 1] != '/') { continue; }

    uint32_t name_start = index + 2;

    if (name_start + tag_name.length > source.length) { return false; }

    hb_string_T candidate = { .data = source.data + name_start, .length = tag_name.length };

    if (!hb_string_equals_case_insensitive(candidate, tag_name)) { continue; }

    uint32_t after = name_start + tag_name.length;

    if (after >= source.length || !is_tag_name_character(source.data[after])) { return true; }
  }

  return false;
}

static bool parser_foreign_content_end_tag_ahead(parser_T* parser, hb_string_T tag_name) {
  int index = parser_foreign_content_element_index(tag_name);
  uint32_t position = parser->current_token->range.from;

  if (index >= 0 && position >= parser->foreign_content_absent_from[index]) { return false; }

  if (parser_scan_for_end_tag(parser, tag_name)) { return true; }

  if (index >= 0 && position < parser->foreign_content_absent_from[index]) {
    parser->foreign_content_absent_from[index] = position;
  }

  return false;
}

// <title> and <plaintext> are ordinary elements in XML documents, <title> also inside <svg>
static bool parser_element_has_foreign_content(parser_T* parser, hb_string_T tag_name) {
  if (parser_get_foreign_content_kind(tag_name) == FOREIGN_CONTENT_NONE) { return false; }
  if (parser_foreign_content_is_html_only(tag_name) && parser->xml_document) { return false; }
  if (hb_string_equals_case_insensitive(tag_name, hb_string("title")) && parser_in_svg_context(parser)) {
    return false;
  }

  if (parser_foreign_content_has_end_tag(tag_name) && !parser_foreign_content_end_tag_ahead(parser, tag_name)) {
    return false;
  }

  return true;
}

// <textarea> and <title> hold text, <script> and <style> hold raw source
static void parser_append_foreign_content_from_text(
  const parser_T* parser,
  parser_text_T* text,
  hb_array_T* children,
  position_T start
) {
  bool is_text = parser->foreign_content_kind == FOREIGN_CONTENT_RCDATA;
  hb_string_T content = parser_text_value(text);

  if (!is_text || hb_string_is_empty(content)) {
    parser_append_literal_node_from_text(parser, text, children, start);
    return;
  }

  hb_array_pointer_append(
    children,
    ast_html_text_node_init(content, start, parser->current_token->location.start, NULL, parser->allocator)
  );

  parser_text_clear(text);
}

static void parser_parse_foreign_content(parser_T* parser, hb_array_T* children, hb_array_T** errors) {
  parser_text_T content = parser_text_init(parser);
  position_T start = parser->current_token->location.start;
  bool has_closing_tag = !hb_string_is_empty(parser->foreign_content_tag_name);

  while (!token_is(parser, TOKEN_EOF)) {
    if (token_is(parser, TOKEN_ERB_START)) {
      parser_append_foreign_content_from_text(parser, &content, children, start);

      AST_NODE_T* erb_node = parser_parse_erb_tag(parser);
      hb_array_pointer_append(children, erb_node);

      start = parser->current_token->location.start;

      continue;
    }

    if (has_closing_tag && token_is(parser, TOKEN_HTML_TAG_START_CLOSE)) {
      lexer_state_snapshot_T saved_state = lexer_save_state(parser->lexer);

      token_T* next_token = lexer_next_token(parser->lexer);
      bool is_potential_match = false;

      if (next_token && next_token->type == TOKEN_IDENTIFIER && !hb_string_is_empty(next_token->value)) {
        is_potential_match = parser_is_foreign_content_closing_tag_name(parser, next_token->value);
      }

      lexer_restore_state(parser->lexer, saved_state);

      if (next_token) { token_release(next_token, parser->lexer); }

      if (is_potential_match) {
        parser_append_foreign_content_from_text(parser, &content, children, start);
        parser_exit_foreign_content(parser);

        parser_text_clear(&content);

        return;
      }
    }

    token_T* token = parser_advance(parser);
    parser_text_append(&content, token->value);
    token_release(token, parser->lexer);
  }

  parser_append_foreign_content_from_text(parser, &content, children, start);
  parser_exit_foreign_content(parser);
  parser_text_clear(&content);
}

static void parser_parse_in_data_state(parser_T* parser, hb_array_T* children, hb_array_T** errors) {
  if (!parser->options.html) {
    parser_parse_foreign_content(parser, children, errors);
    return;
  }

  while (token_is_not(parser, TOKEN_EOF)) {
    if (parser_options_past_deadline(&parser->options)) { break; }

    if (token_is(parser, TOKEN_ERB_START)) {
      hb_array_pointer_append(children, parser_parse_erb_tag(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_HTML_DOCTYPE)) {
      hb_array_pointer_append(children, parser_parse_html_doctype(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_XML_DECLARATION)) {
      hb_array_pointer_append(children, parser_parse_xml_declaration(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_XML_PROCESSING_INSTRUCTION_START)) {
      hb_array_pointer_append(children, parser_parse_xml_processing_instruction(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_CDATA_START)) {
      hb_array_pointer_append(children, parser_parse_cdata(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_HTML_COMMENT_START)) {
      hb_array_pointer_append(children, parser_parse_html_comment(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_HTML_TAG_START)) {
      if (parser_lookahead_is_valid_dot_notation_open_tag(parser)) {
        hb_array_pointer_append(children, parser_parse_html_element(parser));
      } else {
        hb_array_pointer_append(children, parser_advance_as_text(parser));
      }
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is(parser, TOKEN_HTML_TAG_START_CLOSE)) {
      hb_array_pointer_append(children, parser_parse_html_close_tag(parser));
      parser->consecutive_error_count = 0;
      continue;
    }

    if (token_is_any_of(
          parser,
          TOKEN_AMPERSAND,
          TOKEN_AT,
          TOKEN_BACKSLASH,
          TOKEN_BACKTICK,
          TOKEN_CHARACTER,
          TOKEN_COLON,
          TOKEN_DASH,
          TOKEN_EQUALS,
          TOKEN_EXCLAMATION,
          TOKEN_HTML_TAG_END,
          TOKEN_IDENTIFIER,
          TOKEN_LT,
          TOKEN_NBSP,
          TOKEN_NEWLINE,
          TOKEN_PERCENT,
          TOKEN_QUOTE,
          TOKEN_SEMICOLON,
          TOKEN_SLASH,
          TOKEN_UNDERSCORE,
          TOKEN_WHITESPACE
        )) {
      hb_array_pointer_append(children, parser_parse_text_content(parser, errors));
      parser->consecutive_error_count = 0;
      continue;
    }

    parser->consecutive_error_count++;

    if (parser->consecutive_error_count >= MAX_CONSECUTIVE_ERRORS) {
      parser->in_recovery_mode = true;
      parser_synchronize(parser, errors);
      parser->consecutive_error_count = 0;
      continue;
    }

    parser_append_unexpected_error(
      parser,
      errors,
      "Unexpected token",
      TOKEN_ERB_START,
      TOKEN_HTML_DOCTYPE,
      TOKEN_HTML_COMMENT_START,
      TOKEN_IDENTIFIER,
      TOKEN_WHITESPACE,
      TOKEN_NBSP,
      TOKEN_AT,
      TOKEN_BACKSLASH,
      TOKEN_NEWLINE
    );

    parser_synchronize(parser, errors);
  }
}

typedef struct {
  hb_string_T tag_name;
  size_t next_close_index;
} unmatched_close_tags_T;

static unmatched_close_tags_T* find_unmatched_close_tags(const hb_array_T* unmatched, hb_string_T tag_name) {
  for (size_t i = 0; i < hb_array_size(unmatched); i++) {
    unmatched_close_tags_T* entry = hb_array_get(unmatched, i);
    if (hb_string_equals_case_insensitive(entry->tag_name, tag_name)) { return entry; }
  }

  return NULL;
}

static bool collect_close_tag_indices(
  hb_array_T* nodes,
  hb_array_T* close_tag_indices,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  size_t no_index = (size_t) -1;

  for (size_t i = 0; i < hb_array_size(nodes); i++) {
    if (!hb_array_append(close_tag_indices, &no_index)) { return false; }
  }

  hb_array_T unmatched;
  hb_array_init(&unmatched, sizeof(unmatched_close_tags_T), 0, allocator);
  bool collected = true;

  for (size_t index = hb_array_size(nodes); index-- > 0;) {
    if (parser_options_past_deadline(options)) {
      collected = false;
      break;
    }

    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, index);
    if (node == NULL) { continue; }

    if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      hb_string_T tag_name = ((AST_HTML_CLOSE_TAG_NODE_T*) node)->tag_name->value;
      unmatched_close_tags_T* entry = find_unmatched_close_tags(&unmatched, tag_name);

      if (entry != NULL) {
        hb_array_set(close_tag_indices, index, &entry->next_close_index);
        entry->next_close_index = index;
      } else {
        unmatched_close_tags_T new_entry = { .tag_name = tag_name, .next_close_index = index };

        if (!hb_array_append(&unmatched, &new_entry)) {
          collected = false;
          break;
        }
      }
    } else if (node->type == AST_HTML_OPEN_TAG_NODE) {
      hb_string_T tag_name = ((AST_HTML_OPEN_TAG_NODE_T*) node)->tag_name->value;
      unmatched_close_tags_T* entry = find_unmatched_close_tags(&unmatched, tag_name);

      if (entry != NULL && entry->next_close_index != no_index) {
        size_t close_index = entry->next_close_index;

        entry->next_close_index = *(size_t*) hb_array_get(close_tag_indices, close_index);
        hb_array_set(close_tag_indices, index, &close_index);
      }
    }
  }

  hb_array_deinit(&unmatched);

  return collected;
}

static size_t scan_for_matching_close_tag(
  hb_array_T* nodes,
  size_t open_index,
  size_t end_index,
  hb_string_T tag_name,
  const parser_options_T* options
) {
  int depth = 0;

  for (size_t index = open_index + 1; index < end_index; index++) {
    if (parser_options_past_deadline(options)) { return (size_t) -1; }

    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, index);
    if (node == NULL) { continue; }

    if (node->type == AST_HTML_OPEN_TAG_NODE) {
      AST_HTML_OPEN_TAG_NODE_T* open = (AST_HTML_OPEN_TAG_NODE_T*) node;

      if (hb_string_equals_case_insensitive(open->tag_name->value, tag_name)) { depth++; }
    } else if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      AST_HTML_CLOSE_TAG_NODE_T* close = (AST_HTML_CLOSE_TAG_NODE_T*) node;

      if (hb_string_equals_case_insensitive(close->tag_name->value, tag_name)) {
        if (depth == 0) { return index; }
        depth--;
      }
    }
  }

  return (size_t) -1;
}

static size_t find_matching_close_tag(
  hb_array_T* nodes,
  const hb_array_T* close_tag_indices,
  size_t open_index,
  size_t end_index,
  hb_string_T tag_name,
  const parser_options_T* options
) {
  if (close_tag_indices == NULL) {
    return scan_for_matching_close_tag(nodes, open_index, end_index, tag_name, options);
  }

  size_t close_index = *(size_t*) hb_array_get(close_tag_indices, open_index);

  return close_index < end_index ? close_index : (size_t) -1;
}

static size_t find_implicit_close_index(
  hb_array_T* nodes,
  const hb_array_T* close_tag_indices,
  size_t start_index,
  size_t end_index,
  hb_string_T tag_name,
  const parser_options_T* options
) {
  const html_element_info_T* element_info = html_element_info_find(tag_name);
  if (element_info == NULL || element_info->optional_end_tag == NULL) { return (size_t) -1; }

  const html_optional_end_tag_T* optional_end_tag = element_info->optional_end_tag;

  for (size_t index = start_index + 1; index < end_index; index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, index);
    if (node == NULL) { continue; }

    if (node->type == AST_HTML_OPEN_TAG_NODE) {
      AST_HTML_OPEN_TAG_NODE_T* open = (AST_HTML_OPEN_TAG_NODE_T*) node;
      hb_string_T next_tag_name = open->tag_name->value;

      if (should_implicitly_close(optional_end_tag, next_tag_name)) { return index; }

      size_t nested_close_index =
        find_matching_close_tag(nodes, close_tag_indices, index, end_index, next_tag_name, options);
      if (nested_close_index != (size_t) -1) { index = nested_close_index; }
    } else if (node->type == AST_HTML_ELEMENT_NODE) {
      AST_HTML_ELEMENT_NODE_T* element = (AST_HTML_ELEMENT_NODE_T*) node;

      if (element->tag_name != NULL && should_implicitly_close(optional_end_tag, element->tag_name->value)) {
        return index;
      }
    } else if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      AST_HTML_CLOSE_TAG_NODE_T* close = (AST_HTML_CLOSE_TAG_NODE_T*) node;
      hb_string_T close_tag_name = close->tag_name->value;

      if (parent_closes_element(optional_end_tag, close_tag_name)) { return index; }
    }
  }

  return end_index;
}

static bool requires_end_tag_at(
  hb_array_T* nodes,
  size_t implicit_close_index,
  size_t end_index,
  hb_string_T tag_name,
  hb_string_T parent_tag_name
) {
  const html_optional_end_tag_T* optional_end_tag = html_element_info_find(tag_name)->optional_end_tag;

  if (implicit_close_index >= end_index) { return requires_end_tag_at_end_of(optional_end_tag, parent_tag_name); }

  const AST_NODE_T* node = hb_array_pointer_get(nodes, implicit_close_index);

  switch (node->type) {
    case AST_HTML_OPEN_TAG_NODE:
      return requires_end_tag_before(optional_end_tag, ((const AST_HTML_OPEN_TAG_NODE_T*) node)->tag_name->value);
    case AST_HTML_ELEMENT_NODE:
      return requires_end_tag_before(optional_end_tag, ((const AST_HTML_ELEMENT_NODE_T*) node)->tag_name->value);
    case AST_HTML_CLOSE_TAG_NODE:
      return requires_end_tag_at_end_of(optional_end_tag, ((const AST_HTML_CLOSE_TAG_NODE_T*) node)->tag_name->value);
    default: return false;
  }
}

static void report_missing_required_closing_tag(
  const AST_HTML_OPEN_TAG_NODE_T* open_tag,
  position_T insertion_point,
  hb_array_T** errors,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  position_T start = open_tag->base.location.start;
  position_T end = open_tag->base.location.end;

  if (options && options->strict) {
    append_missing_required_closing_tag_error(
      open_tag->tag_name,
      insertion_point,
      start,
      end,
      allocator,
      errors,
      options
    );

    return;
  }

  if (!options || !options->warnings) { return; }

  MISSING_REQUIRED_CLOSING_TAG_ERROR_T* error =
    missing_required_closing_tag_error_init(open_tag->tag_name, insertion_point, start, end, allocator);
  if (!error) { return; }

  append_missing_required_closing_tag_warning(
    error->base.message,
    open_tag->tag_name->value,
    open_tag->base.location,
    options->warnings,
    allocator
  );

  error_free(&error->base, allocator);
}

static void parser_build_elements_in_range(
  hb_array_T* nodes,
  const hb_array_T* close_tag_indices,
  size_t from,
  size_t to,
  hb_string_T parent_tag_name,
  hb_array_T* result,
  hb_array_T* errors,
  const parser_options_T* options,
  hb_allocator_T* allocator
);

static void parser_build_elements_in_range(
  hb_array_T* nodes,
  const hb_array_T* close_tag_indices,
  size_t from,
  size_t to,
  hb_string_T parent_tag_name,
  hb_array_T* result,
  hb_array_T* errors,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  bool strict = options ? options->strict : false;

  for (size_t index = from; index < to; index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, index);
    if (node == NULL) { continue; }

    if (parser_options_past_deadline(options)) {
      hb_array_pointer_append(result, node);
      continue;
    }

    if (node->type == AST_HTML_OPEN_TAG_NODE) {
      AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) node;
      hb_string_T tag_name = open_tag->tag_name->value;

      size_t close_index = find_matching_close_tag(nodes, close_tag_indices, index, to, tag_name, options);

      if (close_index == (size_t) -1) {
        size_t implicit_close_index = find_implicit_close_index(nodes, close_tag_indices, index, to, tag_name, options);

        if (implicit_close_index != (size_t) -1) {
          hb_array_T* processed_body = hb_array_pointer_new(implicit_close_index - index - 1, allocator);
          parser_build_elements_in_range(
            nodes,
            close_tag_indices,
            index + 1,
            implicit_close_index,
            tag_name,
            processed_body,
            errors,
            options,
            allocator
          );

          position_T end_position = open_tag->base.location.end;

          if (hb_array_size(processed_body) > 0) {
            AST_NODE_T* last_body_node =
              (AST_NODE_T*) hb_array_pointer_get(processed_body, hb_array_size(processed_body) - 1);
            if (last_body_node != NULL) { end_position = last_body_node->location.end; }
          }

          hb_array_T* element_errors = NULL;

          if (requires_end_tag_at(nodes, implicit_close_index, to, tag_name, parent_tag_name)) {
            report_missing_required_closing_tag(open_tag, end_position, &element_errors, options, allocator);
          } else if (strict) {
            append_omitted_closing_tag_error(
              open_tag->tag_name,
              end_position,
              open_tag->base.location.start,
              open_tag->base.location.end,
              allocator,
              &element_errors,
              options
            );
          }

          AST_HTML_OMITTED_CLOSE_TAG_NODE_T* omitted_close_tag = ast_html_omitted_close_tag_node_init(
            token_copy(open_tag->tag_name, allocator),
            end_position,
            end_position,
            NULL,
            allocator
          );

          AST_HTML_ELEMENT_NODE_T* element = ast_html_element_node_init(
            (AST_NODE_T*) open_tag,
            token_copy(open_tag->tag_name, allocator),
            processed_body,
            (AST_NODE_T*) omitted_close_tag,
            false,
            hb_string("HTML"),
            open_tag->base.location.start,
            end_position,
            element_errors,
            allocator
          );

          hb_array_pointer_append(result, element);

          index = implicit_close_index - 1;
        } else {
          if (hb_array_size(open_tag->base.errors) == 0) {
            append_missing_closing_tag_error(
              open_tag->tag_name,
              open_tag->base.location.start,
              open_tag->base.location.end,
              allocator,
              &open_tag->base.errors,
              options
            );
          }

          hb_array_pointer_append(result, node);
        }
      } else {
        AST_HTML_CLOSE_TAG_NODE_T* close_tag = (AST_HTML_CLOSE_TAG_NODE_T*) hb_array_pointer_get(nodes, close_index);

        hb_array_T* processed_body = hb_array_pointer_new(close_index - index - 1, allocator);
        parser_build_elements_in_range(
          nodes,
          close_tag_indices,
          index + 1,
          close_index,
          tag_name,
          processed_body,
          errors,
          options,
          allocator
        );

        hb_array_T* element_errors = NULL;

        AST_HTML_ELEMENT_NODE_T* element = ast_html_element_node_init(
          (AST_NODE_T*) open_tag,
          token_copy(open_tag->tag_name, allocator),
          processed_body,
          (AST_NODE_T*) close_tag,
          false,
          hb_string("HTML"),
          open_tag->base.location.start,
          close_tag->base.location.end,
          element_errors,
          allocator
        );

        hb_array_pointer_append(result, element);

        index = close_index;
      }
    } else if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      AST_HTML_CLOSE_TAG_NODE_T* close_tag = (AST_HTML_CLOSE_TAG_NODE_T*) node;

      if (!is_void_element(close_tag->tag_name->value)) {
        if (hb_array_size(close_tag->base.errors) == 0) {
          append_missing_opening_tag_error(
            close_tag->tag_name,
            close_tag->base.location.start,
            close_tag->base.location.end,
            allocator,
            &close_tag->base.errors,
            options
          );
        }
      }

      hb_array_pointer_append(result, node);
    } else {
      hb_array_pointer_append(result, node);
    }
  }
}

static AST_DOCUMENT_NODE_T* parser_parse_document(parser_T* parser) {
  hb_array_T* children = hb_array_pointer_new(8, parser->allocator);
  hb_array_T* errors = NULL;
  position_T start = parser->current_token->location.start;

  parser_parse_in_data_state(parser, children, &errors);

  token_T* eof = parser_consume_expected(parser, TOKEN_EOF, &errors);

  AST_DOCUMENT_NODE_T* document_node =
    ast_document_node_init(children, NULL, HERB_PRISM_NODE_EMPTY, start, eof->location.end, errors, parser->allocator);

  token_release(eof, parser->lexer);

  return document_node;
}

AST_DOCUMENT_NODE_T* herb_parser_parse(parser_T* parser) {
  return parser_parse_document(parser);
}

static void parser_handle_whitespace(parser_T* parser, token_T* whitespace_token, hb_array_T* children) {
  if (parser->options.track_whitespace) {
    hb_array_T* errors = NULL;
    AST_WHITESPACE_NODE_T* whitespace_node = ast_whitespace_node_init(
      whitespace_token,
      whitespace_token->location.start,
      whitespace_token->location.end,
      errors,
      parser->allocator
    );
    hb_array_pointer_append(children, whitespace_node);

    return;
  }

  token_release(whitespace_token, parser->lexer);
}

static void parser_consume_whitespace(parser_T* parser, hb_array_T* children) {
  while (token_is_any_of(parser, TOKEN_WHITESPACE, TOKEN_NEWLINE)) {
    token_T* whitespace = parser_advance(parser);

    if (parser->options.track_whitespace && children != NULL) {
      parser_handle_whitespace(parser, whitespace, children);
    } else {
      token_release(whitespace, parser->lexer);
    }
  }
}

void herb_parser_deinit(parser_T* parser) {
  if (parser == NULL) { return; }

  if (parser->current_token != NULL) { token_free(parser->current_token, parser->allocator); }

  if (parser->open_tags_stack != NULL) {
    for (size_t i = 0; i < hb_array_size(parser->open_tags_stack); i++) {
      token_T* token = hb_array_pointer_get(parser->open_tags_stack, i);
      if (token != NULL) { token_free(token, parser->allocator); }
    }

    hb_array_free(&parser->open_tags_stack);
  }
}

static bool needs_element_building(hb_array_T* nodes) {
  for (size_t index = 0; index < hb_array_size(nodes); index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, index);

    if (node == NULL || node->type == AST_HTML_OPEN_TAG_NODE || node->type == AST_HTML_CLOSE_TAG_NODE) { return true; }
  }

  return false;
}

void match_tags_in_node_array(
  hb_array_T* nodes,
  hb_string_T parent_tag_name,
  hb_array_T* errors,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (nodes == NULL || hb_array_size(nodes) == 0) { return; }

  if (needs_element_building(nodes) || parser_options_past_deadline(options)) {
    hb_array_T close_tag_indices;
    hb_array_init(&close_tag_indices, sizeof(size_t), hb_array_size(nodes), allocator);
    bool collected_all_indices = collect_close_tag_indices(nodes, &close_tag_indices, options, allocator);

    hb_array_T* processed = hb_array_pointer_new(hb_array_size(nodes), allocator);
    parser_build_elements_in_range(
      nodes,
      collected_all_indices ? &close_tag_indices : NULL,
      0,
      hb_array_size(nodes),
      parent_tag_name,
      processed,
      errors,
      options,
      allocator
    );

    hb_array_deinit(&close_tag_indices);

    nodes->size = 0;

    for (size_t i = 0; i < hb_array_size(processed); i++) {
      hb_array_pointer_append(nodes, hb_array_pointer_get(processed, i));
    }

    hb_array_free(&processed);
  }

  match_tags_context_T context = { .errors = errors, .options = options, .allocator = allocator };

  for (size_t i = 0; i < hb_array_size(nodes); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, i);
    if (node == NULL) { continue; }

    herb_visit_node(node, match_tags_visitor, &context);
  }
}

void herb_parser_match_html_tags_post_analyze(
  AST_DOCUMENT_NODE_T* document,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (document == NULL) { return; }

  match_tags_in_node_array(document->children, HB_STRING_EMPTY, document->base.errors, options, allocator);

  if (options && options->action_view_helpers) {
    for (size_t i = 0; i < hb_array_size(document->children); i++) {
      AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(document->children, i);
      herb_visit_node(node, wrap_javascript_tag_body_visitor, allocator);
    }
  }
}
