#include "include/test.h"
#include "../../src/include/lib/hb_string.h"
#include <string.h>

TEST(hb_string_equals_tests)
  {
    hb_string_T a = hb_string("Hello, world.");
    hb_string_T b = hb_string("Hello, world.");

    ck_assert(hb_string_equals(a, b));
  }

  {
    hb_string_T a = hb_string("Hello, world.");
    hb_string_T b = hb_string("Hello, world. Longer text");

    ck_assert(!hb_string_equals(a, b));
  }

  {
    hb_string_T a = hb_string("Hello, world.");
    hb_string_T b = hb_string("");

    ck_assert(!hb_string_equals(a, b));
  }
END

TEST(hb_string_offset_based_slice_tests)
  {
    hb_string_T source = hb_string("01234");
    hb_string_T expected_slice = hb_string("234");

    hb_string_T slice = hb_string_slice(source, 2);

    ck_assert(hb_string_equals(slice, expected_slice));
  }

  {
    hb_string_T source = hb_string("01234");
    hb_string_T expected_slice = hb_string("4");

    hb_string_T slice = hb_string_slice(source, 4);

    ck_assert(hb_string_equals(slice, expected_slice));
  }

  {
    hb_string_T source = hb_string("01234");
    hb_string_T slice = hb_string_slice(source, 5);

    ck_assert(hb_string_is_empty(slice));
  }

  {
    hb_string_T source = hb_string("01234");
    hb_string_T slice = hb_string_slice(source, 6);

    ck_assert(hb_string_is_empty(slice));
  }
END


TEST(hb_string_equals_case_insensitive_tests)
  {
    hb_string_T a = hb_string("Hello, world.");
    hb_string_T b = hb_string("Hello, World. Really?");

    ck_assert(!hb_string_equals_case_insensitive(a, b));
  }

  {
    hb_string_T a = hb_string("Hello, world.");
    hb_string_T b = hb_string("Hello, World.");

    ck_assert(hb_string_equals_case_insensitive(a, b));
  }

  {
    hb_string_T a = hb_string("This.");
    hb_string_T b = hb_string("That.");

    ck_assert(!hb_string_equals_case_insensitive(a, b));
  }
END

TEST(hb_string_is_empty_tests)
  {
    hb_string_T string = {
      .length = 0,
      .data = NULL
    };

    ck_assert(hb_string_is_empty(string));
  }

  {
    hb_string_T string = hb_string("");

    ck_assert(hb_string_is_empty(string));
  }

  {
    hb_string_T string = hb_string("Content");

    ck_assert(!hb_string_is_empty(string));
  }
END

TEST(hb_string_starts_with_tests)
  {
    hb_string_T string = hb_string("This.");
    hb_string_T prefix = {
      .length = 0,
      .data = NULL,
    };

    ck_assert(!hb_string_starts_with(string, prefix));
  }

  {
    hb_string_T string = {
      .length = 0,
      .data = NULL,
    };
    hb_string_T prefix = hb_string("This.");

    ck_assert(!hb_string_starts_with(string, prefix));
  }

  {
    hb_string_T string = hb_string("Long text.");
    hb_string_T prefix = hb_string("Long text.");

    ck_assert(hb_string_starts_with(string, prefix));
  }

  {
    hb_string_T string = hb_string("Long text.");
    hb_string_T prefix = hb_string("Long");

    ck_assert(hb_string_starts_with(string, prefix));
  }

  {
    hb_string_T string = hb_string("Long text.");
    hb_string_T prefix = hb_string("No");

    ck_assert(!hb_string_starts_with(string, prefix));
  }

  {
    hb_string_T string = hb_string("Long text.");
    hb_string_T prefix = hb_string("This prefix is longer than the text");

    ck_assert(!hb_string_starts_with(string, prefix));
  }
END

TEST(hb_string_contains_tests)
  {
    hb_string_T string = hb_string("<%= link_to \"Home\", root_path %>");

    ck_assert(hb_string_contains(string, hb_string("link_to")));
    ck_assert(hb_string_contains(string, hb_string("<%=")));
    ck_assert(hb_string_contains(string, hb_string("%>")));
    ck_assert(!hb_string_contains(string, hb_string("content_tag")));
  }

  {
    hb_string_T string = hb_string("tag.div tag");
    hb_string_T slice = { .data = string.data, .length = 2 };

    ck_assert(hb_string_contains(string, hb_string("tag")));
    ck_assert(!hb_string_contains(slice, hb_string("tag")));
  }

  {
    hb_string_T string = hb_string("aaab");

    ck_assert(hb_string_contains(string, hb_string("aab")));
    ck_assert(!hb_string_contains(string, hb_string("aaaa")));
  }

  {
    hb_string_T empty = { .length = 0, .data = NULL };

    ck_assert(!hb_string_contains(empty, hb_string("tag")));
    ck_assert(!hb_string_contains(hb_string("tag"), empty));
    ck_assert(!hb_string_contains(hb_string("ta"), hb_string("tag")));
  }
