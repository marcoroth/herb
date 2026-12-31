#include "../../src/include/herb.h"
#include "../../src/include/util/html_attributes.h"
#include "../../src/include/util/html_element_info.h"
#include "../../src/include/util/html_util.h"
#include "../../src/include/lib/hb_allocator.h"
#include "include/test.h"
#include <stdio.h>

TEST(html_util_html_closing_tag_string)
  hb_allocator_T alloc;
  hb_allocator_init(&alloc, HB_ALLOCATOR_ARENA);

  ck_assert(hb_string_equals(html_closing_tag_string((hb_string_T) { .data = NULL, .length = 0 }, &alloc), hb_string("</>")));
  ck_assert(hb_string_equals(html_closing_tag_string(hb_string(""), &alloc), hb_string("</>")));
  ck_assert(hb_string_equals(html_closing_tag_string(hb_string(" "), &alloc), hb_string("</ >")));
  ck_assert(hb_string_equals(html_closing_tag_string(hb_string("div"), &alloc), hb_string("</div>")));

  ck_assert(hb_string_equals(
    html_closing_tag_string(hb_string("somelongerstring"), &alloc),
    hb_string("</somelongerstring>")
  ));

  hb_allocator_destroy(&alloc);
END

TEST(html_util_html_self_closing_tag_string)
  hb_allocator_T alloc;
  hb_allocator_init(&alloc, HB_ALLOCATOR_ARENA);

  ck_assert(hb_string_equals(html_self_closing_tag_string((hb_string_T) { .data = NULL, .length = 0 }, &alloc), hb_string("< />")));
  ck_assert(hb_string_equals(html_self_closing_tag_string(hb_string(""), &alloc), hb_string("< />")));
  ck_assert(hb_string_equals(html_self_closing_tag_string(hb_string(" "), &alloc), hb_string("<  />")));
  ck_assert(hb_string_equals(html_self_closing_tag_string(hb_string("br"), &alloc), hb_string("<br />")));
  ck_assert(hb_string_equals(html_self_closing_tag_string(hb_string("somelongerstring"), &alloc), hb_string("<somelongerstring />")));

  hb_allocator_destroy(&alloc);
END

TEST(html_util_is_whitespace_preserving_element)
  ck_assert(is_whitespace_preserving_element(hb_string("pre")));
  ck_assert(is_whitespace_preserving_element(hb_string("textarea")));
  ck_assert(is_whitespace_preserving_element(hb_string("script")));
  ck_assert(is_whitespace_preserving_element(hb_string("style")));
  ck_assert(is_whitespace_preserving_element(hb_string("iframe")));
  ck_assert(is_whitespace_preserving_element(hb_string("xmp")));
  ck_assert(is_whitespace_preserving_element(hb_string("noembed")));
  ck_assert(is_whitespace_preserving_element(hb_string("noframes")));
  ck_assert(is_whitespace_preserving_element(hb_string("plaintext")));
  ck_assert(is_whitespace_preserving_element(hb_string("listing")));
  ck_assert(is_whitespace_preserving_element(hb_string("PRE")));

  ck_assert(!is_whitespace_preserving_element((hb_string_T) { .data = NULL, .length = 0 }));
  ck_assert(!is_whitespace_preserving_element(hb_string("")));
  ck_assert(!is_whitespace_preserving_element(hb_string("div")));
  ck_assert(!is_whitespace_preserving_element(hb_string("prefix")));
END

