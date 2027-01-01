#include <string.h>
#include "include/test.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/location/source_offsets.h"
#include "../../src/include/util/utf8.h"

#define LONG_ASCII_LINE "<% items.each do |item| %><%= item %><% end %>"
#define LONG_MULTIBYTE_LINE "\xC2\xA9 <%= \xE2\x84\xA2 x %> \xF0\x9F\x98\x80"
#define MULTIBYTE_LINE "ab\xE2\x80\x94" "cd\n"

static const char* position_offset_sources[] = {
  "",
  "a",
  "line1\nline2\n",
  "\n\n\n",
  "\nleading",
  "trailing\n",
  "a\r\nb\r\n\r\nc",
  "lone\rcarriage\r",
  "\r",
  "\r\r\n\n\r",
  "a\r<%= foo(1, %>",
  "a\rb\r\nc\r\r\nd\n\re",
  "\xC3\xA9\r\xE6\x97\xA5\r\n\xF0\x9F\x98\x80\rx",
  "\xC3\xA9\n\xC3\xBC\xC3\xB1\n\xE6\x97\xA5\xE6\x9C\xAC\xE8\xAA\x9Ex\n",
  "\x80\x80\x61\n\xF0\x9F\x98\x80\x62",
  "<% if x %>\n  <%= \xC3\xA9 %>\n<% end %>",
  LONG_ASCII_LINE LONG_ASCII_LINE LONG_ASCII_LINE LONG_ASCII_LINE,
  LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE,
  MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE
    MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE,
};

static const char* round_trip_sources[] = {
  "",
  "line1\nline2\n",
  "\n\n\n",
  "a\r\nb\r\n\r\nc",
  "lone\rcarriage\r",
  "\r\r\n\n\r",
  "a\r<%= foo(1, %>",
  "a\rb\r\nc\r\r\nd\n\re",
  "\xC3\xA9\r\xE6\x97\xA5\r\n\xF0\x9F\x98\x80\rx",
  "\xC3\xA9\n\xC3\xBC\xC3\xB1\n\xE6\x97\xA5\xE6\x9C\xAC\xE8\xAA\x9Ex\n",
  "\xF0\x9F\x98\x80\x62\n\xC2\xA9 2023 <%= x %>",
  "<% if x %>\n  <%= \xC3\xA9 %>\n<% end %>",
  LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE LONG_MULTIBYTE_LINE,
  MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE
    MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE MULTIBYTE_LINE,
};

static bool is_line_break(const char* source, size_t offset) {
  if (source[offset] == '\n') { return true; }

  return source[offset] == '\r' && source[offset + 1] != '\n';
}

static position_T reference_position_at(const char* source, size_t offset) {
  position_T position = { .line = 1, .column = 0 };

  for (size_t i = 0; i < offset && source[i] != '\0'; i++) {
    if (is_line_break(source, i)) {
      position.line++;
      position.column = 0;
    } else if (!utf8_is_valid_continuation_byte((unsigned char) source[i])) {
      position.column++;
    }
  }

  return position;
}

static bool is_character_start(const char* source, size_t offset) {
  if (offset == 0 || source[offset] == '\0' || is_line_break(source, offset - 1)) { return true; }

  return !utf8_is_valid_continuation_byte((unsigned char) source[offset]);
}

static size_t reference_offset_at(const char* source, position_T position) {
  size_t length = strlen(source);

  for (size_t offset = 0; offset <= length; offset++) {
    if (!is_character_start(source, offset)) { continue; }

    position_T candidate = reference_position_at(source, offset);

    if (candidate.line == position.line && candidate.column == position.column) { return offset; }
  }

  return length;
}

