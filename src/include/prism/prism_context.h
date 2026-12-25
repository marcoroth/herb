#ifndef HERB_PRISM_CONTEXT_H
#define HERB_PRISM_CONTEXT_H

#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../lib/hb_buffer.h"
#include <prism.h>
#include <stdbool.h>

typedef struct {
  pm_arena_t* arena;
  pm_parser_t* parser;
  pm_options_t* pm_opts;
  pm_node_t* root;
  hb_buffer_T ruby_buf;

  bool has_structural;
  pm_arena_t* structural_arena;
  pm_parser_t* structural_parser;
  pm_options_t* structural_pm_opts;
  pm_node_t* structural_root;
  hb_buffer_T structural_buf;
  hb_array_T* conditionals_without_bodies;

  hb_allocator_T* allocator;
  hb_arena_cleanup_T cleanup;
} herb_prism_context_T;

static inline void herb_prism_context_free(herb_prism_context_T* context) {
  if (!context) { return; }

  hb_arena_cleanup_cancel(&context->cleanup);

  if (context->parser) { pm_parser_free(context->parser); }
  if (context->arena) { pm_arena_free(context->arena); }
  if (context->pm_opts) { pm_options_free(context->pm_opts); }
  hb_buffer_free(&context->ruby_buf);

  if (context->has_structural) {
    if (context->structural_parser) { pm_parser_free(context->structural_parser); }
    if (context->structural_arena) { pm_arena_free(context->structural_arena); }
    if (context->structural_pm_opts) { pm_options_free(context->structural_pm_opts); }

    if (context->structural_buf.value) { hb_buffer_free(&context->structural_buf); }
  }

  hb_array_free(&context->conditionals_without_bodies);

  hb_allocator_dealloc(context->allocator, context);
}

#endif
