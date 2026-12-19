#ifndef ATTRIBUTE_EXTRACTION_HELPERS_H
#define ATTRIBUTE_EXTRACTION_HELPERS_H

#include "../../lib/hb_allocator.h"
#include "tag_helper_handler.h"
#include "tag_helpers.h"

#include <prism.h>

AST_NODE_T* extract_html_attribute_from_assoc(
  pm_assoc_node_t* assoc,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

hb_array_T* extract_html_attributes_from_keyword_hash(
  pm_keyword_hash_node_t* kw_hash,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

void resolve_nonce_attribute(hb_array_T* attributes, hb_allocator_T* allocator);

bool has_html_attributes_in_call(pm_call_node_t* call_node);

hb_array_T* extract_html_attributes_from_call_node(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

bool call_has_attribute_splat(pm_call_node_t* call_node, hb_allocator_T* allocator);

bool call_attribute_entries_supported(pm_call_node_t* call_node);
bool call_arguments_have_heredoc(pm_call_node_t* call_node);

AST_NODE_T* create_helper_option_node(
  const char* role,
  const char* key,
  const char* key_type,
  const char* value,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
);

hb_array_T* extract_helper_attributes_from_call_node(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

#endif