TEST(test_source_offsets_position_at_matches_reference)
  for (size_t index = 0; index < sizeof(position_offset_sources) / sizeof(position_offset_sources[0]); index++) {
    const char* source = position_offset_sources[index];
    size_t length = strlen(source);

    hb_allocator_T allocator = hb_allocator_with_malloc();
    source_offsets_T offsets;
    ck_assert(source_offsets_init(&offsets, source, &allocator));

    for (size_t offset = 0; offset <= length + 3; offset++) {
      position_T expected = reference_position_at(source, offset);
      position_T actual = source_offsets_position_at(&offsets, offset);

      ck_assert_uint_eq(actual.line, expected.line);
      ck_assert_uint_eq(actual.column, expected.column);
    }

    source_offsets_free(&offsets);
    hb_allocator_destroy(&allocator);
  }
END

TEST(test_position_from_source_with_offset_matches_reference)
  for (size_t index = 0; index < sizeof(position_offset_sources) / sizeof(position_offset_sources[0]); index++) {
    const char* source = position_offset_sources[index];
    size_t length = strlen(source);

    for (size_t offset = 0; offset <= length; offset++) {
      position_T expected = reference_position_at(source, offset);
      position_T actual = position_from_source_with_offset(source, offset);

      ck_assert_uint_eq(actual.line, expected.line);
      ck_assert_uint_eq(actual.column, expected.column);
    }
  }
END

TEST(test_source_offsets_offset_at_matches_reference)
  for (size_t index = 0; index < sizeof(position_offset_sources) / sizeof(position_offset_sources[0]); index++) {
    const char* source = position_offset_sources[index];
    uint32_t length = (uint32_t) strlen(source);
    uint32_t line_count = 1;

    for (uint32_t i = 0; i < length; i++) {
      if (is_line_break(source, i)) { line_count++; }
    }

    hb_allocator_T allocator = hb_allocator_with_malloc();
    source_offsets_T offsets;
    ck_assert(source_offsets_init(&offsets, source, &allocator));

    for (uint32_t line = 0; line <= line_count + 2; line++) {
      for (uint32_t column = 0; column <= length + 3; column++) {
        position_T position = { .line = line, .column = column };

        ck_assert_uint_eq(source_offsets_offset_at(&offsets, position), reference_offset_at(source, position));
      }
    }

    source_offsets_free(&offsets);
    hb_allocator_destroy(&allocator);
  }
END

TEST(test_source_offsets_round_trip_character_starts)
  for (size_t index = 0; index < sizeof(round_trip_sources) / sizeof(round_trip_sources[0]); index++) {
    const char* source = round_trip_sources[index];
    size_t length = strlen(source);

    hb_allocator_T allocator = hb_allocator_with_malloc();
    source_offsets_T offsets;
    ck_assert(source_offsets_init(&offsets, source, &allocator));

    for (size_t offset = 0; offset <= length; offset++) {
      if (!is_character_start(source, offset)) { continue; }

      position_T position = source_offsets_position_at(&offsets, offset);

      ck_assert_uint_eq(source_offsets_offset_at(&offsets, position), offset);
    }

    source_offsets_free(&offsets);
    hb_allocator_destroy(&allocator);
  }
END

TEST(test_source_offsets_without_source)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  source_offsets_T offsets;

  ck_assert(!source_offsets_init(&offsets, NULL, &allocator));

  position_T position = source_offsets_position_at(&offsets, 5);
  ck_assert_uint_eq(position.line, 1);
  ck_assert_uint_eq(position.column, 0);
  ck_assert_uint_eq(source_offsets_offset_at(&offsets, (position_T) { .line = 1, .column = 0 }), 0);

  source_offsets_free(&offsets);
  hb_allocator_destroy(&allocator);
END

TCase *position_offsets_tests(void) {
  TCase *position_offsets = tcase_create("Position Offsets");

  tcase_add_test(position_offsets, test_source_offsets_position_at_matches_reference);
  tcase_add_test(position_offsets, test_position_from_source_with_offset_matches_reference);
  tcase_add_test(position_offsets, test_source_offsets_offset_at_matches_reference);
  tcase_add_test(position_offsets, test_source_offsets_round_trip_character_starts);
  tcase_add_test(position_offsets, test_source_offsets_without_source);

  return position_offsets;
}
