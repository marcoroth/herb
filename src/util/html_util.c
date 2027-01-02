#include "../include/util/html_util.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/util/html_elements.h"

#include <ctype.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

bool is_void_element(hb_string_T tag_name) {
  if (hb_string_is_empty(tag_name)) { return false; }

  for (size_t i = 0; i < sizeof(void_tags) / sizeof(void_tags[0]); i++) {
    if (hb_string_equals_case_insensitive(tag_name, void_tags[i])) { return true; }
  }

  return false;
}

bool is_whitespace_preserving_element(hb_string_T tag_name) {
  if (hb_string_is_empty(tag_name)) { return false; }

  for (size_t i = 0; i < sizeof(whitespace_preserving_tags) / sizeof(whitespace_preserving_tags[0]); i++) {
    if (hb_string_equals_case_insensitive(tag_name, whitespace_preserving_tags[i])) { return true; }
  }

  return false;
}

bool is_action_view_boolean_attribute(hb_string_T attribute_name) {
  if (hb_string_is_empty(attribute_name)) { return false; }

  for (size_t i = 0; i < sizeof(action_view_boolean_attributes) / sizeof(action_view_boolean_attributes[0]); i++) {
    if (hb_string_equals(attribute_name, action_view_boolean_attributes[i])) { return true; }
  }

  return false;
}

static bool name_list_contains(html_name_list_T list, hb_string_T name) {
  for (size_t i = 0; i < list.count; i++) {
    if (hb_string_equals_case_insensitive(name, list.names[i])) { return true; }
  }

  return false;
}

bool should_implicitly_close(const html_optional_end_tag_T* optional_end_tag, hb_string_T next_tag_name) {
  if (optional_end_tag->not_before.count > 0) {
    return !name_list_contains(optional_end_tag->not_before, next_tag_name);
  }

  return name_list_contains(optional_end_tag->before, next_tag_name)
      || name_list_contains(optional_end_tag->invalid_before, next_tag_name);
}

bool parent_closes_element(const html_optional_end_tag_T* optional_end_tag, hb_string_T parent_close_tag_name) {
  return name_list_contains(optional_end_tag->at_end_of, parent_close_tag_name)
      || name_list_contains(optional_end_tag->invalid_at_end_of, parent_close_tag_name);
}

static bool is_custom_element_name(hb_string_T tag_name) {
  return !hb_string_is_empty(tag_name) && memchr(tag_name.data, '-', tag_name.length) != NULL;
}

bool requires_end_tag_before(const html_optional_end_tag_T* optional_end_tag, hb_string_T next_tag_name) {
  return name_list_contains(optional_end_tag->invalid_before, next_tag_name);
}

bool requires_end_tag_at_end_of(const html_optional_end_tag_T* optional_end_tag, hb_string_T parent_tag_name) {
  if (name_list_contains(optional_end_tag->invalid_at_end_of, parent_tag_name)) { return true; }
  if (optional_end_tag->not_at_end_of.count == 0) { return false; }

  return name_list_contains(optional_end_tag->not_at_end_of, parent_tag_name)
      || is_custom_element_name(parent_tag_name);
}

/**
 * @brief Creates a closing HTML tag string like "</tag_name>"
 *
 * @param tag_name The name of the HTML tag to be enclosed in a closing tag
 * @return A newly allocated string containing the closing tag, or NULL if memory allocation fails
 * @note The caller is responsible for freeing the returned string
 *
 * Example:
 * @code
 * hb_string_T tag = html_closing_tag_string(hb_string("div"));
 *
 * printf("%.*s\n", tag.length, tag.data); // Prints: </div>
 * free(tag.data);
 * @endcode
 */
hb_string_T html_closing_tag_string(hb_string_T tag_name, struct hb_allocator* allocator) {
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, tag_name.length + 3, allocator);

  hb_buffer_append_char(&buffer, '<');
  hb_buffer_append_char(&buffer, '/');
  hb_buffer_append_string(&buffer, tag_name);
  hb_buffer_append_char(&buffer, '>');

  return hb_string(buffer.value);
}

/**
 * @brief Creates a self-closing HTML tag string like "<tag_name />"
 *
 * @param tag_name The name of the HTML tag to be enclosed in a self-closing tag
 * @return A newly allocated string containing the self-closing tag, or NULL if memory allocation fails
 * @note The caller is responsible for freeing the returned string
 *
 * Example:
 * @code
 * hb_string_T tag = html_self_closing_tag_string(hb_string("br"));
 * printf("%.*s\n", tag.length, tag.data); // Prints: <br />
 * free(tag);
 * @endcode
 */
hb_string_T html_self_closing_tag_string(hb_string_T tag_name, struct hb_allocator* allocator) {
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, tag_name.length + 4, allocator);

  hb_buffer_append_char(&buffer, '<');
  hb_buffer_append_string(&buffer, tag_name);
  hb_buffer_append_char(&buffer, ' ');
  hb_buffer_append_char(&buffer, '/');
  hb_buffer_append_char(&buffer, '>');

  return hb_string(buffer.value);
}
