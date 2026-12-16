#ifndef HERB_EXTRACT_H
#define HERB_EXTRACT_H

#include "lexer/erb_openers.h"
#include "lib/hb_allocator.h"
#include "lib/hb_buffer.h"
#include "lib/hb_narray.h"

#include <stdbool.h>

typedef enum {
  HERB_EXTRACT_LANGUAGE_RUBY,
  HERB_EXTRACT_LANGUAGE_HTML,
} herb_extract_language_T;

typedef struct {
  uint32_t from;
  uint32_t to;
} herb_extract_tag_range_T;

typedef struct {
  bool semicolons;
  bool comments;
  bool preserve_positions;
  bool custom_tags;
  bool close_trailing_comments;
  const hb_string_T* erb_openers;
  size_t erb_opener_count;
} herb_extract_ruby_options_T;

extern const herb_extract_ruby_options_T HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;

void herb_extract_ruby_to_buffer_with_options(
  const char* source,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  hb_allocator_T* allocator
);
void herb_extract_ruby_from_erb_tokens(
  const char* source,
  const hb_narray_T* erb_tokens,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options
);
void herb_extract_ruby_for_prism_program(
  const char* source,
  hb_buffer_T* output,
  const herb_extract_ruby_options_T* options,
  hb_narray_T* tag_ranges,
  hb_allocator_T* allocator
);
void herb_extract_ruby_to_buffer(const char* source, hb_buffer_T* output, hb_allocator_T* allocator);
void herb_extract_html_to_buffer(const char* source, hb_buffer_T* output, hb_allocator_T* allocator);

char* herb_extract_ruby_with_semicolons(const char* source, hb_allocator_T* allocator);

char* herb_extract_ruby_with_semicolons_and_openers(
  const char* source,
  const hb_string_T* erb_openers,
  size_t erb_opener_count,
  hb_allocator_T* allocator
);

char* herb_extract(const char* source, herb_extract_language_T language, hb_allocator_T* allocator);

#endif
