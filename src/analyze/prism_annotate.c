#include "../include/analyze/prism_annotate.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/extract.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/parser/parser.h"
#include "../include/prism/herb_prism_node.h"
#include "../include/prism/prism_context.h"
#include "../include/prism/prism_helpers.h"
#include "../include/prism/prism_walk.h"
#include "../include/visitor.h"

#include <prism.h>
#include <prism/internal/comments.h>
#include <prism/internal/parser.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  uint32_t from;
  uint32_t to;
} content_range_T;

typedef struct {
  pm_parser_t* parser;
  pm_parser_t* structural_parser;
  hb_array_T* node_list;
  hb_array_T* structural_node_list;
  bool prism_nodes_deep;
  bool inside_synthetic_conditional;
  herb_prism_context_T* prism_context;
} prism_annotate_context_T;

typedef struct {
  hb_allocator_T allocator;
  hb_array_T tag_ranges;
  hb_array_T injected_newlines;
  hb_array_T content_ranges;
  hb_array_T node_list;
  hb_array_T structural_node_list;
  hb_arena_cleanup_T cleanup;
} prism_annotate_scratch_T;

static void collect_prism_nodes(pm_node_t* node, hb_array_T* list);

static void collect_from_statements(pm_statements_node_t* statements, hb_array_T* list) {
  if (!statements) { return; }

  for (size_t i = 0; i < statements->body.size; i++) {
    hb_array_pointer_append(list, statements->body.nodes[i]);
    collect_prism_nodes(statements->body.nodes[i], list);
  }
}

static void collect_clause(pm_node_t* clause, hb_array_T* list) {
  if (!clause) { return; }

  hb_array_pointer_append(list, clause);
  collect_prism_nodes(clause, list);
}

static int compare_prism_node_start(const void* left, const void* right) {
  const pm_node_t* left_node = *(const pm_node_t* const*) left;
  const pm_node_t* right_node = *(const pm_node_t* const*) right;

  if (left_node->location.start != right_node->location.start) {
    return left_node->location.start < right_node->location.start ? -1 : 1;
  }

  if (left_node->location.length != right_node->location.length) {
    return left_node->location.length > right_node->location.length ? -1 : 1;
  }

  return 0;
}

static void sort_prism_nodes(hb_array_T* list) {
  if (hb_array_size(list) < 2) { return; }

  qsort(list->items, hb_array_size(list), list->item_size, compare_prism_node_start);
}

static pm_visit_result_t collect_nested_prism_nodes(const pm_node_t* node, void* data) {
  switch (PM_NODE_TYPE(node)) {
    case PM_STATEMENTS_NODE: {
      collect_from_statements((pm_statements_node_t*) node, (hb_array_T*) data);
      return PM_VISIT_SKIP;
    }

    case PM_IF_NODE:
    case PM_UNLESS_NODE:
    case PM_WHILE_NODE:
    case PM_UNTIL_NODE:
    case PM_FOR_NODE:
    case PM_CASE_NODE:
    case PM_CASE_MATCH_NODE:
    case PM_BEGIN_NODE: {
      collect_prism_nodes((pm_node_t*) node, (hb_array_T*) data);
      return PM_VISIT_SKIP;
    }

    default: return PM_VISIT_DESCEND;
  }
}