END

TEST(hb_string_truncate_tests)
  {
    hb_string_T string = hb_string("Hello, world!");
    hb_string_T expected = hb_string("Hello");

    hb_string_T truncated = hb_string_truncate(string, 5);

    ck_assert(hb_string_equals(truncated, expected));
  }

  {
    hb_string_T string = hb_string("Hello, world!");
    hb_string_T truncated = hb_string_truncate(string, 0);

    ck_assert(hb_string_is_empty(truncated));
  }

  {
    hb_string_T string = hb_string("Hello, world!");
    hb_string_T truncated = hb_string_truncate(string, 13);

    ck_assert(hb_string_equals(truncated, string));
  }

  {
    hb_string_T string = hb_string("Hello, world!");
    hb_string_T truncated = hb_string_truncate(string, 20);

    ck_assert(hb_string_equals(truncated, string));
  }

  {
    hb_string_T string = hb_string("");
    hb_string_T truncated = hb_string_truncate(string, 5);

    ck_assert(hb_string_is_empty(truncated));
  }
END

TEST(hb_string_range_tests)

  {
    hb_string_T string = hb_string("Test String");
    hb_string_T range = hb_string_range(string, 0, 4);

    ck_assert(hb_string_equals(hb_string("Test"), range));
  }

  {
    hb_string_T string = hb_string("Test String");
    hb_string_T range = hb_string_range(string, 0, 1);

    ck_assert(hb_string_equals(hb_string("T"), range));
  }

  {
    hb_string_T string = hb_string("Test String");
    hb_string_T range = hb_string_range(string, 5, 11);
    ck_assert(hb_string_equals(hb_string("String"), range));
  }

  {
    hb_string_T string = hb_string("Test String");
    hb_string_T range = hb_string_range(string, 5, 11);
    ck_assert(hb_string_equals(hb_string("String"), range));
  }

  {
    hb_string_T string = hb_string(" Test ");
    hb_string_T range = hb_string_range(string, 1, 5);
    ck_assert(hb_string_equals(hb_string("Test"), range));
  }
END

TEST(hb_string_equals_collapsing_whitespace_tests)
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("a b"), hb_string("a b")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("a  b"), hb_string("a b")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("a b"), hb_string("a      b")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("a\n\tb"), hb_string("a b")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("  a  b  "), hb_string(" a b ")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string("\n  "), hb_string("\n")));
  ck_assert(hb_string_equals_collapsing_whitespace(hb_string(""), hb_string("")));

  ck_assert(!hb_string_equals_collapsing_whitespace(hb_string("a b"), hb_string("ab")));
  ck_assert(!hb_string_equals_collapsing_whitespace(hb_string("a"), hb_string("a ")));
  ck_assert(!hb_string_equals_collapsing_whitespace(hb_string("a"), hb_string(" a")));
  ck_assert(!hb_string_equals_collapsing_whitespace(hb_string(""), hb_string(" ")));
  ck_assert(!hb_string_equals_collapsing_whitespace(hb_string("a  b"), hb_string("a  c")));
END

static char* failing_strndup(hb_allocator_T* self, const char* string, size_t length) {
  return NULL;
}

TEST(hb_string_copy_tests)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  hb_string_T copy = hb_string_copy(hb_string("hello"), &allocator);
  ck_assert(hb_string_equals(copy, hb_string("hello")));
  hb_allocator_dealloc(&allocator, copy.data);

  allocator.strndup = failing_strndup;

  hb_string_T failed_copy = hb_string_copy(hb_string("hello"), &allocator);
  ck_assert(hb_string_is_null(failed_copy));
  ck_assert_uint_eq(failed_copy.length, 0);
END

TCase *hb_string_tests(void) {
  TCase *tags = tcase_create("Herb String");

  tcase_add_test(tags, hb_string_equals_tests);
  tcase_add_test(tags, hb_string_equals_collapsing_whitespace_tests);
  tcase_add_test(tags, hb_string_offset_based_slice_tests);
  tcase_add_test(tags, hb_string_equals_case_insensitive_tests);
  tcase_add_test(tags, hb_string_is_empty_tests);
  tcase_add_test(tags, hb_string_starts_with_tests);
  tcase_add_test(tags, hb_string_contains_tests);
  tcase_add_test(tags, hb_string_truncate_tests);
  tcase_add_test(tags, hb_string_range_tests);
  tcase_add_test(tags, hb_string_copy_tests);

  return tags;
}
