#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "include/test.h"
#include "../../src/include/errors.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_string.h"

static void assert_truncated_message(uint32_t prefix_length, const char* tail, const char* kept_tail) {
  hb_allocator_T allocator = hb_allocator_with_malloc();
  position_T position = { .line = 1, .column = 0 };

  char* rest = calloc(prefix_length + strlen(tail) + 1, 1);
  memset(rest, 'a', prefix_length);
  strcat(rest, tail);

  char* kept = calloc(prefix_length + strlen(kept_tail) + 1, 1);
  memset(kept, 'a', prefix_length);
  strcat(kept, kept_tail);

  char expected[512];
  snprintf(
    expected,
    sizeof(expected),
    "Strict locals declaration requires parentheses. Expected `locals: (...)` but got `locals: %s`.",
    kept
  );

  STRICT_LOCALS_MISSING_PARENTHESIS_ERROR_T* error =
    strict_locals_missing_parenthesis_error_init(hb_string(rest), position, position, &allocator);

  ck_assert_uint_eq(error->base.message.length, strlen(expected));
  ck_assert_mem_eq(error->base.message.data, expected, strlen(expected));
  ck_assert(hb_string_equals(error->rest, hb_string(rest)));

  error_free((ERROR_T*) error, &allocator);
  free(rest);
  free(kept);
}

TEST(test_error_message_keeps_short_values)
  assert_truncated_message(0, "", "");
  assert_truncated_message(3, "é", "é");
  assert_truncated_message(128, "", "");
END

TEST(test_error_message_truncates_ascii_values)
  assert_truncated_message(128, "b", "");
  assert_truncated_message(120, "bbbbbbbbbbbb", "bbbbbbbb");
END

TEST(test_error_message_truncates_before_two_byte_character)
  assert_truncated_message(126, "éb", "é");
  assert_truncated_message(127, "éb", "");
  assert_truncated_message(128, "éb", "");
END

TEST(test_error_message_truncates_before_three_byte_character)
  assert_truncated_message(125, "▌b", "▌");
  assert_truncated_message(126, "▌b", "");
  assert_truncated_message(127, "▌b", "");
  assert_truncated_message(128, "▌b", "");
END

TEST(test_error_message_truncates_before_four_byte_character)
  assert_truncated_message(124, "🌿b", "🌿");
  assert_truncated_message(125, "🌿b", "");
  assert_truncated_message(126, "🌿b", "");
  assert_truncated_message(127, "🌿b", "");
  assert_truncated_message(128, "🌿b", "");
END

TCase *errors_tests(void) {
  TCase *errors = tcase_create("Errors");

  tcase_add_test(errors, test_error_message_keeps_short_values);
  tcase_add_test(errors, test_error_message_truncates_ascii_values);
  tcase_add_test(errors, test_error_message_truncates_before_two_byte_character);
  tcase_add_test(errors, test_error_message_truncates_before_three_byte_character);
  tcase_add_test(errors, test_error_message_truncates_before_four_byte_character);

  return errors;
}