static void collect_prism_nodes(pm_node_t* node, hb_array_T* list) {
  if (!node) { return; }

  switch (PM_NODE_TYPE(node)) {
    case PM_PROGRAM_NODE: {
      collect_from_statements(((pm_program_node_t*) node)->statements, list);
      break;
    }

    case PM_IF_NODE: {
      pm_if_node_t* if_node = (pm_if_node_t*) node;
      collect_from_statements(if_node->statements, list);

      if (if_node->subsequent && PM_NODE_TYPE(if_node->subsequent) == PM_IF_NODE) {
        collect_clause(if_node->subsequent, list);
      } else {
        collect_prism_nodes(if_node->subsequent, list);
      }

      break;
    }

    case PM_UNLESS_NODE: {
      pm_unless_node_t* unless_node = (pm_unless_node_t*) node;
      collect_from_statements(unless_node->statements, list);
      if (unless_node->else_clause) { collect_prism_nodes((pm_node_t*) unless_node->else_clause, list); }
      break;
    }

    case PM_ELSE_NODE: {
      collect_from_statements(((pm_else_node_t*) node)->statements, list);
      break;
    }

    case PM_WHILE_NODE: {
      collect_from_statements(((pm_while_node_t*) node)->statements, list);
      break;
    }

    case PM_UNTIL_NODE: {
      collect_from_statements(((pm_until_node_t*) node)->statements, list);
      break;
    }

    case PM_FOR_NODE: {
      collect_from_statements(((pm_for_node_t*) node)->statements, list);
      break;
    }

    case PM_CASE_NODE: {
      pm_case_node_t* case_node = (pm_case_node_t*) node;

      for (size_t i = 0; i < case_node->conditions.size; i++) {
        collect_clause(case_node->conditions.nodes[i], list);
      }

      if (case_node->else_clause) { collect_prism_nodes((pm_node_t*) case_node->else_clause, list); }
      break;
    }

    case PM_CASE_MATCH_NODE: {
      pm_case_match_node_t* case_match_node = (pm_case_match_node_t*) node;

      for (size_t i = 0; i < case_match_node->conditions.size; i++) {
        collect_clause(case_match_node->conditions.nodes[i], list);
      }

      if (case_match_node->else_clause) { collect_prism_nodes((pm_node_t*) case_match_node->else_clause, list); }
      break;
    }

    case PM_WHEN_NODE: {
      collect_from_statements(((pm_when_node_t*) node)->statements, list);
      break;
    }

    case PM_IN_NODE: {
      collect_from_statements(((pm_in_node_t*) node)->statements, list);
      break;
    }

    case PM_BEGIN_NODE: {
      pm_begin_node_t* begin_node = (pm_begin_node_t*) node;

      collect_from_statements(begin_node->statements, list);

      collect_clause((pm_node_t*) begin_node->rescue_clause, list);
      if (begin_node->else_clause) { collect_prism_nodes((pm_node_t*) begin_node->else_clause, list); }
      if (begin_node->ensure_clause) { collect_prism_nodes((pm_node_t*) begin_node->ensure_clause, list); }

      break;
    }

    case PM_RESCUE_NODE: {
      pm_rescue_node_t* rescue_node = (pm_rescue_node_t*) node;

      collect_from_statements(rescue_node->statements, list);

      collect_clause((pm_node_t*) rescue_node->subsequent, list);
      break;
    }

    case PM_ENSURE_NODE: {
      collect_from_statements(((pm_ensure_node_t*) node)->statements, list);
      break;
    }

    default: herb_prism_walk_children(node, collect_nested_prism_nodes, list); break;
  }
}

