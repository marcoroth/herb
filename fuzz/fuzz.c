#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

void harness(const char* source, size_t length);

int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size) {
  char* source = malloc(size + 1);
  if (source == NULL) { return 0; }

  memcpy(source, data, size);
  source[size] = '\0';

  harness(source, size);

  free(source);
  return 0;
}
