#include "../include/lexer/token.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/location/position.h"
#include "../include/location/range.h"
#include "../include/util/utf8.h"
#include "../include/util/util.h"

#include <stdarg.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void record_erb_token(lexer_T* lexer, const token_T* token) {
  lexer_erb_tokens_T* erb_tokens = lexer->erb_tokens;

  if (token->type == TOKEN_EOF) {
    if (token->range.from >= lexer->source.length) { erb_tokens->complete = true; }
    return;
  }

  if (token->type != TOKEN_ERB_START && token->type != TOKEN_ERB_CONTENT && token->type != TOKEN_ERB_END) { return; }
  if (token->value.length > token->range.to) { return; }

  uint32_t from = token->range.to - token->value.length;

  if (from < erb_tokens->recorded_until) { return; }

  token_T recorded = *token;
  recorded.range.from = from;

  hb_array_append(&erb_tokens->tokens, &recorded);
  erb_tokens->recorded_until = recorded.range.to;
}

static token_T* token_acquire(lexer_T* lexer) {
  lexer_token_pool_T* pool = lexer->token_pool;

  if (pool && pool->size > 0) { return pool->tokens[--pool->size]; }

  return hb_allocator_alloc(lexer->allocator, sizeof(token_T));
}

token_T* token_init(hb_string_T value, const token_type_T type, lexer_T* lexer) {
  token_T* token = token_acquire(lexer);

  if (!token) { return NULL; }

  if (type == TOKEN_NEWLINE) {
    lexer->current_line++;
    lexer->current_column = 0;
  }

  token->value = value;
  token->owns_value = false;

  token->type = type;
  token->range = (range_T) { .from = lexer->previous_position, .to = lexer->current_position };

  location_from(
    &token->location,
    lexer->previous_line,
    lexer->previous_column,
    lexer->current_line,
    lexer->current_column
  );

  if (lexer->erb_tokens) { record_erb_token(lexer, token); }

  lexer->previous_line = lexer->current_line;
  lexer->previous_column = lexer->current_column;
  lexer->previous_position = lexer->current_position;

  return token;
}

hb_string_T token_type_to_string(const token_type_T type) {
  switch (type) {
    case TOKEN_WHITESPACE: return hb_string("TOKEN_WHITESPACE");
    case TOKEN_NBSP: return hb_string("TOKEN_NBSP");
    case TOKEN_NEWLINE: return hb_string("TOKEN_NEWLINE");
    case TOKEN_IDENTIFIER: return hb_string("TOKEN_IDENTIFIER");
    case TOKEN_HTML_DOCTYPE: return hb_string("TOKEN_HTML_DOCTYPE");
    case TOKEN_XML_DECLARATION: return hb_string("TOKEN_XML_DECLARATION");
    case TOKEN_XML_DECLARATION_END: return hb_string("TOKEN_XML_DECLARATION_END");
    case TOKEN_XML_PROCESSING_INSTRUCTION_START: return hb_string("TOKEN_XML_PROCESSING_INSTRUCTION_START");
    case TOKEN_CDATA_START: return hb_string("TOKEN_CDATA_START");
    case TOKEN_CDATA_END: return hb_string("TOKEN_CDATA_END");
    case TOKEN_HTML_TAG_START: return hb_string("TOKEN_HTML_TAG_START");
    case TOKEN_HTML_TAG_END: return hb_string("TOKEN_HTML_TAG_END");
    case TOKEN_HTML_TAG_START_CLOSE: return hb_string("TOKEN_HTML_TAG_START_CLOSE");
    case TOKEN_HTML_TAG_SELF_CLOSE: return hb_string("TOKEN_HTML_TAG_SELF_CLOSE");
    case TOKEN_HTML_COMMENT_START: return hb_string("TOKEN_HTML_COMMENT_START");
    case TOKEN_HTML_COMMENT_END: return hb_string("TOKEN_HTML_COMMENT_END");
    case TOKEN_HTML_COMMENT_INVALID_END: return hb_string("TOKEN_HTML_COMMENT_INVALID_END");
    case TOKEN_EQUALS: return hb_string("TOKEN_EQUALS");
    case TOKEN_QUOTE: return hb_string("TOKEN_QUOTE");
    case TOKEN_BACKTICK: return hb_string("TOKEN_BACKTICK");
    case TOKEN_BACKSLASH: return hb_string("TOKEN_BACKSLASH");
    case TOKEN_DASH: return hb_string("TOKEN_DASH");
    case TOKEN_UNDERSCORE: return hb_string("TOKEN_UNDERSCORE");
    case TOKEN_EXCLAMATION: return hb_string("TOKEN_EXCLAMATION");
    case TOKEN_SLASH: return hb_string("TOKEN_SLASH");
    case TOKEN_SEMICOLON: return hb_string("TOKEN_SEMICOLON");
    case TOKEN_COLON: return hb_string("TOKEN_COLON");
    case TOKEN_AT: return hb_string("TOKEN_AT");
    case TOKEN_LT: return hb_string("TOKEN_LT");
    case TOKEN_PERCENT: return hb_string("TOKEN_PERCENT");
    case TOKEN_AMPERSAND: return hb_string("TOKEN_AMPERSAND");
    case TOKEN_ERB_START: return hb_string("TOKEN_ERB_START");
    case TOKEN_ERB_CONTENT: return hb_string("TOKEN_ERB_CONTENT");
    case TOKEN_ERB_END: return hb_string("TOKEN_ERB_END");
    case TOKEN_CHARACTER: return hb_string("TOKEN_CHARACTER");
    case TOKEN_ERROR: return hb_string("TOKEN_ERROR");
    case TOKEN_EOF: return hb_string("TOKEN_EOF");
  }
}

