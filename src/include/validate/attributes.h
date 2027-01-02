#ifndef HERB_VALIDATE_ATTRIBUTES_H
#define HERB_VALIDATE_ATTRIBUTES_H

#include "../ast/ast_nodes.h"
#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../lib/hb_string.h"

typedef enum {
  HERB_ATTRIBUTE_VALUE_NONE,
  HERB_ATTRIBUTE_VALUE_STATIC,
  HERB_ATTRIBUTE_VALUE_DYNAMIC,
} herb_attribute_value_kind_T;

typedef enum {
  HERB_ATTRIBUTE_VALID,
  HERB_ATTRIBUTE_UNDETERMINED,
  HERB_ATTRIBUTE_UNKNOWN,
  HERB_ATTRIBUTE_MISPLACED,
  HERB_ATTRIBUTE_INVALID_VALUE,
} herb_attribute_verdict_T;

herb_attribute_verdict_T herb_check_attribute(
  hb_string_T tag_name,
  hb_string_T attribute_name,
  herb_attribute_value_kind_T value_kind,
  hb_string_T value
);

void herb_validate_attributes(const AST_DOCUMENT_NODE_T* document, hb_array_T* warnings, hb_allocator_T* allocator);

void herb_validate_attribute(
  hb_string_T tag_name,
  hb_string_T attribute_name,
  herb_attribute_value_kind_T value_kind,
  hb_string_T value,
  hb_array_T* warnings,
  hb_allocator_T* allocator
);

#endif
