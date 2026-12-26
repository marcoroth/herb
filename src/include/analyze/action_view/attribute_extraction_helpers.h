#ifndef ATTRIBUTE_EXTRACTION_HELPERS_H
#define ATTRIBUTE_EXTRACTION_HELPERS_H

#include "../../lib/hb_allocator.h"
#include "tag_helper_handler.h"
#include "tag_helpers.h"

#include <prism.h>
#include <stdbool.h>

typedef enum {
  ESCAPE_ENABLED,
  ESCAPE_DISABLED,
  ESCAPE_DYNAMIC,
} escape_option_T;

AST_NODE_T* extract_html_attribute_from_assoc(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  bool skip_escape_option,
  hb_allocator_T* allocator
);

hb_array_T* extract_html_attributes_from_keyword_hash(
  pm_keyword_hash_node_t* kw_hash,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  bool skip_escape_option,
  hb_allocator_T* allocator
);

void resolve_nonce_attribute(hb_array_T* attributes, hb_allocator_T* allocator);

bool has_html_attributes_in_call(pm_call_node_t* call_node);
escape_option_T escape_option_from_value(const pm_node_t* value, bool ignores_nil);
escape_option_T extract_escape_option(pm_call_node_t* call_node, bool ignores_nil);

hb_array_T* extract_html_attributes_from_options(
  pm_node_t* options,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  bool skip_escape_option,
  hb_allocator_T* allocator
);

#endif
