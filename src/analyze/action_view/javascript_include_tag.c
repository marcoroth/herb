#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_buffer.h"
#include "../../include/prism/prism_helpers.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

char* extract_javascript_include_tag_src(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator) {

  if (!call_node || !call_node->arguments) { return NULL; }

  pm_arguments_node_t* arguments = call_node->arguments;
  if (!arguments->arguments.size) { return NULL; }

  pm_node_t* first_argument = arguments->arguments.nodes[0];

  if (herb_prism_is_static_string(first_argument)) { return herb_prism_static_string_value(first_argument, allocator); }

  const uint8_t* source = pm_parser_start(parser);
  return hb_allocator_strndup(
    allocator,
    (const char*) (source + first_argument->location.start),
    first_argument->location.length
  );
}

bool javascript_include_tag_source_is_url(const char* source, size_t length) {
  if (!source || length == 0) { return false; }

  if (length >= 2 && source[0] == '/' && source[1] == '/') { return true; }
  if (strstr(source, "://") != NULL) { return true; }

  return false;
}

char* wrap_in_javascript_path(
  const char* source,
  size_t source_length,
  const char* path_options,
  hb_allocator_T* allocator
) {
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, source_length + 32, allocator);

  hb_buffer_append(&buffer, "javascript_path(");
  hb_buffer_append_with_length(&buffer, source, source_length);

  if (path_options && strlen(path_options) > 0) {
    hb_buffer_append(&buffer, ", ");
    hb_buffer_append(&buffer, path_options);
  }

  hb_buffer_append(&buffer, ")");

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));
  hb_buffer_free(&buffer);

  return result;
}
