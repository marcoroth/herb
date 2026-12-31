#ifndef HERB_SVG_MATHML_H
#define HERB_SVG_MATHML_H

#include "../lib/hb_string.h"
#include "html_attributes.h"

#include <stdbool.h>

typedef struct FOREIGN_ELEMENT_INFO_STRUCT {
  hb_string_T name;
  bool deprecated;
} foreign_element_info_T;

const foreign_element_info_T* svg_element_find(hb_string_T tag_name);
const foreign_element_info_T* mathml_element_find(hb_string_T tag_name);

const html_attribute_T* svg_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);
const html_attribute_T* mathml_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);

#endif