hb_string_T token_type_to_friendly_string(const token_type_T type) {
  switch (type) {
    case TOKEN_WHITESPACE: return hb_string("whitespace");
    case TOKEN_NBSP: return hb_string("non-breaking space");
    case TOKEN_NEWLINE: return hb_string("a newline");
    case TOKEN_IDENTIFIER: return hb_string("an identifier");
    case TOKEN_HTML_DOCTYPE: return hb_string("`<!DOCTYPE`");
    case TOKEN_XML_DECLARATION: return hb_string("`<?xml`");
    case TOKEN_XML_DECLARATION_END: return hb_string("`?>`");
    case TOKEN_XML_PROCESSING_INSTRUCTION_START: return hb_string("`<?`");
    case TOKEN_CDATA_START: return hb_string("`<![CDATA[`");
    case TOKEN_CDATA_END: return hb_string("`]]>`");
    case TOKEN_HTML_TAG_START: return hb_string("`<`");
    case TOKEN_HTML_TAG_END: return hb_string("`>`");
    case TOKEN_HTML_TAG_START_CLOSE: return hb_string("`</`");
    case TOKEN_HTML_TAG_SELF_CLOSE: return hb_string("`/>`");
    case TOKEN_HTML_COMMENT_START: return hb_string("`<!--`");
    case TOKEN_HTML_COMMENT_END: return hb_string("`-->`");
    case TOKEN_HTML_COMMENT_INVALID_END: return hb_string("`--!>`");
    case TOKEN_EQUALS: return hb_string("`=`");
    case TOKEN_QUOTE: return hb_string("a quote");
    case TOKEN_BACKTICK: return hb_string("a backtick");
    case TOKEN_BACKSLASH: return hb_string("`\\`");
    case TOKEN_DASH: return hb_string("`-`");
    case TOKEN_UNDERSCORE: return hb_string("`_`");
    case TOKEN_EXCLAMATION: return hb_string("`!`");
    case TOKEN_SLASH: return hb_string("`/`");
    case TOKEN_SEMICOLON: return hb_string("`;`");
    case TOKEN_COLON: return hb_string("`:`");
    case TOKEN_AT: return hb_string("`@`");
    case TOKEN_LT: return hb_string("`<`");
    case TOKEN_PERCENT: return hb_string("`%`");
    case TOKEN_AMPERSAND: return hb_string("`&`");
    case TOKEN_ERB_START: return hb_string("`<%`");
    case TOKEN_ERB_CONTENT: return hb_string("ERB content");
    case TOKEN_ERB_END: return hb_string("`%>`");
    case TOKEN_CHARACTER: return hb_string("a character");
    case TOKEN_ERROR: return hb_string("an error token");
    case TOKEN_EOF: return hb_string("end of file");
  }
}

char* token_types_to_friendly_string_valist(hb_allocator_T* allocator, token_type_T first_token, va_list arguments) {
  if ((int) first_token == TOKEN_SENTINEL) { return hb_allocator_strdup(allocator, ""); }

  size_t count = 0;
  hb_string_T names[32];
  token_type_T current = first_token;

  while ((int) current != TOKEN_SENTINEL && count < 32) {
    names[count++] = token_type_to_friendly_string(current);
    current = va_arg(arguments, token_type_T);
  }

  hb_buffer_T buffer;
  hb_buffer_init(&buffer, 128, allocator);

  for (size_t i = 0; i < count; i++) {
    hb_buffer_append_string(&buffer, names[i]);

    if (i < count - 1) {
      if (count > 2) { hb_buffer_append(&buffer, ", "); }
      if (i == count - 2) { hb_buffer_append(&buffer, count == 2 ? " or " : "or "); }
    }
  }

  return hb_buffer_value(&buffer);
}

char* token_types_to_friendly_string_va(hb_allocator_T* allocator, token_type_T first_token, ...) {
  va_list arguments;
  va_start(arguments, first_token);
  char* result = token_types_to_friendly_string_valist(allocator, first_token, arguments);
  va_end(arguments);
  return result;
}

