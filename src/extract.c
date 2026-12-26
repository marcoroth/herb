#include "include/herb.h"
#include "include/lexer/lexer.h"
#include "include/lexer/token.h"
#include "include/lib/hb_allocator.h"
#include "include/lib/hb_array.h"
#include "include/lib/hb_buffer.h"
#include "include/lib/hb_string.h"
#include "include/lib/string.h"
#include "include/prism/prism_helpers.h"
#include "include/util/source_length.h"
#include "include/util/util.h"

#include <assert.h>
#include <ctype.h>
#include <stdlib.h>
#include <string.h>

const herb_extract_ruby_options_T HERB_EXTRACT_RUBY_DEFAULT_OPTIONS = { .semicolons = true,
                                                                        .comments = false,
                                                                        .preserve_positions = true,
                                                                        .custom_tags = false,
                                                                        .close_trailing_comments = false,
                                                                        .erb_openers = NULL,
                                                                        .erb_opener_count = 0 };

static bool ruby_comment_starts_line(hb_string_T source, uint32_t tag_start) {
  for (uint32_t position = tag_start; position > 0; position--) {
    unsigned char character = (unsigned char) source.data[position - 1];

    if (is_newline(character)) { return true; }
    if (!isspace(character)) { return false; }
  }

  return true;
}

static bool ruby_comment_ends_line_after(hb_string_T source, const token_T* closing) {
  if (!closing || closing->type != TOKEN_ERB_END) { return false; }

  for (size_t position = closing->range.to; position < source.length; position++) {
    unsigned char character = (unsigned char) source.data[position];

    if (is_newline(character)) { return true; }
    if (!isspace(character)) { return false; }
  }

  return true;
}

static bool ruby_comment_ends_line(const lexer_T* lexer) {
  lexer_T lookahead = *lexer;
  token_T* closing = lexer_next_token(&lookahead);
  bool ends_line = ruby_comment_ends_line_after(lookahead.source, closing);
  token_free(closing, lookahead.allocator);

  return ends_line;
}

static bool ruby_comment_on_own_line(
  hb_string_T source,
  const lexer_T* lexer,
  const token_T* closing,
  uint32_t tag_start
) {
  if (!ruby_comment_starts_line(source, tag_start)) { return false; }

  return lexer ? ruby_comment_ends_line(lexer) : ruby_comment_ends_line_after(source, closing);
}

typedef struct {
  herb_extract_ruby_options_T options;
  hb_buffer_T* output;
  bool skip_erb_content;
  bool is_comment_tag;
  bool is_erb_comment_tag;
  bool need_newline;
  bool keep_comment_tags;
  bool tag_allows_comment;
  hb_array_T* tag_ranges;
  uint32_t tag_start;
  size_t trailing_comment_start;
  size_t trailing_comment_end;
} extract_ruby_state_T;

static void record_trailing_comment(extract_ruby_state_T* state, hb_string_T code, size_t code_offset) {
  size_t comment_start = 0;

  if (!state->options.close_trailing_comments) { return; }
  if (!herb_prism_trailing_comment_start(code, &comment_start)) { return; }

  state->trailing_comment_start = code_offset + comment_start;
  state->trailing_comment_end = code_offset + code.length;
}

static void close_trailing_comment(extract_ruby_state_T* state) {
  size_t end = state->trailing_comment_end;

  if (end == 0) { return; }

  state->trailing_comment_end = 0;

  if (memchr(state->output->value + end, '\n', state->output->length - end) != NULL) { return; }

  memset(state->output->value + state->trailing_comment_start, ' ', end - state->trailing_comment_start);
}

static void extract_ruby_data(extract_ruby_state_T* state, const char* data, uint32_t from, uint32_t to) {
  uint32_t run_start = from;

  for (uint32_t position = from; position < to; position++) {
    if (!is_newline(data[position])) { continue; }

    if (state->options.preserve_positions) { hb_buffer_append_whitespace(state->output, position - run_start); }

    hb_buffer_append_char(state->output, data[position]);
    state->need_newline = false;
    run_start = position + 1;
  }

  if (state->options.preserve_positions) { hb_buffer_append_whitespace(state->output, to - run_start); }
}

