#include "../include/analyze/analyzed_ruby.h"
#include "../include/lib/hb_string.h"
#include "../include/prism/prism_helpers.h"

#include <prism.h>
#include <string.h>

static void cleanup_analyzed_ruby(void* analyzed) {
  free_analyzed_ruby((analyzed_ruby_T*) analyzed);
}

analyzed_ruby_T* init_analyzed_ruby(hb_string_T source, const parser_options_T* options, hb_allocator_T* allocator) {
  analyzed_ruby_T* analyzed = malloc(sizeof(analyzed_ruby_T));

  if (!analyzed) { return NULL; }

  analyzed->arena = pm_arena_new();
  analyzed->parser = herb_prism_parser_new(analyzed->arena, (const uint8_t*) source.data, source.length, options);

  analyzed->root = pm_parse(analyzed->parser);
  analyzed->valid = (pm_parser_errors_size(analyzed->parser) == 0);
  analyzed->parsed = true;
  analyzed->if_node_count = 0;
  analyzed->elsif_node_count = 0;
  analyzed->else_node_count = 0;
  analyzed->end_count = 0;
  analyzed->block_node_count = 0;
  analyzed->block_closing_count = 0;
  analyzed->case_node_count = 0;
  analyzed->case_match_node_count = 0;
  analyzed->when_node_count = 0;
  analyzed->in_node_count = 0;
  analyzed->for_node_count = 0;
  analyzed->while_node_count = 0;
  analyzed->until_node_count = 0;
  analyzed->begin_node_count = 0;
  analyzed->rescue_node_count = 0;
  analyzed->ensure_node_count = 0;
  analyzed->unless_node_count = 0;
  analyzed->yield_node_count = 0;
  analyzed->then_keyword_count = 0;
  analyzed->unclosed_control_flow_count = 0;
  analyzed->control_type = CONTROL_TYPE_UNKNOWN;
  analyzed->control_type_detected = false;

  hb_allocator_register_cleanup(allocator, &analyzed->cleanup, cleanup_analyzed_ruby, analyzed);

  return analyzed;
}

void free_analyzed_ruby(analyzed_ruby_T* analyzed) {
  if (!analyzed) { return; }

  hb_arena_cleanup_cancel(&analyzed->cleanup);

  pm_parser_free(analyzed->parser);
  pm_arena_free(analyzed->arena);

  free(analyzed);
}

hb_string_T erb_keyword_from_analyzed_ruby(const analyzed_ruby_T* analyzed) {
  if (analyzed->end_count > 0) {
    return hb_string("`<% end %>`");
  } else if (analyzed->else_node_count > 0) {
    return hb_string("`<% else %>`");
  } else if (analyzed->elsif_node_count > 0) {
    return hb_string("`<% elsif %>`");
  } else if (analyzed->when_node_count > 0) {
    return hb_string("`<% when %>`");
  } else if (analyzed->in_node_count > 0) {
    return hb_string("`<% in %>`");
  } else if (analyzed->rescue_node_count > 0) {
    return hb_string("`<% rescue %>`");
  } else if (analyzed->ensure_node_count > 0) {
    return hb_string("`<% ensure %>`");
  }

  return HB_STRING_NULL;
}
