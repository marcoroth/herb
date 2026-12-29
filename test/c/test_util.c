#include <stdio.h>
#include <string.h>
#include "include/test.h"
#include "../../src/include/herb.h"
#include "../../src/include/util/util.h"


TEST(util_is_newline)
  ck_assert_int_eq(is_newline('\n'), 1);
  ck_assert_int_eq(is_newline('\r'), 1);

  ck_assert_int_eq(is_newline(' '), 0);
  ck_assert_int_eq(is_newline('a'), 0);
END

TEST(util_ascii_character_checks)
  for (int byte = 0; byte < 256; byte++) {
    char character = (char) byte;
    bool letter = (byte >= 'a' && byte <= 'z') || (byte >= 'A' && byte <= 'Z');
    bool digit = byte >= '0' && byte <= '9';

    ck_assert_int_eq(is_ascii_letter(character), letter);
    ck_assert_int_eq(is_ascii_alphanumeric(character), letter || digit);
    ck_assert_int_eq(is_ascii_whitespace(character), byte != 0 && strchr(" \t\n\v\f\r", byte) != NULL);
  }
END

TCase *util_tests(void) {
  TCase *util = tcase_create("Util");

  tcase_add_test(util, util_is_newline);
  tcase_add_test(util, util_ascii_character_checks);

  return util;
}
