#ifndef HERB_UTF8_H
#define HERB_UTF8_H

#include "../lib/hb_string.h"
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

#define UTF8_MAX_CHARACTER_LENGTH 4

uint32_t utf8_char_byte_length(unsigned char first_byte);
uint32_t utf8_sequence_length(hb_string_T value);
bool utf8_is_valid_continuation_byte(unsigned char byte);
hb_string_T utf8_truncate(hb_string_T value, uint32_t max_length);

#endif