static token_T* get_content_token(const AST_NODE_T* node) {
  switch (node->type) {
    case AST_ERB_CONTENT_NODE: return ((AST_ERB_CONTENT_NODE_T*) node)->content;
    case AST_ERB_RENDER_NODE: return ((AST_ERB_RENDER_NODE_T*) node)->content;
    case AST_ERB_YIELD_NODE: return ((AST_ERB_YIELD_NODE_T*) node)->content;
    case AST_ERB_IF_NODE: return ((AST_ERB_IF_NODE_T*) node)->content;
    case AST_ERB_BLOCK_NODE: return ((AST_ERB_BLOCK_NODE_T*) node)->content;
    case AST_ERB_ITERATION_BLOCK_NODE: return ((AST_ERB_ITERATION_BLOCK_NODE_T*) node)->content;
    case AST_ERB_CASE_NODE: return ((AST_ERB_CASE_NODE_T*) node)->content;
    case AST_ERB_CASE_MATCH_NODE: return ((AST_ERB_CASE_MATCH_NODE_T*) node)->content;
    case AST_ERB_WHILE_NODE: return ((AST_ERB_WHILE_NODE_T*) node)->content;
    case AST_ERB_UNTIL_NODE: return ((AST_ERB_UNTIL_NODE_T*) node)->content;
    case AST_ERB_FOR_NODE: return ((AST_ERB_FOR_NODE_T*) node)->content;
    case AST_ERB_BEGIN_NODE: return ((AST_ERB_BEGIN_NODE_T*) node)->content;
    case AST_ERB_UNLESS_NODE: return ((AST_ERB_UNLESS_NODE_T*) node)->content;
    case AST_ERB_WHEN_NODE: return ((AST_ERB_WHEN_NODE_T*) node)->content;
    case AST_ERB_IN_NODE: return ((AST_ERB_IN_NODE_T*) node)->content;
    case AST_ERB_RESCUE_NODE: return ((AST_ERB_RESCUE_NODE_T*) node)->content;
    default: return NULL;
  }
}

