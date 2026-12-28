#ifndef TAG_HELPER_SOURCES_H
#define TAG_HELPER_SOURCES_H

#include "../../lib/hb_allocator.h"
#include "tag_helper_handler.h"

#include <prism.h>
#include <stdbool.h>
#include <stddef.h>

extern const tag_helper_handler_T link_to_handler;

bool detect_link_to(pm_call_node_t* call_node, pm_parser_t* parser);
bool is_route_helper_node(pm_node_t* node, pm_parser_t* parser);
char* extract_link_to_href(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator);
char* wrap_in_url_for(const char* source, size_t source_length, hb_allocator_T* allocator);

char* extract_turbo_frame_tag_id(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator);

char* extract_image_tag_src(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator);
bool image_tag_source_is_url(const char* source, size_t length);
char* wrap_in_image_path(const char* source, size_t source_length, const char* path_options, hb_allocator_T* allocator);

char* extract_javascript_include_tag_src(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator);
bool javascript_include_tag_source_is_url(const char* source, size_t length);
char* wrap_in_javascript_path(
  const char* source,
  size_t source_length,
  const char* path_options,
  hb_allocator_T* allocator
);

bool stylesheet_link_tag_source_is_url(const char* source, size_t length);
char* wrap_in_stylesheet_path(
  const char* source,
  size_t source_length,
  const char* path_options,
  hb_allocator_T* allocator
);

#endif
