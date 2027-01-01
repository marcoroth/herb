#include "../include/util/io.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_buffer.h"

#include <stdbool.h>
#include <stdio.h>

#define FILE_READ_CHUNK 4096

char* herb_read_file(const char* filename, struct hb_allocator* allocator) {
  if (!filename) { return NULL; }

  FILE* file = fopen(filename, "rb");

  if (file == NULL) {
    fprintf(stderr, "Could not read file '%s'\n", filename);

    return NULL;
  }

  hb_buffer_T buffer;
  hb_buffer_init(&buffer, 4096, allocator);

  char chunk[FILE_READ_CHUNK];
  size_t bytes_read;

  do {
    bytes_read = fread(chunk, 1, FILE_READ_CHUNK, file);
    hb_buffer_append_with_length(&buffer, chunk, bytes_read);
  } while (bytes_read == FILE_READ_CHUNK);

  bool read_failed = ferror(file) != 0;
  fclose(file);

  if (read_failed) {
    fprintf(stderr, "Could not read file '%s'\n", filename);
    hb_buffer_free(&buffer);

    return NULL;
  }

  return hb_buffer_value(&buffer);
}
