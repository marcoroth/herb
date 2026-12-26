#include "../include/lib/hb_string.h"
#include "../include/macros.h"
#include "../include/util/util.h"

#include <stdlib.h>
#include <string.h>
#include <strings.h>

hb_string_T hb_string_from_c_string(const char* null_terminated_c_string) {
  if (null_terminated_c_string == NULL) { return HB_STRING_NULL; }

  hb_string_T string;

  string.data = (char*) null_terminated_c_string;
  string.length = (uint32_t) strlen(null_terminated_c_string);

  return string;
}

hb_string_T hb_string_truncate(hb_string_T string, uint32_t max_length) {
  hb_string_T truncated_string = { .data = string.data, .length = MIN(string.length, max_length) };

  return truncated_string;
}

hb_string_T hb_string_range(hb_string_T string, uint32_t from, uint32_t to) {
  return hb_string_truncate(hb_string_slice(string, from), to - from);
}

hb_string_T hb_string_trim_start(hb_string_T string) {
  if (hb_string_is_empty(string)) { return string; }

  uint32_t offset = 0;
  while (offset < string.length && is_whitespace(string.data[offset])) {
    offset++;
  }

  return hb_string_slice(string, offset);
}

hb_string_T hb_string_trim_end(hb_string_T string) {
  if (hb_string_is_empty(string)) { return string; }

  uint32_t length = string.length;
  while (length > 0 && is_whitespace(string.data[length - 1])) {
    length--;
  }

  return hb_string_truncate(string, length);
}

hb_string_T hb_string_trim(hb_string_T string) {
  return hb_string_trim_end(hb_string_trim_start(string));
}

bool hb_string_is_blank(hb_string_T string) {
  if (hb_string_is_empty(string)) { return true; }

  for (uint32_t i = 0; i < string.length; i++) {
    if (!is_whitespace(string.data[i])) { return false; }
  }

  return true;
}

bool hb_string_contains(hb_string_T string, hb_string_T needle) {
  if (hb_string_is_empty(string) || hb_string_is_empty(needle)) { return false; }
  if (needle.length > string.length) { return false; }

  const char* cursor = string.data;
  const char* last = string.data + (string.length - needle.length);

  while (cursor <= last) {
    const char* match = memchr(cursor, needle.data[0], (size_t) (last - cursor) + 1);

    if (!match) { return false; }
    if (memcmp(match, needle.data, needle.length) == 0) { return true; }

    cursor = match + 1;
  }

  return false;
}

bool hb_string_equals_collapsing_whitespace(hb_string_T a, hb_string_T b) {
  uint32_t a_offset = 0;
  uint32_t b_offset = 0;

  while (a_offset < a.length && b_offset < b.length) {
    if (is_whitespace(a.data[a_offset]) && is_whitespace(b.data[b_offset])) {
      while (a_offset < a.length && is_whitespace(a.data[a_offset])) {
        a_offset++;
      }

      while (b_offset < b.length && is_whitespace(b.data[b_offset])) {
        b_offset++;
      }

      continue;
    }

    if (a.data[a_offset] != b.data[b_offset]) { return false; }

    a_offset++;
    b_offset++;
  }

  return a_offset == a.length && b_offset == b.length;
}

hb_string_T hb_string_copy(hb_string_T string, hb_allocator_T* allocator) {
  if (hb_string_is_null(string)) { return HB_STRING_NULL; }
  if (hb_string_is_empty(string)) { return HB_STRING_EMPTY; }

  char* copy = hb_allocator_strndup(allocator, string.data, string.length);

  if (!copy) { return HB_STRING_NULL; }

  return (hb_string_T) { .data = copy, .length = string.length };
}

char* hb_string_to_c_string_using_malloc(hb_string_T string) {
  if (hb_string_is_null(string)) { return NULL; }

  size_t length = string.length;
  char* buffer = malloc(length + 1);

  if (!buffer) { return NULL; }

  if (length > 0) { memcpy(buffer, string.data, length); }

  buffer[length] = '\0';

  return buffer;
}

char* hb_string_to_c_string(hb_arena_T* allocator, hb_string_T string) {
  size_t string_length_in_bytes = sizeof(char) * (string.length);
  char* buffer = hb_arena_alloc(allocator, string_length_in_bytes + sizeof(char) * 1);

  if (!hb_string_is_empty(string)) { memcpy(buffer, string.data, string_length_in_bytes); }

  buffer[string_length_in_bytes] = '\0';

  return buffer;
}
