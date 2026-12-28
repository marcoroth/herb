#ifndef HERB_UTIL_H
#define HERB_UTIL_H

#include "../lib/hb_string.h"
#include <stdbool.h>
#include <stdlib.h>

struct hb_allocator;

int is_newline(int character);
int is_whitespace(int character);

static inline bool is_ascii_letter(char character) {
  return (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z');
}

static inline bool is_ascii_alphanumeric(char character) {
  return is_ascii_letter(character) || (character >= '0' && character <= '9');
}

static inline bool is_ascii_whitespace(char character) {
  return character == ' ' || (character >= '\t' && character <= '\r');
}

hb_string_T escape_newlines(struct hb_allocator* allocator, hb_string_T input);
hb_string_T quoted_string(struct hb_allocator* allocator, hb_string_T input);

char* convert_underscores_to_dashes(const char* input);

#endif
