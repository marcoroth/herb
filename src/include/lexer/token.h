#ifndef HERB_TOKEN_H
#define HERB_TOKEN_H

#include "../lib/hb_allocator.h"
#include "../lib/hb_string.h"
#include "../location/position.h"
#include "lexer_struct.h"
#include "token_struct.h"

#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>

token_T* token_init(hb_string_T value, token_type_T type, lexer_T* lexer);
hb_string_T token_to_string(hb_allocator_T* allocator, const token_T* token);
hb_string_T token_type_to_string(token_type_T type);
hb_string_T token_type_to_friendly_string(token_type_T type);
char* token_types_to_friendly_string_va(hb_allocator_T* allocator, token_type_T first_token, ...);
char* token_types_to_friendly_string_valist(hb_allocator_T* allocator, token_type_T first_token, va_list arguments);

#define token_types_to_friendly_string(allocator, ...)                                                                 \
  token_types_to_friendly_string_va(allocator, __VA_ARGS__, TOKEN_SENTINEL)

hb_string_T token_value(const token_T* token);
int token_type(const token_T* token);

token_T* token_copy(token_T* token, hb_allocator_T* allocator);
bool token_split(const token_T* token, uint32_t offset, hb_allocator_T* allocator, token_T** head, token_T** tail);
void token_rebase(token_T* token, const char* from, const char* to, size_t length);

void token_free(token_T* token, hb_allocator_T* allocator);
void token_release(token_T* token, lexer_T* lexer);
void token_pool_free(lexer_token_pool_T* pool, hb_allocator_T* allocator);

bool token_value_empty(const token_T* token);

bool token_is_escaped_erb_tag_opening(const token_T* token);

#endif
