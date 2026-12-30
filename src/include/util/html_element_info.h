#ifndef HERB_HTML_ELEMENT_INFO_H
#define HERB_HTML_ELEMENT_INFO_H

#include "../lib/hb_string.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef enum {
  HTML_CATEGORY_METADATA = 1 << 0,
  HTML_CATEGORY_FLOW = 1 << 1,
  HTML_CATEGORY_SECTIONING = 1 << 2,
  HTML_CATEGORY_HEADING = 1 << 3,
  HTML_CATEGORY_PHRASING = 1 << 4,
  HTML_CATEGORY_EMBEDDED = 1 << 5,
  HTML_CATEGORY_INTERACTIVE = 1 << 6,
  HTML_CATEGORY_PALPABLE = 1 << 7,
  HTML_CATEGORY_SCRIPT_SUPPORTING = 1 << 8,
  HTML_CATEGORY_LISTED = 1 << 9,
  HTML_CATEGORY_LABELABLE = 1 << 10,
  HTML_CATEGORY_SUBMITTABLE = 1 << 11,
  HTML_CATEGORY_RESETTABLE = 1 << 12,
  HTML_CATEGORY_FORM_ASSOCIATED = 1 << 13,
} html_category_T;

typedef struct HTML_NAME_LIST_STRUCT {
  const hb_string_T* names;
  size_t count;
} html_name_list_T;

/**
 * What an element may contain. Categories and elements apply to its direct children, the
 * forbidden ones to all descendants. Transparent content also allows what the parent allows.
 * Categories are combinations of `html_category_T` flags.
 */
typedef struct HTML_CONTENT_MODEL_STRUCT {
  uint16_t categories;
  uint16_t forbidden_categories;
  html_name_list_T elements;
  html_name_list_T forbidden_elements;
  bool text;
  bool transparent;
} html_content_model_T;

/**
 * A content model that applies in place of the usual one below one of the parents or ancestors.
 */
typedef struct HTML_CONTENT_CONDITION_STRUCT {
  html_name_list_T parents;
  html_name_list_T ancestors;
  html_content_model_T content;
} html_content_condition_T;

typedef struct HTML_ELEMENT_INFO_STRUCT {
  hb_string_T name;
  uint16_t categories;
  uint16_t conditional_categories;
  bool is_void;
  bool deprecated;
  bool restricts_content;
  html_content_model_T content;
  const html_content_condition_T* content_conditions;
  size_t content_conditions_count;
} html_element_info_T;

/**
 * Looks up an element of HTML. Its content only applies when `restricts_content` is set.
 *
 * @return The element, or NULL when HTML doesn't define it
 */
const html_element_info_T* html_element_info_find(hb_string_T tag_name);

#endif