static void set_prism_node(AST_NODE_T* node, herb_prism_node_T prism_ref) {
  switch (node->type) {
    case AST_ERB_CONTENT_NODE: ((AST_ERB_CONTENT_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_RENDER_NODE: ((AST_ERB_RENDER_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_YIELD_NODE: ((AST_ERB_YIELD_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_IF_NODE: ((AST_ERB_IF_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_BLOCK_NODE: ((AST_ERB_BLOCK_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_ITERATION_BLOCK_NODE: ((AST_ERB_ITERATION_BLOCK_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_CASE_NODE: ((AST_ERB_CASE_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_CASE_MATCH_NODE: ((AST_ERB_CASE_MATCH_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_WHILE_NODE: ((AST_ERB_WHILE_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_UNTIL_NODE: ((AST_ERB_UNTIL_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_FOR_NODE: ((AST_ERB_FOR_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_BEGIN_NODE: ((AST_ERB_BEGIN_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_UNLESS_NODE: ((AST_ERB_UNLESS_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_WHEN_NODE: ((AST_ERB_WHEN_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_IN_NODE: ((AST_ERB_IN_NODE_T*) node)->prism_node = prism_ref; break;
    case AST_ERB_RESCUE_NODE: ((AST_ERB_RESCUE_NODE_T*) node)->prism_node = prism_ref; break;
    default: break;
  }
}

static const token_T* conditional_tag_opening(const AST_NODE_T* node) {
  switch (node->type) {
    case AST_ERB_IF_NODE: return ((AST_ERB_IF_NODE_T*) node)->tag_opening;
    case AST_ERB_UNLESS_NODE: return ((AST_ERB_UNLESS_NODE_T*) node)->tag_opening;
    default: return NULL;
  }
}

static bool is_synthetic_conditional(const AST_NODE_T* node) {
  const token_T* tag_opening = conditional_tag_opening(node);
  const token_T* content = get_content_token(node);

  if (!tag_opening || !content) { return false; }

  return range_length(tag_opening->range) == 0 && range_length(content->range) > 0;
}

static const pm_node_t* conditional_predicate(const pm_node_t* node) {
  switch (PM_NODE_TYPE(node)) {
    case PM_IF_NODE: return ((const pm_if_node_t*) node)->predicate;
    case PM_UNLESS_NODE: return ((const pm_unless_node_t*) node)->predicate;
    default: return NULL;
  }
}

static bool is_within_range(const pm_node_t* node, range_T range) {
  return node->location.start >= range.from && herb_prism_location_end(node->location) <= range.to;
}

static void remove_conditional_bodies(pm_node_t* node) {
  if (PM_NODE_TYPE_P(node, PM_UNLESS_NODE)) {
    ((pm_unless_node_t*) node)->statements = NULL;
    return;
  }

  pm_if_node_t* if_node = (pm_if_node_t*) node;
  if_node->statements = NULL;

  if (if_node->subsequent && PM_NODE_TYPE_P(if_node->subsequent, PM_ELSE_NODE)) {
    ((pm_else_node_t*) if_node->subsequent)->statements = NULL;
  }
}

static size_t prism_node_start(hb_array_T* node_list, size_t index) {
  pm_node_t* prism_node = hb_array_pointer_get(node_list, index);

  return prism_node->location.start;
}

static size_t first_prism_node_from(hb_array_T* node_list, uint32_t offset) {
  size_t low = 0;
  size_t high = hb_array_size(node_list);

  while (low < high) {
    size_t middle = low + (high - low) / 2;

    if (prism_node_start(node_list, middle) < offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

static herb_prism_node_T prism_node_reference(pm_parser_t* parser, pm_node_t* prism_node, range_T range) {
  uint32_t prism_start = prism_node->location.start;
  uint32_t prism_end = (uint32_t) herb_prism_location_end(prism_node->location);

  return (herb_prism_node_T) {
    .node = prism_node,
    .parser = parser,
    .source_start = prism_start < range.from ? prism_start : range.from,
    .source_end = prism_end > range.to ? prism_end : range.to,
  };
}

static herb_prism_node_T find_prism_node_for_synthetic_conditional(
  pm_parser_t* parser,
  hb_array_T* node_list,
  const AST_NODE_T* node
) {
  range_T condition_range = get_content_token(node)->range;
  size_t index = first_prism_node_from(node_list, conditional_tag_opening(node)->range.from);

  for (; index < hb_array_size(node_list) && prism_node_start(node_list, index) < condition_range.to; index++) {
    pm_node_t* prism_node = hb_array_pointer_get(node_list, index);
    const pm_node_t* predicate = conditional_predicate(prism_node);

    if (predicate && is_within_range(predicate, condition_range)) {
      return prism_node_reference(parser, prism_node, condition_range);
    }
  }

  return HERB_PRISM_NODE_EMPTY;
}

static herb_prism_node_T find_prism_node_within_content(
  pm_parser_t* parser,
  hb_array_T* node_list,
  const AST_NODE_T* node
) {
  range_T content_range = get_content_token(node)->range;
  size_t index = first_prism_node_from(node_list, content_range.from);

  for (; index < hb_array_size(node_list) && prism_node_start(node_list, index) < content_range.to; index++) {
    pm_node_t* prism_node = hb_array_pointer_get(node_list, index);

    if (node->type == AST_ERB_RENDER_NODE && !PM_NODE_TYPE_P(prism_node, PM_CALL_NODE)) { continue; }
    if (is_within_range(prism_node, content_range)) { return prism_node_reference(parser, prism_node, content_range); }
  }

  return HERB_PRISM_NODE_EMPTY;
}

static herb_prism_node_T find_prism_node_for_herb_node(
  pm_parser_t* parser,
  hb_array_T* node_list,
  const AST_NODE_T* node
) {
  herb_prism_node_T result = HERB_PRISM_NODE_EMPTY;

  token_T* content = get_content_token(node);
  if (!content || hb_string_is_empty(content->value)) { return result; }

  size_t index = first_prism_node_from(node_list, content->range.from);

  if (index >= hb_array_size(node_list) || prism_node_start(node_list, index) >= content->range.to) { return result; }

  return prism_node_reference(parser, hb_array_pointer_get(node_list, index), content->range);
}

static bool annotate_visitor(const AST_NODE_T* node, void* data) {
  prism_annotate_context_T* context = (prism_annotate_context_T*) data;

  if (!get_content_token(node)) { return true; }

  pm_parser_t* parser;
  hb_array_T* node_list;

  if (node->type == AST_ERB_CONTENT_NODE || node->type == AST_ERB_RENDER_NODE || node->type == AST_ERB_YIELD_NODE
      || context->prism_nodes_deep) {
    parser = context->parser;
    node_list = context->node_list;
  } else {
    parser = context->structural_parser;
    node_list = context->structural_node_list;
  }

  if (is_synthetic_conditional(node)) {
    herb_prism_node_T conditional_ref = find_prism_node_for_synthetic_conditional(parser, node_list, node);

    if (conditional_ref.node) {
      if (!context->prism_nodes_deep
          && hb_array_pointer_append_lazy(
            &context->prism_context->conditionals_without_bodies,
            conditional_ref.node,
            context->prism_context->allocator
          )) {
        remove_conditional_bodies(conditional_ref.node);
      }

      set_prism_node((AST_NODE_T*) node, conditional_ref);
    }

    bool was_inside_synthetic_conditional = context->inside_synthetic_conditional;

    context->inside_synthetic_conditional = true;
    herb_visit_child_nodes(node, annotate_visitor, context);
    context->inside_synthetic_conditional = was_inside_synthetic_conditional;

    return false;
  }

  herb_prism_node_T prism_ref = context->inside_synthetic_conditional
                                ? find_prism_node_within_content(parser, node_list, node)
                                : find_prism_node_for_herb_node(parser, node_list, node);

  if (prism_ref.node) { set_prism_node((AST_NODE_T*) node, prism_ref); }

  return true;
}

static bool collect_content_ranges_visitor(const AST_NODE_T* node, void* data) {
  if (is_synthetic_conditional(node)) { return false; }

  if (node->type != AST_ERB_CONTENT_NODE && node->type != AST_ERB_RENDER_NODE && node->type != AST_ERB_YIELD_NODE) {
    return true;
  }

  hb_array_T* ranges = (hb_array_T*) data;
  token_T* content = get_content_token(node);

  if (!content || hb_string_is_empty(content->value)) { return true; }

  content_range_T range = { .from = content->range.from, .to = content->range.to };
  hb_array_push(ranges, &range);

  return true;
}

static pm_node_t* parse_ruby_buffer(herb_prism_context_T* context) {
  context->arena = pm_arena_new();
  context->parser = herb_prism_parser_new_with_options(
    context->arena,
    (const uint8_t*) context->ruby_buf.value,
    context->ruby_buf.length,
    context->pm_opts
  );

  return pm_parse(context->parser);
}

static void end_tags_with_newlines(
  herb_prism_context_T* context,
  const hb_array_T* tag_ranges,
  hb_array_T* injected_newlines
) {
  for (size_t index = 0; index < hb_array_size(tag_ranges); index++) {
    const herb_extract_tag_range_T* tag = hb_array_get(tag_ranges, index);

    if (tag->to >= context->ruby_buf.length || tag->to <= tag->from) { continue; }
    if (context->ruby_buf.value[tag->to] == '\n') { continue; }
    if (!memchr(context->ruby_buf.value + tag->from, '#', tag->to - tag->from)) { continue; }

    uint32_t tag_end = tag->to;
    context->ruby_buf.value[tag_end] = '\n';
    hb_array_push(injected_newlines, &tag_end);
  }
}

static bool contains_offset(const hb_array_T* offsets, uint32_t offset) {
  size_t low = 0;
  size_t high = hb_array_size(offsets);

  while (low < high) {
    size_t middle = low + (high - low) / 2;
    uint32_t value = *(uint32_t*) hb_array_get(offsets, middle);

    if (value == offset) { return true; }

    if (value < offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return false;
}

static bool restore_unused_newlines(
  herb_prism_context_T* context,
  hb_array_T* injected_newlines,
  hb_allocator_T* allocator
) {
  hb_array_T comment_ends;
  hb_array_init(&comment_ends, sizeof(uint32_t), 8, allocator);

  for (pm_list_node_t* entry = context->parser->comment_list.head; entry; entry = entry->next) {
    pm_comment_t* comment = (pm_comment_t*) entry;

    if (comment->type != PM_COMMENT_INLINE) { continue; }

    uint32_t end = comment->location.start + comment->location.length;
    hb_array_push(&comment_ends, &end);
  }

  size_t kept = 0;

  for (size_t index = 0; index < hb_array_size(injected_newlines); index++) {
    uint32_t offset = *(uint32_t*) hb_array_get(injected_newlines, index);

    if (contains_offset(&comment_ends, offset)) {
      *(uint32_t*) hb_array_get(injected_newlines, kept++) = offset;
    } else {
      context->ruby_buf.value[offset] = ' ';
    }
  }

  bool restored = kept < hb_array_size(injected_newlines);

  uint32_t discarded;

  while (hb_array_size(injected_newlines) > kept) {
    hb_array_pop(injected_newlines, &discarded);
  }

  hb_array_deinit(&comment_ends);

  return restored;
}

static void remove_injected_line_offsets(pm_parser_t* parser, const hb_array_T* injected_newlines) {
  size_t injected_count = hb_array_size(injected_newlines);

  if (!parser || injected_count == 0) { return; }

  size_t injected_index = 0;
  size_t kept = 0;

  for (size_t index = 0; index < parser->line_offsets.size; index++) {
    uint32_t offset = parser->line_offsets.offsets[index];

    while (injected_index < injected_count
           && *(uint32_t*) hb_array_get(injected_newlines, injected_index) + 1 < offset) {
      injected_index++;
    }

    if (injected_index < injected_count && *(uint32_t*) hb_array_get(injected_newlines, injected_index) + 1 == offset) {
      injected_index++;
      continue;
    }

    parser->line_offsets.offsets[kept++] = offset;
  }

  parser->line_offsets.size = kept;
}

static void cleanup_prism_context(void* context) {
  herb_prism_context_free((herb_prism_context_T*) context);
}

static void prism_annotate_scratch_free(void* data) {
  prism_annotate_scratch_T* scratch = (prism_annotate_scratch_T*) data;

  hb_arena_cleanup_cancel(&scratch->cleanup);

  hb_array_deinit(&scratch->tag_ranges);
  hb_array_deinit(&scratch->injected_newlines);
  hb_array_deinit(&scratch->content_ranges);
  hb_array_deinit(&scratch->node_list);
  hb_array_deinit(&scratch->structural_node_list);
}

void herb_annotate_prism_nodes(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const parser_options_T* options,
  hb_allocator_T* allocator
) {
  if (!document || !source || !options) { return; }

  const bool prism_nodes = options->prism_nodes;
  const bool prism_nodes_deep = options->prism_nodes_deep;
  const bool prism_program = options->prism_program;

  size_t source_len = strlen(source);

  herb_prism_context_T* context = hb_allocator_alloc(allocator, sizeof(herb_prism_context_T));
  if (!context) { return; }

  memset(context, 0, sizeof(herb_prism_context_T));

  context->allocator = allocator;
  context->has_structural = false;

  if (!hb_buffer_init(&context->ruby_buf, source_len, allocator)) {
    hb_allocator_dealloc(allocator, context);
    return;
  }

  herb_extract_ruby_options_T extract_options = {
    .semicolons = true,
    .comments = false,
    .preserve_positions = true,
    .erb_openers = options->erb_openers,
    .erb_opener_count = options->erb_opener_count,
  };

  prism_annotate_scratch_T scratch = { .allocator = hb_allocator_with_malloc() };
  hb_array_init(&scratch.tag_ranges, sizeof(herb_extract_tag_range_T), 32, &scratch.allocator);
  hb_array_init(&scratch.injected_newlines, sizeof(uint32_t), 8, &scratch.allocator);
  hb_array_init(&scratch.content_ranges, sizeof(content_range_T), 32, &scratch.allocator);
  hb_array_pointer_init(&scratch.node_list, 32, &scratch.allocator);
  hb_array_pointer_init(&scratch.structural_node_list, 32, &scratch.allocator);
  hb_allocator_register_cleanup(allocator, &scratch.cleanup, prism_annotate_scratch_free, &scratch);

  herb_extract_ruby_for_prism_program(source, &context->ruby_buf, &extract_options, &scratch.tag_ranges, allocator);

  if (!context->ruby_buf.value || context->ruby_buf.length == 0) {
    prism_annotate_scratch_free(&scratch);
    hb_buffer_free(&context->ruby_buf);
    hb_allocator_dealloc(allocator, context);
    return;
  }

  end_tags_with_newlines(context, &scratch.tag_ranges, &scratch.injected_newlines);

  context->pm_opts = pm_options_new();
  pm_options_line_set(context->pm_opts, 1);
  pm_options_partial_script_set(context->pm_opts, true);
  herb_prism_options_set_ruby_version(context->pm_opts, options);
  context->root = parse_ruby_buffer(context);

  hb_allocator_register_cleanup(allocator, &context->cleanup, cleanup_prism_context, context);

  if (context->root && hb_array_size(&scratch.injected_newlines) > 0
      && restore_unused_newlines(context, &scratch.injected_newlines, &scratch.allocator)) {
    pm_parser_free(context->parser);
    pm_arena_free(context->arena);

    context->root = parse_ruby_buffer(context);
  }

  remove_injected_line_offsets(context->parser, &scratch.injected_newlines);

  if (!context->root || context->root->type != PM_PROGRAM_NODE) {
    prism_annotate_scratch_free(&scratch);
    herb_prism_context_free(context);

    return;
  }

  document->prism_context = context;

  if (prism_program) {
    herb_prism_node_T program_ref = {
      .node = context->root,
      .parser = context->parser,
    };

    document->prism_node = program_ref;
  }

  if (prism_nodes) {
    collect_prism_nodes(context->root, &scratch.node_list);
    sort_prism_nodes(&scratch.node_list);

    if (!prism_nodes_deep) {
      herb_visit_node((AST_NODE_T*) document, collect_content_ranges_visitor, &scratch.content_ranges);

      if (hb_buffer_init(&context->structural_buf, context->ruby_buf.length, allocator)) {
        memcpy(context->structural_buf.value, context->ruby_buf.value, context->ruby_buf.length);
        context->structural_buf.length = context->ruby_buf.length;

        for (size_t i = 0; i < hb_array_size(&scratch.content_ranges); i++) {
          content_range_T* range = (content_range_T*) hb_array_get(&scratch.content_ranges, i);

          for (uint32_t j = range->from; j < range->to && j < context->structural_buf.length; j++) {
            context->structural_buf.value[j] = ' ';
          }
        }

        context->structural_arena = pm_arena_new();
        context->structural_pm_opts = pm_options_new();
        pm_options_line_set(context->structural_pm_opts, 1);
        pm_options_partial_script_set(context->structural_pm_opts, true);
        herb_prism_options_set_ruby_version(context->structural_pm_opts, options);

        context->structural_parser = herb_prism_parser_new_with_options(
          context->structural_arena,
          (const uint8_t*) context->structural_buf.value,
          context->structural_buf.length,
          context->structural_pm_opts
        );

        context->structural_root = pm_parse(context->structural_parser);
        context->has_structural = true;
        remove_injected_line_offsets(context->structural_parser, &scratch.injected_newlines);

        if (context->structural_root && context->structural_root->type == PM_PROGRAM_NODE) {
          collect_prism_nodes(context->structural_root, &scratch.structural_node_list);
          sort_prism_nodes(&scratch.structural_node_list);
        }
      }
    }

    prism_annotate_context_T annotate_context = {
      .parser = context->parser,
      .structural_parser = prism_nodes_deep ? context->parser : context->structural_parser,
      .node_list = &scratch.node_list,
      .structural_node_list = prism_nodes_deep ? &scratch.node_list : &scratch.structural_node_list,
      .prism_nodes_deep = prism_nodes_deep,
      .prism_context = context,
    };

    herb_visit_node((AST_NODE_T*) document, annotate_visitor, &annotate_context);
  }

  prism_annotate_scratch_free(&scratch);
}
