#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "include/test.h"
#include "../../src/include/lib/hb_string.h"
#include "../../src/include/util/utf8.h"

static uint32_t truncated_length(const char* bytes, uint32_t length, uint32_t max_length) {
  char* data = malloc(length);
  memcpy(data, bytes, length);

  hb_string_T truncated = utf8_truncate((hb_string_T) { .data = data, .length = length }, max_length);
  ck_assert_ptr_eq(truncated.data, data);

  free(data);

  return truncated.length;
}

TEST(utf8_truncate_keeps_values_within_the_limit)
  ck_assert_uint_eq(utf8_truncate(hb_string(""), 5).length, 0);
  ck_assert_uint_eq(utf8_truncate(HB_STRING_NULL, 5).length, 0);
  ck_assert(hb_string_is_null(utf8_truncate(HB_STRING_NULL, 5)));
  ck_assert(hb_string_is_null(utf8_truncate((hb_string_T) { .data = NULL, .length = 200 }, 128)));

  ck_assert_uint_eq(truncated_length("hello", 5, 5), 5);
  ck_assert_uint_eq(truncated_length("hello", 5, 6), 5);
  ck_assert_uint_eq(truncated_length("a🌿", 5, 5), 5);
END

TEST(utf8_truncate_cuts_ascii_at_the_limit)
  ck_assert_uint_eq(truncated_length("hello", 5, 4), 4);
  ck_assert_uint_eq(truncated_length("hello", 5, 1), 1);
  ck_assert_uint_eq(truncated_length("hello", 5, 0), 0);
END

TEST(utf8_truncate_stops_at_character_boundaries)
  ck_assert_uint_eq(truncated_length("aéb", 4, 1), 1);
  ck_assert_uint_eq(truncated_length("aéb", 4, 2), 1);
  ck_assert_uint_eq(truncated_length("aéb", 4, 3), 3);

  ck_assert_uint_eq(truncated_length("a▌b", 5, 1), 1);
  ck_assert_uint_eq(truncated_length("a▌b", 5, 2), 1);
  ck_assert_uint_eq(truncated_length("a▌b", 5, 3), 1);
  ck_assert_uint_eq(truncated_length("a▌b", 5, 4), 4);

  ck_assert_uint_eq(truncated_length("a🌿b", 6, 1), 1);
  ck_assert_uint_eq(truncated_length("a🌿b", 6, 2), 1);
  ck_assert_uint_eq(truncated_length("a🌿b", 6, 3), 1);
  ck_assert_uint_eq(truncated_length("a🌿b", 6, 4), 1);
  ck_assert_uint_eq(truncated_length("a🌿b", 6, 5), 5);

  ck_assert_uint_eq(truncated_length("🌿", 4, 3), 0);
  ck_assert_uint_eq(truncated_length("🌿🌿", 8, 7), 4);
END

TEST(utf8_truncate_cuts_invalid_utf8_at_the_limit)
  ck_assert_uint_eq(truncated_length("\x80\x80\x80\x80\x80\x80", 6, 5), 5);
  ck_assert_uint_eq(truncated_length("\x80\x80\x80", 3, 1), 1);
  ck_assert_uint_eq(truncated_length("\xC3\x80\x80\x80", 4, 3), 3);
  ck_assert_uint_eq(truncated_length("a\xF0\x9F\x8C", 4, 3), 3);
  ck_assert_uint_eq(truncated_length("aa\xF0", 3, 2), 2);
  ck_assert_uint_eq(truncated_length("a\xF0" "bcd", 5, 2), 2);
  ck_assert_uint_eq(truncated_length("a\xFF\xFF\xFF", 4, 2), 2);
END

TCase *utf8_tests(void) {
  TCase *utf8 = tcase_create("UTF-8");

  tcase_add_test(utf8, utf8_truncate_keeps_values_within_the_limit);
  tcase_add_test(utf8, utf8_truncate_cuts_ascii_at_the_limit);
  tcase_add_test(utf8, utf8_truncate_stops_at_character_boundaries);
  tcase_add_test(utf8, utf8_truncate_cuts_invalid_utf8_at_the_limit);

  return utf8;
}
