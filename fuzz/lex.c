#include "../src/include/herb.h"
#include "../src/include/lib/hb_allocator.h"

#include <stddef.h>

void harness(const char* source, size_t length) {
  (void) length;

  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_narray_T* tokens = herb_lex(source, &allocator);

  herb_free_tokens(&tokens, &allocator);
}
