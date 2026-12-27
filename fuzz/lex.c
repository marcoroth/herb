#include "../src/include/lexer/lex_helpers.h"
#include "../src/include/lib/hb_allocator.h"
#include "../src/include/lib/hb_buffer.h"

#include <stddef.h>

void harness(const char* source, size_t length) {
  (void) length;

  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T output;

  if (hb_buffer_init(&output, 4096, &allocator)) {
    herb_lex_to_buffer(source, &output, &allocator);
    hb_buffer_free(&output);
  }
}
