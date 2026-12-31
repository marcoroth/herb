#ifndef HERB_SVG_MATHML_H
#define HERB_SVG_MATHML_H

#include "../lib/hb_string.h"
#include "html_attributes.h"

#include <stdbool.h>

typedef struct FOREIGN_ELEMENT_INFO_STRUCT {
  hb_string_T name;
  bool deprecated;
} foreign_element_info_T;

/**
 * Looks up an element of SVG or MathML in any case, the way the HTML parser does. The name
 * of the result is written the way it is in the DOM.
 *
 * @return The element, or NULL when it isn't defined
 */
const foreign_element_info_T* svg_element_find(hb_string_T tag_name);
const foreign_element_info_T* mathml_element_find(hb_string_T tag_name);

/**
 * Looks up an attribute as it applies to an element of SVG or MathML, in any case. Attributes
 * specific to the element take precedence over global attributes with the same name.
 *
 * @return The attribute, or NULL when it isn't defined for the element
 */
const html_attribute_T* svg_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);
const html_attribute_T* mathml_attribute_find(hb_string_T tag_name, hb_string_T attribute_name);

#endif
