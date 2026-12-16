#include "include/test.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_string.h"
#include "../../src/include/parser/parser_helpers.h"

TEST(test_parser_text_is_empty_without_values)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  parser_T parser = { .allocator = &allocator };
  parser_text_T text = parser_text_init(&parser);

  ck_assert(hb_string_is_empty(parser_text_value(&text)));

  parser_text_append(&text, HB_STRING_EMPTY);
  parser_text_append(&text, HB_STRING_NULL);

  ck_assert(hb_string_is_empty(parser_text_value(&text)));
  ck_assert_int_eq(hb_allocator_tracking_stats(&allocator)->allocation_count, 0);

  parser_text_clear(&text);
  hb_allocator_destroy(&allocator);
END

TEST(test_parser_text_spans_adjacent_values)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  parser_T parser = { .allocator = &allocator };
  parser_text_T text = parser_text_init(&parser);

  const char* source = "one two three";

  parser_text_append(&text, hb_string_from_data(source, 3));
  parser_text_append(&text, hb_string_from_data(source + 3, 1));
  parser_text_append(&text, hb_string_from_data(source + 4, 3));

  ck_assert(hb_string_equals(parser_text_value(&text), hb_string("one two")));
  ck_assert_ptr_eq(parser_text_value(&text).data, source);
  ck_assert_int_eq(hb_allocator_tracking_stats(&allocator)->allocation_count, 0);

  parser_text_clear(&text);

  ck_assert(hb_string_is_empty(parser_text_value(&text)));

  hb_allocator_destroy(&allocator);
END

TEST(test_parser_text_copies_values_that_are_not_adjacent)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
  parser_T parser = { .allocator = &allocator };
  parser_text_T text = parser_text_init(&parser);

  const char* source = "one two three";

  parser_text_append(&text, hb_string_from_data(source, 3));
  parser_text_append(&text, hb_string("<!--"));
  parser_text_append(&text, hb_string_from_data(source + 7, 6));

  ck_assert(hb_string_equals(parser_text_value(&text), hb_string("one<!-- three")));
  ck_assert_int_gt(stats->allocation_count, 0);

  parser_text_clear(&text);

  ck_assert_int_eq(stats->deallocation_count, stats->allocation_count);

  parser_text_append(&text, hb_string_from_data(source, 3));

  ck_assert_ptr_eq(parser_text_value(&text).data, source);

  parser_text_clear(&text);
  hb_allocator_destroy(&allocator);
END

TCase *parser_text_tests(void) {
  TCase *parser_text = tcase_create("Parser Text");

  tcase_add_test(parser_text, test_parser_text_is_empty_without_values);
  tcase_add_test(parser_text, test_parser_text_spans_adjacent_values);
  tcase_add_test(parser_text, test_parser_text_copies_values_that_are_not_adjacent);

  return parser_text;
}