static void extract_ruby_token(
  extract_ruby_state_T* state,
  const token_T* token,
  const token_T* next,
  hb_string_T source,
  const lexer_T* lexer
) {
  switch (token->type) {
    case TOKEN_NEWLINE: {
      hb_buffer_append_string(state->output, token->value);
      state->need_newline = false;
      break;
    }

    case TOKEN_ERB_START: {
      state->tag_start = token->range.from;
      close_trailing_comment(state);

      state->is_erb_comment_tag = hb_string_equals(token->value, hb_string("<%#"));
      state->tag_allows_comment =
        hb_string_equals(token->value, hb_string("<%")) || hb_string_equals(token->value, hb_string("<%-"));

      if (state->is_erb_comment_tag) {
        if (state->options.comments) {
          state->skip_erb_content = false;
          state->is_comment_tag = false;

          if (state->options.preserve_positions) {
            bool is_multiline = false;

            if (next && next->type == TOKEN_ERB_CONTENT && !hb_string_is_null(next->value)
                && memchr(next->value.data, '\n', next->value.length) != NULL) {
              is_multiline = true;
            }

            if (is_multiline) {
              hb_buffer_append_char(state->output, '#');
              hb_buffer_append_whitespace(state->output, 2);
            } else {
              hb_buffer_append_whitespace(state->output, 2);
              hb_buffer_append_char(state->output, '#');
            }
          } else {
            if (state->need_newline) { hb_buffer_append_char(state->output, '\n'); }
            hb_buffer_append_char(state->output, '#');
            state->need_newline = true;
          }
        } else {
          state->skip_erb_content = true;
          state->is_comment_tag = true;
          if (state->options.preserve_positions) {
            hb_buffer_append_whitespace(state->output, range_length(token->range));
          }
        }
      } else if (hb_string_equals(token->value, hb_string("<%%")) || hb_string_equals(token->value, hb_string("<%%="))
                 || (erb_opening_is_custom(token->value) && !state->options.custom_tags)) {
        state->skip_erb_content = true;
        state->is_comment_tag = false;
        if (state->options.preserve_positions) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        }
      } else {
        state->skip_erb_content = false;
        state->is_comment_tag = false;

        if (state->options.preserve_positions) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        } else if (state->need_newline) {
          hb_buffer_append_char(state->output, '\n');
          state->need_newline = false;
        }
      }

      break;
    }

    case TOKEN_ERB_CONTENT: {
      if (state->skip_erb_content == false) {
        bool is_inline_comment = false;

        if (!state->options.comments && state->options.preserve_positions && !state->is_comment_tag
            && !hb_string_is_empty(token->value)) {
          hb_string_T trimmed = hb_string_trim_start(token->value);

          if (!hb_string_is_empty(trimmed) && trimmed.data[0] == '#'
              && token->location.start.line == token->location.end.line) {
            state->is_comment_tag = true;
            is_inline_comment = !ruby_comment_on_own_line(source, lexer, next, state->tag_start)
                             && !(state->keep_comment_tags && state->tag_allows_comment);
          }
        }

        if (is_inline_comment) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        } else if (state->is_erb_comment_tag && !hb_string_is_null(token->value)) {
          const char* content = token->value.data;
          size_t content_remaining = token->value.length;

          while (content_remaining > 0) {
            if (*content == '\n') {
              hb_buffer_append_char(state->output, '\n');
              content++;
              content_remaining--;

              if (content_remaining > 0 && state->options.preserve_positions && *content == ' ') {
                content++;
                content_remaining--;
              }

              hb_buffer_append_char(state->output, '#');
            } else {
              hb_buffer_append_char(state->output, *content);
              content++;
              content_remaining--;
            }
          }

          if (!state->options.preserve_positions) { state->need_newline = true; }
        } else {
          record_trailing_comment(state, token->value, state->output->length);
          hb_buffer_append_string(state->output, token->value);

          if (!state->options.preserve_positions) { state->need_newline = true; }
        }
      } else {
        if (state->is_erb_comment_tag && state->options.preserve_positions && !hb_string_is_null(token->value)) {
          const char* content = token->value.data;
          size_t content_remaining = token->value.length;

          while (content_remaining > 0) {
            if (*content == '\n') {
              hb_buffer_append_char(state->output, '\n');
            } else {
              hb_buffer_append_char(state->output, ' ');
            }

            content++;
            content_remaining--;
          }
        } else if (state->options.preserve_positions) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        }
      }

      break;
    }

    case TOKEN_ERB_END: {
      if (state->tag_ranges) {
        herb_extract_tag_range_T tag_range = { .from = state->tag_start, .to = token->range.from };
        hb_array_push(state->tag_ranges, &tag_range);
      }

      bool was_comment = state->is_comment_tag;
      bool was_erb_comment = state->is_erb_comment_tag;
      state->skip_erb_content = false;
      state->is_comment_tag = false;
      state->is_erb_comment_tag = false;

      if (state->options.preserve_positions) {
        if (was_comment) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        } else if (was_erb_comment && state->options.comments) {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        } else if (state->options.semicolons) {
          size_t length = range_length(token->range);

          if (length >= 2) { hb_buffer_append_char(state->output, ' '); }
          if (length >= 1) { hb_buffer_append_char(state->output, ';'); }
          if (length >= 2) { hb_buffer_append_whitespace(state->output, length - 2); }
        } else {
          hb_buffer_append_whitespace(state->output, range_length(token->range));
        }
      }

      break;
    }

    default: {
      if (state->options.preserve_positions) { hb_buffer_append_whitespace(state->output, range_length(token->range)); }
    }
  }
}

