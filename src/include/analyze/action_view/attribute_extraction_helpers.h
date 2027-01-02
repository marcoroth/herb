#ifndef ATTRIBUTE_EXTRACTION_HELPERS_H
#define ATTRIBUTE_EXTRACTION_HELPERS_H

#include "../../lib/hb_allocator.h"
#include "helper_registry.h"
#include "tag_helper_handler.h"
#include "tag_helpers.h"

#include <prism.h>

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
  hb_allocator_T* allocator
);

hb_array_T* extract_html_attributes_from_keyword_hash(
  pm_keyword_hash_node_t* keyword_hash,
  const helper_registry_entry_T* helper,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

bool call_folds_heredocs(
  const pm_call_node_t* call_node,
  const char* helper_name,
  const uint8_t* source,
  hb_allocator_T* allocator
);

bool link_to_resolves_at_render_time(pm_call_node_t* call_node, const uint8_t* source, hb_allocator_T* allocator);

char* extract_dynamic_option_as_receiver(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char* option_name,
  hb_allocator_T* allocator
);

void resolve_nonce_attribute(hb_array_T* attributes, hb_allocator_T* allocator);

bool has_html_attributes_in_call(pm_call_node_t* call_node);
escape_option_T extract_escape_option(pm_call_node_t* call_node, bool ignores_nil);

hb_array_T* extract_html_attributes_from_call_node(
  pm_call_node_t* call_node,
  const tag_helper_handler_T* handler,
  const uint8_t* source,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  hb_allocator_T* allocator
);

#endif