TEST(html_util_html_attribute_find)
  const html_attribute_T* policy = html_attribute_find(hb_string("A"), hb_string("ReferrerPolicy"));

  ck_assert(policy != NULL);
  ck_assert(hb_string_equals(policy->name, hb_string("referrerpolicy")));
  ck_assert(hb_string_equals(policy->value_type, hb_string("referrer_policy")));
  ck_assert_int_eq(policy->type, HTML_ATTRIBUTE_TYPE_ENUM);
  ck_assert_int_eq(policy->values_count, 9);
  ck_assert(hb_string_equals(policy->values[1], hb_string("no-referrer")));
  ck_assert(!policy->deprecated);
  ck_assert(!policy->experimental);
  ck_assert(html_attribute_find(hb_string("iframe"), hb_string("credentialless"))->experimental);

  ck_assert_int_eq(html_attribute_find(hb_string("audio"), hb_string("loop"))->type, HTML_ATTRIBUTE_TYPE_BOOLEAN);
  ck_assert_int_eq(html_attribute_find(hb_string("marquee"), hb_string("loop"))->type, HTML_ATTRIBUTE_TYPE_STRING);
  ck_assert(html_attribute_find(hb_string("table"), hb_string("bgcolor"))->deprecated);

  ck_assert(hb_string_equals(html_attribute_find(hb_string("a"), hb_string("rel"))->value_type, hb_string("link_relation")));
  ck_assert(hb_string_equals(html_attribute_find(hb_string("div"), hb_string("rel"))->value_type, hb_string("string")));
  ck_assert(hb_string_equals(html_attribute_find(hb_string("my-element"), hb_string("aria-describedby"))->value_type, hb_string("ids")));

  ck_assert(html_attribute_find(hb_string("div"), hb_string("href")) == NULL);
  ck_assert(html_attribute_find(hb_string("div"), hb_string("")) == NULL);
  ck_assert(html_attribute_find((hb_string_T) { .data = NULL, .length = 0 }, hb_string("class")) == NULL);
END

TEST(html_util_is_action_view_boolean_attribute)
  ck_assert(is_action_view_boolean_attribute(hb_string("disabled")));
  ck_assert(is_action_view_boolean_attribute(hb_string("hidden")));
  ck_assert(is_action_view_boolean_attribute(hb_string("sortable")));
  ck_assert(!is_action_view_boolean_attribute(hb_string("SORTABLE")));
  ck_assert(is_action_view_boolean_attribute(hb_string("indeterminate")));
  ck_assert(!is_action_view_boolean_attribute(hb_string("webkitdirectory")));
  ck_assert(!is_action_view_boolean_attribute(hb_string("class")));
END

TEST(html_util_html_element_info_find)
  const html_element_info_T* button = html_element_info_find(hb_string("BUTTON"));

  ck_assert(button != NULL);
  ck_assert(hb_string_equals(button->name, hb_string("button")));
  ck_assert(button->restricts_content);
  ck_assert(button->categories & HTML_CATEGORY_INTERACTIVE);
  ck_assert_int_eq(button->content.categories, HTML_CATEGORY_PHRASING);
  ck_assert_int_eq(button->content.forbidden_categories, HTML_CATEGORY_INTERACTIVE);
  ck_assert(button->content.text);
  ck_assert(!button->content.transparent);

  const html_element_info_T* list = html_element_info_find(hb_string("ul"));

  ck_assert_int_eq(list->content.categories, HTML_CATEGORY_SCRIPT_SUPPORTING);
  ck_assert_int_eq(list->content.elements.count, 1);
  ck_assert(hb_string_equals(list->content.elements.names[0], hb_string("li")));
  ck_assert(!list->content.text);

  const html_element_info_T* division = html_element_info_find(hb_string("div"));

  ck_assert_int_eq(division->content_conditions_count, 2);
  ck_assert(hb_string_equals(division->content_conditions[0].parents.names[0], hb_string("dl")));
  ck_assert_int_eq(division->content_conditions[1].ancestors.count, 3);
  ck_assert(division->content_conditions[1].content.transparent);

  ck_assert_int_eq(html_element_info_find(hb_string("img"))->conditional_categories, HTML_CATEGORY_INTERACTIVE);
  ck_assert(html_element_info_find(hb_string("br"))->restricts_content);
  ck_assert(!html_element_info_find(hb_string("svg"))->restricts_content);
  ck_assert(html_element_info_find(hb_string("my-element")) == NULL);
  ck_assert(html_element_info_find(hb_string("")) == NULL);
END

TCase* html_util_tests(void) {
  TCase* html_util = tcase_create("HTML Util");

  tcase_add_test(html_util, html_util_html_closing_tag_string);
  tcase_add_test(html_util, html_util_html_closing_tag_string);
  tcase_add_test(html_util, html_util_html_self_closing_tag_string);
  tcase_add_test(html_util, html_util_is_whitespace_preserving_element);
  tcase_add_test(html_util, html_util_html_attribute_find);
  tcase_add_test(html_util, html_util_is_action_view_boolean_attribute);
  tcase_add_test(html_util, html_util_html_element_info_find);

  return html_util;
}
