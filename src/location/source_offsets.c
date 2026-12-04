#include "../include/location/source_offsets.h"
#include "../include/util/utf8.h"

#include <string.h>

bool source_offsets_init(source_offsets_T* offsets, const char* source, hb_allocator_T* allocator) {
  if (!offsets) { return false; }

  *offsets = (source_offsets_T) { 0 };

  if (!source || !allocator) { return false; }

  offsets->source = source;
  offsets->length = strlen(source);
  offsets->allocator = allocator;

  size_t line_count = 1;
  const char* end = source + offsets->length;

  for (const char* cursor = source; (cursor = memchr(cursor, '\n', (size_t) (end - cursor))) != NULL; cursor++) {
    line_count++;
  }

  offsets->line_starts = hb_allocator_alloc(allocator, line_count * sizeof(uint32_t));

  if (!offsets->line_starts) {
    *offsets = (source_offsets_T) { 0 };
    return false;
  }

  offsets->line_starts[0] = 0;
  offsets->line_count = 1;

  for (const char* cursor = source; (cursor = memchr(cursor, '\n', (size_t) (end - cursor))) != NULL; cursor++) {
    offsets->line_starts[offsets->line_count++] = (uint32_t) (cursor + 1 - source);
  }

  return true;
}

void source_offsets_free(source_offsets_T* offsets) {
  if (!offsets) { return; }

  if (offsets->line_starts && offsets->allocator) { hb_allocator_dealloc(offsets->allocator, offsets->line_starts); }

  *offsets = (source_offsets_T) { 0 };
}

position_T source_offsets_position_at(const source_offsets_T* offsets, size_t offset) {
  position_T position = { .line = 1, .column = 0 };

  if (!offsets || !offsets->source || !offsets->line_starts) { return position; }

  if (offset > offsets->length) { offset = offsets->length; }

  size_t low = 0;
  size_t high = offsets->line_count - 1;

  while (low < high) {
    size_t middle = low + (high - low + 1) / 2;

    if (offsets->line_starts[middle] <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  position.line = (uint32_t) (low + 1);

  const char* cursor = offsets->source + offsets->line_starts[low];
  const char* target = offsets->source + offset;

  for (; cursor < target; cursor++) {
    if (!utf8_is_valid_continuation_byte((unsigned char) *cursor)) { position.column++; }
  }

  return position;
}

size_t source_offsets_offset_at(const source_offsets_T* offsets, position_T position) {
  if (!offsets || !offsets->source || !offsets->line_starts) { return 0; }
  if (position.line == 0 || position.line > offsets->line_count) { return offsets->length; }

  size_t line_start = offsets->line_starts[position.line - 1];
  size_t offset = line_start;
  uint32_t column = 0;

  while (true) {
    bool at_line_end = offset >= offsets->length || offsets->source[offset] == '\n';
    bool continuation = !at_line_end && utf8_is_valid_continuation_byte((unsigned char) offsets->source[offset]);

    if (column == position.column && (offset == line_start || at_line_end || !continuation)) { return offset; }
    if (at_line_end || column > position.column) { break; }
    if (!continuation) { column++; }

    offset++;
  }

  return offsets->length;
}
