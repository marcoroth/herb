#ifndef HERB_SOURCE_OFFSETS_H
#define HERB_SOURCE_OFFSETS_H

#include "../lib/hb_allocator.h"
#include "position.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct SOURCE_OFFSETS_STRUCT {
  const char* source;
  size_t length;
  uint32_t* line_starts;
  size_t line_count;
  uint32_t* character_counts;
  size_t character_count_blocks;
  hb_allocator_T* allocator;
} source_offsets_T;

bool source_offsets_init(source_offsets_T* offsets, const char* source, hb_allocator_T* allocator);
void source_offsets_free(source_offsets_T* offsets);

position_T source_offsets_position_at(const source_offsets_T* offsets, size_t offset);
size_t source_offsets_offset_at(const source_offsets_T* offsets, position_T position);

#endif
