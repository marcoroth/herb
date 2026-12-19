#ifndef HERB_LEXER_STRUCT_H
#define HERB_LEXER_STRUCT_H

#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../lib/hb_string.h"
#include "erb_openers.h"

#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

typedef enum {
  STATE_DATA,
  STATE_ERB_CONTENT,
  STATE_ERB_CLOSE,
} lexer_state_T;

typedef struct LEXER_ERB_TOKENS_STRUCT {
  hb_array_T tokens;
  uint32_t recorded_until;
  bool complete;
} lexer_erb_tokens_T;

#define LEXER_TOKEN_POOL_CAPACITY 4

typedef struct LEXER_TOKEN_POOL_STRUCT {
  struct TOKEN_STRUCT* tokens[LEXER_TOKEN_POOL_CAPACITY];
  size_t size;
} lexer_token_pool_T;

typedef struct LEXER_STRUCT {
  hb_allocator_T* allocator;
  hb_string_T source;

  uint32_t current_line;
  uint32_t current_column;
  uint32_t current_position;

  uint32_t previous_line;
  uint32_t previous_column;
  uint32_t previous_position;

  char current_character;
  lexer_state_T state;
  erb_openers_T erb_openers;
  bool in_erb_comment;
  uint8_t malformed_erb_close_length;
  uint32_t erb_close_search_start;
  uint32_t erb_close_position;
  uint32_t stall_counter;
  uint32_t last_position;
  bool stalled;
  lexer_erb_tokens_T* erb_tokens;
  lexer_token_pool_T* token_pool;
} lexer_T;

#endif