hb_string_T token_to_string(hb_allocator_T* allocator, const token_T* token) {
  const bool is_eof = token->type == TOKEN_EOF;

  hb_string_T type = token_type_to_string(token->type);
  hb_string_T value = is_eof ? hb_string("<EOF>") : escape_newlines(allocator, token_value(token));

  char position[128];
  snprintf(
    position,
    sizeof(position),
    "range=[%u, %u] start=(%u:%u) end=(%u:%u)",
    token->range.from,
    token->range.to,
    token->location.start.line,
    token->location.start.column,
    token->location.end.line,
    token->location.end.column
  );

  hb_buffer_T buffer;
  hb_buffer_init(&buffer, type.length + value.length + sizeof(position), allocator);

  hb_buffer_append(&buffer, "#<Herb::Token type=\"");
  hb_buffer_append_string(&buffer, type);
  hb_buffer_append(&buffer, "\" value=\"");
  hb_buffer_append_string(&buffer, value);
  hb_buffer_append(&buffer, "\" ");
  hb_buffer_append(&buffer, position);
  hb_buffer_append(&buffer, ">");

  if (!is_eof) { hb_allocator_dealloc(allocator, value.data); }

  return hb_string(hb_buffer_value(&buffer));
}

hb_string_T token_value(const token_T* token) {
  return token->value;
}

int token_type(const token_T* token) {
  return token->type;
}

token_T* token_copy(token_T* token, hb_allocator_T* allocator) {
  if (!token) { return NULL; }

  token_T* new_token = hb_allocator_alloc(allocator, sizeof(token_T));

  if (!new_token) { return NULL; }

  new_token->value = token->owns_value ? hb_string_copy(token->value, allocator) : token->value;
  new_token->owns_value = token->owns_value && !hb_string_is_empty(new_token->value);

  new_token->type = token->type;
  new_token->range = token->range;
  new_token->location = token->location;

  return new_token;
}

static position_T token_position_after(position_T position, hb_string_T value, uint32_t offset) {
  uint32_t index = 0;

  while (index < offset && index < value.length) {
    if (value.data[index] == '\r' && index + 1 < value.length && value.data[index + 1] == '\n') {
      position.column++;
      index++;

      continue;
    }

    if (is_newline(value.data[index])) {
      position.line++;
      position.column = 0;
      index++;

      continue;
    }

    position.column++;
    index += utf8_sequence_length(hb_string_slice(value, index));
  }

  return position;
}

static token_T* token_from_slice(
  const token_T* token,
  hb_string_T value,
  uint32_t offset,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  token_T* slice = hb_allocator_alloc(allocator, sizeof(token_T));

  if (!slice) { return NULL; }

  slice->value = token->owns_value ? hb_string_copy(value, allocator) : value;
  slice->owns_value = token->owns_value && !hb_string_is_empty(slice->value);

  slice->type = token->type;
  slice->range = (range_T) { .from = token->range.from + offset, .to = token->range.from + offset + value.length };

  location_from_positions(&slice->location, start, end);

  return slice;
}

bool token_split(
  const token_T* token,
  const uint32_t offset,
  hb_allocator_T* allocator,
  token_T** head,
  token_T** tail
) {
  if (!token || !head || !tail) { return false; }
  if (offset == 0 || offset >= token->value.length) { return false; }
  if (utf8_is_valid_continuation_byte((unsigned char) token->value.data[offset])) { return false; }

  const position_T split = token_position_after(token->location.start, token->value, offset);

  token_T* head_token =
    token_from_slice(token, hb_string_range(token->value, 0, offset), 0, token->location.start, split, allocator);

  if (!head_token) { return false; }

  token_T* tail_token =
    token_from_slice(token, hb_string_slice(token->value, offset), offset, split, token->location.end, allocator);

  if (!tail_token) {
    token_free(head_token, allocator);

    return false;
  }

  *head = head_token;
  *tail = tail_token;

  return true;
}

void token_rebase(token_T* token, const char* from, const char* to, size_t length) {
  if (token == NULL || token->value.data == NULL) { return; }
  if (token->value.data < from || token->value.data >= from + length) { return; }

  token->value.data = (char*) to + (token->value.data - from);
}

bool token_value_empty(const token_T* token) {
  return token == NULL || hb_string_is_empty(token->value);
}

bool token_is_escaped_erb_tag_opening(const token_T* token) {
  if (token_value_empty(token)) { return false; }

  return hb_string_starts_with(token->value, hb_string("<%%"));
}

void token_free(token_T* token, hb_allocator_T* allocator) {
  if (!token) { return; }

  if (token->owns_value) { hb_allocator_dealloc(allocator, (void*) token->value.data); }

  hb_allocator_dealloc(allocator, token);
}

void token_release(token_T* token, lexer_T* lexer) {
  if (!token) { return; }

  lexer_token_pool_T* pool = lexer->token_pool;

  if (!pool || pool->size == LEXER_TOKEN_POOL_CAPACITY || token->owns_value) {
    token_free(token, lexer->allocator);

    return;
  }

  pool->tokens[pool->size++] = token;
}

void token_pool_free(lexer_token_pool_T* pool, hb_allocator_T* allocator) {
  if (!pool) { return; }

  while (pool->size > 0) {
    token_free(pool->tokens[--pool->size], allocator);
  }
}
