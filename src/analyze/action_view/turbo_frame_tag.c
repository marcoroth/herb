#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_buffer.h"

#include <prism.h>
#include <stdbool.h>
#include <string.h>

size_t count_turbo_frame_tag_ids(pm_call_node_t* call_node) {
  if (!call_node || !call_node->arguments) { return 0; }

  pm_node_list_t* arguments = &call_node->arguments->arguments;
  if (arguments->size == 0) { return 0; }

  pm_node_t* last_argument = arguments->nodes[arguments->size - 1];
  bool ends_with_options = last_argument->type == PM_KEYWORD_HASH_NODE || last_argument->type == PM_HASH_NODE;

  return ends_with_options ? arguments->size - 1 : arguments->size;
}

bool turbo_frame_tag_id_is_static(pm_call_node_t* call_node) {
  size_t ids_count = count_turbo_frame_tag_ids(call_node);

  for (size_t index = 0; index < ids_count; index++) {
    pm_node_t* id = call_node->arguments->arguments.nodes[index];

    if (id->type != PM_STRING_NODE && id->type != PM_SYMBOL_NODE) { return false; }
  }

  return true;
}

static bool evaluates_to_string(pm_node_t* node, pm_parser_t* parser) {
  if (node->type == PM_INTERPOLATED_STRING_NODE) { return true; }
  if (node->type != PM_CALL_NODE) { return false; }

  pm_call_node_t* call = (pm_call_node_t*) node;
  if (call->receiver || !call->arguments) { return false; }

  const pm_constant_t* name = pm_parser_constant(parser, call->name);

  return name && pm_constant_length(name) == 6 && strncmp((const char*) pm_constant_start(name), "dom_id", 6) == 0;
}

static void append_static_id(hb_buffer_T* buffer, pm_node_t* id) {
  const pm_string_t* value =
    id->type == PM_STRING_NODE ? &((pm_string_node_t*) id)->unescaped : &((pm_symbol_node_t*) id)->unescaped;

  hb_buffer_append_with_length(buffer, (const char*) pm_string_source(value), pm_string_length(value));
}

static void append_id_source(hb_buffer_T* buffer, pm_node_t* id, pm_parser_t* parser) {
  const char* source = (const char*) (pm_parser_start(parser) + id->location.start);

  hb_buffer_append_with_length(buffer, source, id->location.length);
}

char* extract_turbo_frame_tag_id(pm_call_node_t* call_node, pm_parser_t* parser, hb_allocator_T* allocator) {
  if (!call_node) { return NULL; }

  size_t ids_count = count_turbo_frame_tag_ids(call_node);
  pm_node_t** ids = ids_count > 0 ? call_node->arguments->arguments.nodes : NULL;
  bool is_static = turbo_frame_tag_id_is_static(call_node);
  bool needs_wrapper = !is_static && !(ids_count == 1 && evaluates_to_string(ids[0], parser));

  hb_buffer_T buffer;
  if (!hb_buffer_init(&buffer, 64, allocator)) { return NULL; }

  if (needs_wrapper) { hb_buffer_append(&buffer, "::Herb::Engine.turbo_frame_id("); }

  for (size_t index = 0; index < ids_count; index++) {
    if (index > 0) { hb_buffer_append(&buffer, is_static ? "_" : ", "); }

    if (is_static) {
      append_static_id(&buffer, ids[index]);
    } else {
      append_id_source(&buffer, ids[index], parser);
    }
  }

  if (needs_wrapper) { hb_buffer_append(&buffer, ")"); }

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));
  hb_buffer_free(&buffer);

  return result;
}
