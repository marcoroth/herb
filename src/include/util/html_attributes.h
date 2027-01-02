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

const html_attribute_T* html_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);
const html_attribute_T* html_global_attributes(size_t* count);
const html_attribute_T* html_element_attributes(hb_string_T tag_name, size_t* count);
size_t html_attribute_element_names(hb_string_T attribute_name, hb_string_T* names, size_t capacity);

#endif
