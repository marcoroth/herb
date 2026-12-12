#ifndef HERB_LEX_HELPERS_H
#define HERB_LEX_HELPERS_H

#include "../herb.h"
#include "../lib/hb_allocator.h"
#include "../lib/hb_buffer.h"
#include "../lib/hb_narray.h"
#include "../lib/hb_string.h"
#include "token.h"

#include <stdlib.h>

static inline void herb_lex_to_buffer(const char* source, hb_buffer_T* output, hb_allocator_T* allocator) {
  hb_narray_T* tokens = herb_lex(source, allocator);

  for (size_t i = 0; i < hb_narray_size(tokens); i++) {
    token_T* token = *(token_T**) hb_narray_get(tokens, i);

    hb_string_T type = token_to_string(allocator, token);
    hb_buffer_append_string(output, type);
    hb_allocator_dealloc(allocator, type.data);

    hb_buffer_append(output, "\n");
  }

  herb_free_tokens(&tokens, allocator);
}

#endif