static bool extract_ruby_to_buffer(
  const char* source,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  bool keep_comment_tags,
  hb_array_T* tag_ranges,
  hb_allocator_T* allocator
) {
  if (!source) { source = ""; }
  if (!herb_source_length_supported(strlen(source))) { return false; }

  extract_ruby_state_T state = {
    .options = options ? *options : HERB_EXTRACT_RUBY_DEFAULT_OPTIONS,
    .output = output,
    .skip_erb_content = false,
    .is_comment_tag = false,
    .is_erb_comment_tag = false,
    .need_newline = false,
    .keep_comment_tags = keep_comment_tags,
    .tag_allows_comment = false,
    .tag_ranges = tag_ranges,
    .trailing_comment_start = 0,
    .trailing_comment_end = 0,
  };

  parser_options_T lex_options = HERB_DEFAULT_PARSER_OPTIONS;
  lex_options.erb_openers = state.options.erb_openers;
  lex_options.erb_opener_count = state.options.erb_opener_count;

  lexer_token_pool_T token_pool = { 0 };
  lexer_T lexer = { 0 };
  lexer_init(&lexer, source, allocator);
  lexer_apply_erb_openers(&lexer, &lex_options);
  lexer.token_pool = &token_pool;

  const char* data = lexer.source.data;
  uint32_t length = (uint32_t) lexer.source.length;
  token_T* pending = NULL;

  while (true) {
    if (!pending && lexer.state == STATE_DATA) {
      uint32_t position = lexer.current_position;

      while (position < length && !(data[position] == '<' && data[position + 1] == '%')) {
        position++;
      }

      extract_ruby_data(&state, data, lexer.current_position, position);
      lexer_skip_data_to(&lexer, position);
    }

    token_T* token = pending ? pending : lexer_next_token(&lexer);
    pending = NULL;

    if (token->type == TOKEN_EOF) {
      token_release(token, &lexer);
      break;
    }

    if (token->type == TOKEN_ERB_START) { pending = lexer_next_token(&lexer); }

    extract_ruby_token(&state, token, pending, lexer.source, &lexer);
    token_release(token, &lexer);
  }

  token_pool_free(&token_pool, allocator);

  return true;
}

