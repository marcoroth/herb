#ifndef HERB_HTML_UTIL_H
#define HERB_HTML_UTIL_H

#include "../lib/hb_string.h"
#include "html_element_info.h"
#include <stdbool.h>

struct hb_allocator;

bool is_void_element(hb_string_T tag_name);
bool is_whitespace_preserving_element(hb_string_T tag_name);
bool is_action_view_boolean_attribute(hb_string_T attribute_name);
bool should_implicitly_close(const html_optional_end_tag_T* optional_end_tag, hb_string_T next_tag_name);
bool parent_closes_element(const html_optional_end_tag_T* optional_end_tag, hb_string_T parent_close_tag_name);
bool requires_end_tag_before(const html_optional_end_tag_T* optional_end_tag, hb_string_T next_tag_name);
bool requires_end_tag_at_end_of(const html_optional_end_tag_T* optional_end_tag, hb_string_T parent_tag_name);

hb_string_T html_closing_tag_string(hb_string_T tag_name, struct hb_allocator* allocator);
hb_string_T html_self_closing_tag_string(hb_string_T tag_name, struct hb_allocator* allocator);

#endif
