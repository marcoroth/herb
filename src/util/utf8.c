#include "../include/util/utf8.h"
#include "../include/lib/hb_string.h"
#include <stdint.h>

// UTF-8 byte patterns:
//   0xxxxxxx = 1 byte (ASCII)
//   110xxxxx = 2 bytes
//   1110xxxx = 3 bytes
//   11110xxx = 4 bytes
uint32_t utf8_char_byte_length(unsigned char first_byte) {
  if ((first_byte & 0x80) == 0) {
    return 1;
  } else if ((first_byte & 0xE0) == 0xC0) {
    return 2;
  } else if ((first_byte & 0xF0) == 0xE0) {
    return 3;
  } else if ((first_byte & 0xF8) == 0xF0) {
    return 4;
  }

  return 1;
}

// Continuation bytes have pattern 10xxxxxx
bool utf8_is_valid_continuation_byte(unsigned char byte) {
  return (byte & 0xC0) == 0x80;
}

uint32_t utf8_sequence_length(hb_string_T value) {
  if (hb_string_is_empty(value)) { return 0; }

  uint32_t expected_length = utf8_char_byte_length((unsigned char) value.data[0]);

  if (value.length < expected_length) {
    return 1; // Not enough bytes, treat as single byte
  }

  if (expected_length > 1) {
    for (uint32_t i = 1; i < expected_length; i++) {
      if (!utf8_is_valid_continuation_byte((unsigned char) value.data[i])) {
        return 1; // Invalid continuation byte, treat first byte as single byte
      }
    }
  }

  return expected_length;
}

hb_string_T utf8_truncate(hb_string_T value, uint32_t max_length) {
  if (hb_string_is_null(value)) { return HB_STRING_NULL; }
  if (value.length <= max_length) { return value; }

  uint32_t character_start = max_length;

  while (character_start > 0 && max_length - character_start < UTF8_MAX_CHARACTER_LENGTH - 1
         && utf8_is_valid_continuation_byte((unsigned char) value.data[character_start])) {
    character_start--;
  }

  uint32_t character_length = utf8_sequence_length(hb_string_slice(value, character_start));
  bool splits_character = character_length > max_length - character_start;

  return hb_string_truncate(value, splits_character ? character_start : max_length);
}
