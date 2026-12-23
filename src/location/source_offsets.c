#include "../include/location/source_offsets.h"

#include <string.h>

#define SOURCE_OFFSETS_BLOCK_SHIFT 6
#define SOURCE_OFFSETS_BLOCK_SIZE (1u << SOURCE_OFFSETS_BLOCK_SHIFT)

static inline bool is_character_byte(const char byte) {
  return ((unsigned char) byte & 0xC0) != 0x80;
}

static const char* find_line_break(const char* cursor, const char* end) {
  for (; cursor < end; cursor++) {
    if (*cursor == '\n') { return cursor; }

    if (*cursor == '\r') { return cursor + 1 < end && cursor[1] == '\n' ? cursor + 1 : cursor; }
  }

  return NULL;
}

bool source_offsets_init(source_offsets_T* offsets, const char* source, hb_allocator_T* allocator) {
  if (!offsets) { return false; }

  *offsets = (source_offsets_T) { 0 };

  if (!source || !allocator) { return false; }

  offsets->source = source;
  offsets->length = strlen(source);
  offsets->allocator = allocator;

  size_t line_count = 1;
  const char* end = source + offsets->length;

  for (const char* cursor = source; (cursor = find_line_break(cursor, end)) != NULL; cursor++) {
    line_count++;
  }

  size_t block_count = (offsets->length >> SOURCE_OFFSETS_BLOCK_SHIFT) + 1;

  offsets->line_starts = hb_allocator_alloc(allocator, line_count * sizeof(uint32_t));
  offsets->character_counts = hb_allocator_alloc(allocator, block_count * sizeof(uint32_t));

  if (!offsets->line_starts || !offsets->character_counts) {
    source_offsets_free(offsets);
    return false;
  }

  offsets->line_starts[0] = 0;
  offsets->line_count = 1;
  offsets->character_count_blocks = block_count;

  for (const char* cursor = source; (cursor = find_line_break(cursor, end)) != NULL; cursor++) {
    offsets->line_starts[offsets->line_count++] = (uint32_t) (cursor + 1 - source);
  }

  uint32_t characters = 0;

  for (size_t block = 0; block < block_count; block++) {
    offsets->character_counts[block] = characters;

    size_t from = block << SOURCE_OFFSETS_BLOCK_SHIFT;
    size_t to = from + SOURCE_OFFSETS_BLOCK_SIZE < offsets->length ? from + SOURCE_OFFSETS_BLOCK_SIZE : offsets->length;

    for (size_t index = from; index < to; index++) {
      characters += is_character_byte(source[index]);
    }
  }

  return true;
}

void source_offsets_free(source_offsets_T* offsets) {
  if (!offsets) { return; }

  if (offsets->allocator) {
    if (offsets->line_starts) { hb_allocator_dealloc(offsets->allocator, offsets->line_starts); }
    if (offsets->character_counts) { hb_allocator_dealloc(offsets->allocator, offsets->character_counts); }
  }

  *offsets = (source_offsets_T) { 0 };
}

static uint32_t characters_before(const source_offsets_T* offsets, size_t offset) {
  size_t block = offset >> SOURCE_OFFSETS_BLOCK_SHIFT;
  uint32_t characters = offsets->character_counts[block];

  for (size_t index = block << SOURCE_OFFSETS_BLOCK_SHIFT; index < offset; index++) {
    if (is_character_byte(offsets->source[index])) { characters++; }
  }

  return characters;
}

static size_t offset_after_character(const source_offsets_T* offsets, uint32_t target) {
  size_t low = 0;
  size_t high = offsets->character_count_blocks - 1;

  while (low < high) {
    size_t middle = low + (high - low + 1) / 2;

    if (offsets->character_counts[middle] < target) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  uint32_t characters = offsets->character_counts[low];

  for (size_t index = low << SOURCE_OFFSETS_BLOCK_SHIFT; index < offsets->length; index++) {
    if (is_character_byte(offsets->source[index]) && ++characters == target) { return index + 1; }
  }

  return offsets->length + 1;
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
  position.column = characters_before(offsets, offset) - characters_before(offsets, offsets->line_starts[low]);

  return position;
}

size_t source_offsets_offset_at(const source_offsets_T* offsets, position_T position) {
  if (!offsets || !offsets->source || !offsets->line_starts) { return 0; }
  if (position.line == 0 || position.line > offsets->line_count) { return offsets->length; }

  size_t line_start = offsets->line_starts[position.line - 1];

  if (position.column == 0) { return line_start; }

  size_t line_end = position.line < offsets->line_count ? offsets->line_starts[position.line] - 1 : offsets->length;

  uint64_t target = (uint64_t) characters_before(offsets, line_start) + position.column;

  if (target > UINT32_MAX) { return offsets->length; }

  size_t offset = offset_after_character(offsets, (uint32_t) target);

  if (offset > line_end) { return offsets->length; }

  while (offset < line_end && !is_character_byte(offsets->source[offset])) {
    offset++;
  }

  return offset;
}
