#include "../../src/include/ast/ast_nodes.h"
#include "../../src/include/herb.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_array.h"
#include "../../src/include/lib/hb_string.h"
#include "../../src/include/util/string_distance.h"
#include "../../src/include/validate/attributes.h"
#include "../../src/include/warnings.h"
#include "include/test.h"

static herb_attribute_verdict_T check_static(const char* tag_name, const char* attribute_name, const char* value) {
  return herb_check_attribute(
    hb_string(tag_name),
    hb_string(attribute_name),
    HERB_ATTRIBUTE_VALUE_STATIC,
    hb_string(value)
  );
}

static hb_string_T closest(const char* target, const char* first, const char* second) {
  closest_match_T match = closest_match_init(hb_string(target));

  closest_match_consider(&match, hb_string(first));
  closest_match_consider(&match, hb_string(second));

  return match.match;
}

TEST(validate_attributes_checks_names)
  ck_assert_int_eq(check_static("input", "placeholder", "a"), HERB_ATTRIBUTE_VALID);
  ck_assert_int_eq(check_static("INPUT", "Placeholder", "a"), HERB_ATTRIBUTE_VALID);
  ck_assert_int_eq(check_static("input", "plceholder", "a"), HERB_ATTRIBUTE_UNKNOWN);
  ck_assert_int_eq(check_static("button", "href", "a"), HERB_ATTRIBUTE_MISPLACED);
  ck_assert_int_eq(check_static("div", "accept-charset", "a"), HERB_ATTRIBUTE_MISPLACED);
  ck_assert_int_eq(check_static("div", "data-id", "a"), HERB_ATTRIBUTE_UNDETERMINED);
  ck_assert_int_eq(check_static("div", "onfoo", "a"), HERB_ATTRIBUTE_UNDETERMINED);
  ck_assert_int_eq(check_static("div", "", "a"), HERB_ATTRIBUTE_UNDETERMINED);
  ck_assert_int_eq(check_static("my-element", "foo", "a"), HERB_ATTRIBUTE_UNDETERMINED);
  ck_assert_int_eq(check_static("", "foo", "a"), HERB_ATTRIBUTE_UNDETERMINED);
  ck_assert_int_eq(check_static("svg", "viewBox", "a"), HERB_ATTRIBUTE_UNDETERMINED);
END

TEST(validate_attributes_checks_whole_numbers)
  const char* valid[] = { "0", "10", "-1", "+1", " 10 " };
  const char* invalid[] = { "", "-", "1.5", "1e3", "0x10", "100%", "1 0", "ten" };

  for (size_t i = 0; i < sizeof(valid) / sizeof(valid[0]); i++) {
    ck_assert_int_eq(check_static("td", "colspan", valid[i]), HERB_ATTRIBUTE_VALID);
  }

  for (size_t i = 0; i < sizeof(invalid) / sizeof(invalid[0]); i++) {
    ck_assert_int_eq(check_static("td", "colspan", invalid[i]), HERB_ATTRIBUTE_INVALID_VALUE);
  }
END

TEST(validate_attributes_checks_numbers)
  const char* valid[] = { "0", "-1.5", ".5", "1e3", "1.5E-3", " 2 " };
  const char* invalid[] = { "", ".", "5.", "-", "1e", "1e+", "0x10", "nan", "inf", "1,5" };

  for (size_t i = 0; i < sizeof(valid) / sizeof(valid[0]); i++) {
    ck_assert_int_eq(check_static("meter", "value", valid[i]), HERB_ATTRIBUTE_VALID);
  }

  for (size_t i = 0; i < sizeof(invalid) / sizeof(invalid[0]); i++) {
    ck_assert_int_eq(check_static("meter", "value", invalid[i]), HERB_ATTRIBUTE_INVALID_VALUE);
  }
END

TEST(validate_attributes_checks_value_kinds)
  hb_string_T button = hb_string("button");
  hb_string_T type = hb_string("type");

  ck_assert_int_eq(
    herb_check_attribute(button, type, HERB_ATTRIBUTE_VALUE_DYNAMIC, HB_STRING_EMPTY),
    HERB_ATTRIBUTE_UNDETERMINED
  );

  ck_assert_int_eq(
    herb_check_attribute(button, type, HERB_ATTRIBUTE_VALUE_NONE, HB_STRING_EMPTY),
    HERB_ATTRIBUTE_INVALID_VALUE
  );

  ck_assert_int_eq(
    herb_check_attribute(button, hb_string("variant"), HERB_ATTRIBUTE_VALUE_DYNAMIC, HB_STRING_EMPTY),
    HERB_ATTRIBUTE_UNKNOWN
  );

  ck_assert_int_eq(check_static("button", "type", "&#115;ubmit"), HERB_ATTRIBUTE_UNDETERMINED);
END

TEST(validate_attributes_string_distance)
  ck_assert_int_eq(string_distance(hb_string("submit"), hb_string("SUBMIT")), 0);
  ck_assert_int_eq(string_distance(hb_string("sumbit"), hb_string("submit")), 1);
  ck_assert_int_eq(string_distance(hb_string("plceholder"), hb_string("placeholder")), 1);
  ck_assert_int_eq(string_distance(hb_string("kitten"), hb_string("sitting")), 3);
  ck_assert_int_eq(string_distance(hb_string(""), hb_string("type")), 4);
END

TEST(validate_attributes_closest_match)
  ck_assert(hb_string_equals(closest("sumbit", "reset", "submit"), hb_string("submit")));
  ck_assert(hb_string_is_null(closest("gid", "id", "")));
  ck_assert(hb_string_is_null(closest("variant", "value", "title")));
  ck_assert(hb_string_is_null(closest("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "id", "type")));
END

TEST(validate_attributes_frees_its_warnings)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;

  options.validate_attributes = true;
  options.warnings = hb_array_pointer_new(1, &allocator);

  AST_DOCUMENT_NODE_T* document =
    herb_parse("<input plceholder=\"Name\" variant href=\"/\" type=\"foo\" size=\"\">", &options, &allocator);

  ck_assert_int_eq(hb_array_size(options.warnings), 5);

  const UNKNOWN_ATTRIBUTE_WARNING_T* warning = hb_array_pointer_get(options.warnings, 0);

  ck_assert_int_eq(warning->base.type, UNKNOWN_ATTRIBUTE_WARNING);
  ck_assert(hb_string_equals(warning->suggestion, hb_string("placeholder")));

  warnings_free(&options.warnings, &allocator);
  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(validate_attributes_without_a_warnings_array)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;

  options.validate_attributes = true;

  AST_DOCUMENT_NODE_T* document = herb_parse("<input foo>", &options, &allocator);

  ck_assert_ptr_nonnull(document);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TCase* validate_attributes_tests(void) {
  TCase* validate_attributes = tcase_create("Validate Attributes");

  tcase_add_test(validate_attributes, validate_attributes_checks_names);
  tcase_add_test(validate_attributes, validate_attributes_checks_whole_numbers);
  tcase_add_test(validate_attributes, validate_attributes_checks_numbers);
  tcase_add_test(validate_attributes, validate_attributes_checks_value_kinds);
  tcase_add_test(validate_attributes, validate_attributes_string_distance);
  tcase_add_test(validate_attributes, validate_attributes_closest_match);
  tcase_add_test(validate_attributes, validate_attributes_frees_its_warnings);
  tcase_add_test(validate_attributes, validate_attributes_without_a_warnings_array);

  return validate_attributes;
}