static bool extract_ruby_from_erb_tokens(
  const char* source,
  const hb_array_T* erb_tokens,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  bool keep_comment_tags,
  hb_array_T* tag_ranges
) {
  if (source && !herb_source_length_supported(strlen(source))) { return false; }

  extract_ruby_state_T state = {
    .options = options ? *options : HERB_EXTRACT_RUBY_DEFAULT_OPTIONS,
    .output = output,
    .skip_erb_content = false,
    .is_comment_tag = false,
    .is_erb_comment_tag = false,
    .need_newline = false,
    .keep_comment_tags = keep_comment_tags,
    .tag_allows_comment = false,
    .tag_ranges = tag_ranges,
  };

  hb_string_T source_string = source ? hb_string(source) : HB_STRING_EMPTY;
  size_t token_count = hb_array_size(erb_tokens);
  uint32_t cursor = 0;

  for (size_t index = 0; index < token_count; index++) {
    const token_T* token = hb_array_get(erb_tokens, index);
    const token_T* next = index + 1 < token_count ? hb_array_get(erb_tokens, index + 1) : NULL;

    if (token->range.from > cursor) { extract_ruby_data(&state, source_string.data, cursor, token->range.from); }

    extract_ruby_token(&state, token, next, source_string, NULL);
    cursor = token->range.to;
  }

  if (source_string.length > cursor) { extract_ruby_data(&state, source_string.data, cursor, source_string.length); }

  return true;
}

bool herb_extract_ruby_from_erb_tokens(
  const char* source,
  const hb_array_T* erb_tokens,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options
) {
  return extract_ruby_from_erb_tokens(source, erb_tokens, output, options, false, NULL);
}

bool herb_extract_ruby_to_buffer_with_options(
  const char* source,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  hb_allocator_T* allocator
) {
  return extract_ruby_to_buffer(source, output, options, false, NULL, allocator);
}

bool herb_extract_ruby_for_prism_program(
  const char* source,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  hb_array_T* tag_ranges,
  hb_allocator_T* allocator
) {
  return extract_ruby_to_buffer(source, output, options, true, tag_ranges, allocator);
}

bool herb_extract_ruby_to_buffer(const char* source, hb_buffer_T* output, hb_allocator_T* allocator) {
  return herb_extract_ruby_to_buffer_with_options(source, output, NULL, allocator);
}

bool herb_extract_html_to_buffer(const char* source, hb_buffer_T* output, hb_allocator_T* allocator) {
  if (source && !herb_source_length_supported(strlen(source))) { return false; }

  hb_array_T* tokens = herb_lex(source, allocator);

  for (size_t i = 0; i < hb_array_size(tokens); i++) {
    const token_T* token = hb_array_pointer_get(tokens, i);

    switch (token->type) {
      case TOKEN_ERB_START:
      case TOKEN_ERB_CONTENT:
      case TOKEN_ERB_END: hb_buffer_append_whitespace(output, range_length(token->range)); break;
      default: hb_buffer_append_string(output, token->value);
    }
  }

  herb_free_tokens(&tokens, allocator);

  return true;
}

char* herb_extract_ruby_with_semicolons_and_openers(
  const char* source,
  const hb_string_T* erb_openers,
  size_t erb_opener_count,
  hb_allocator_T* allocator
) {
  if (!source) { return NULL; }

  size_t length = strlen(source);
  if (!herb_source_length_supported(length)) { return NULL; }

  hb_buffer_T output;
  hb_buffer_init(&output, length, allocator);

  herb_extract_ruby_options_T extract_options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  extract_options.erb_openers = erb_openers;
  extract_options.erb_opener_count = erb_opener_count;

  herb_extract_ruby_to_buffer_with_options(source, &output, &extract_options, allocator);

  return output.value;
}

char* herb_extract_ruby_with_semicolons(const char* source, hb_allocator_T* allocator) {
  return herb_extract_ruby_with_semicolons_and_openers(source, NULL, 0, allocator);
}

char* herb_extract(const char* source, const herb_extract_language_T language, hb_allocator_T* allocator) {
  if (!source) { return NULL; }

  size_t length = strlen(source);
  if (!herb_source_length_supported(length)) { return NULL; }

  hb_buffer_T output;
  hb_buffer_init(&output, length, allocator);

  switch (language) {
    case HERB_EXTRACT_LANGUAGE_RUBY: herb_extract_ruby_to_buffer(source, &output, allocator); break;
    case HERB_EXTRACT_LANGUAGE_HTML: herb_extract_html_to_buffer(source, &output, allocator); break;
    default: assert(0 && "invalid extract language");
  }

  return output.value;
}
