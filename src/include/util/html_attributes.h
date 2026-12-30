#ifndef HERB_HTML_ATTRIBUTES_H
#define HERB_HTML_ATTRIBUTES_H

#include "../lib/hb_string.h"

#include <stdbool.h>
#include <stddef.h>

typedef enum {
  HTML_ATTRIBUTE_TYPE_STRING,
  HTML_ATTRIBUTE_TYPE_BOOLEAN,
  HTML_ATTRIBUTE_TYPE_NUMBER,
  HTML_ATTRIBUTE_TYPE_ENUM,
} html_attribute_type_T;

typedef struct HTML_ATTRIBUTE_STRUCT {
  hb_string_T name;
  html_attribute_type_T type;
  hb_string_T value_type;
  const hb_string_T* values;
  size_t values_count;
  bool deprecated;
  bool experimental;
} html_attribute_T;

/**
 * Looks up an attribute as it applies to an element. Attributes specific to the
 * element take precedence over global attributes with the same name.
 *
 * @return The attribute, or NULL when HTML doesn't define it for the element
 */
const html_attribute_T* html_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);

#endif
