#include "../include/prism/prism_helpers.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/location/location.h"
#include "../include/location/position.h"
#include "../include/prism/prism_walk.h"

#include <prism.h>
#include <prism/internal/comments.h>
#include <prism/internal/parser.h>
#include <stdlib.h>
#include <string.h>

bool herb_ruby_version_supported(const char* value, size_t length) {
  if (value == NULL || length == 0 || length >= HERB_PARSER_OPTIONS_STRING_CAPACITY) { return false; }

  pm_options_t* options = pm_options_new();
  bool supported = pm_options_version_set(options, value, length);
  pm_options_free(options);

  return supported;
}

bool herb_prism_trailing_comment_start(hb_string_T code, size_t* start) {
  if (hb_string_is_empty(code) || memchr(code.data, '#', code.length) == NULL) { return false; }

  pm_arena_t* arena = pm_arena_new();
  pm_options_t* options = pm_options_new();
  pm_options_partial_script_set(options, true);
  pm_parser_t* parser = herb_prism_parser_new_with_options(arena, (const uint8_t*) code.data, code.length, options);

  pm_parse(parser);

  bool found = false;

  for (pm_list_node_t* entry = parser->comment_list.head; entry; entry = entry->next) {
    pm_comment_t* comment = (pm_comment_t*) entry;

    if (comment->type != PM_COMMENT_INLINE || herb_prism_location_end(comment->location) < code.length) { continue; }

    *start = comment->location.start;
    found = true;
    break;
  }

  pm_parser_free(parser);
  pm_arena_free(arena);
  pm_options_free(options);

  return found;
}

static bool static_string_length(const pm_node_t* node, size_t* length) {
  if (node->type == PM_STRING_NODE) {
    *length += pm_string_length(&((const pm_string_node_t*) node)->unescaped);
    return true;
  }

  if (node->type != PM_INTERPOLATED_STRING_NODE) { return false; }

  const pm_node_list_t* parts = &((const pm_interpolated_string_node_t*) node)->parts;

  for (size_t index = 0; index < parts->size; index++) {
    if (!static_string_length(parts->nodes[index], length)) { return false; }
  }

  return true;
}

static char* append_static_string(const pm_node_t* node, char* cursor) {
  if (node->type == PM_STRING_NODE) {
    const pm_string_t* unescaped = &((const pm_string_node_t*) node)->unescaped;
    size_t length = pm_string_length(unescaped);

    memcpy(cursor, pm_string_source(unescaped), length);
    return cursor + length;
  }

  const pm_node_list_t* parts = &((const pm_interpolated_string_node_t*) node)->parts;

  for (size_t index = 0; index < parts->size; index++) {
    cursor = append_static_string(parts->nodes[index], cursor);
  }

  return cursor;
}

bool herb_prism_is_static_string(const pm_node_t* node) {
  size_t length = 0;

  return node != NULL && static_string_length(node, &length);
}

char* herb_prism_static_string_value_with_length(const pm_node_t* node, size_t* length, hb_allocator_T* allocator) {
  *length = 0;

  if (node == NULL || !static_string_length(node, length)) { return NULL; }

  char* value = hb_allocator_alloc(allocator, *length + 1);
  if (!value) { return NULL; }

  char* end = append_static_string(node, value);
  *end = '\0';

  return value;
}

char* herb_prism_static_string_value(const pm_node_t* node, hb_allocator_T* allocator) {
  size_t length = 0;

  return herb_prism_static_string_value_with_length(node, &length, allocator);
}

typedef struct {
  pm_location_t opening;
  pm_location_t closing;
} heredoc_T;

typedef struct {
  const uint8_t* source;
  hb_array_T* heredocs;
} heredoc_search_T;

static pm_visit_result_t collect_heredoc(const pm_node_t* node, void* data) {
  heredoc_search_T* search = (heredoc_search_T*) data;
  heredoc_T heredoc = { 0 };

  switch (node->type) {
    case PM_STRING_NODE:
      heredoc.opening = ((const pm_string_node_t*) node)->opening_loc;
      heredoc.closing = ((const pm_string_node_t*) node)->closing_loc;
      break;
    case PM_INTERPOLATED_STRING_NODE:
      heredoc.opening = ((const pm_interpolated_string_node_t*) node)->opening_loc;
      heredoc.closing = ((const pm_interpolated_string_node_t*) node)->closing_loc;
      break;
    case PM_X_STRING_NODE:
      heredoc.opening = ((const pm_x_string_node_t*) node)->opening_loc;
      heredoc.closing = ((const pm_x_string_node_t*) node)->closing_loc;
      break;
    case PM_INTERPOLATED_X_STRING_NODE:
      heredoc.opening = ((const pm_interpolated_x_string_node_t*) node)->opening_loc;
      heredoc.closing = ((const pm_interpolated_x_string_node_t*) node)->closing_loc;
      break;
    default: return PM_VISIT_DESCEND;
  }

  bool is_heredoc = heredoc.opening.length > 2 && memcmp(search->source + heredoc.opening.start, "<<", 2) == 0;
  if (is_heredoc) { hb_array_append(search->heredocs, &heredoc); }

  return PM_VISIT_DESCEND;
}

void herb_prism_collect_heredocs(
  const pm_node_t* root,
  const uint8_t* source,
  hb_array_T* heredocs,
  hb_allocator_T* allocator
) {
  hb_array_init(heredocs, sizeof(heredoc_T), 0, allocator);

  heredoc_search_T search = { .source = source, .heredocs = heredocs };
  herb_prism_walk(root, collect_heredoc, &search);
}

static bool location_contains(pm_location_t outer, pm_location_t inner) {
  return inner.start >= outer.start && herb_prism_location_end(inner) <= herb_prism_location_end(outer);
}

bool herb_prism_slice_splits_heredoc(pm_location_t slice, const hb_array_T* heredocs) {
  for (size_t index = 0; index < hb_array_size(heredocs); index++) {
    const heredoc_T* heredoc = hb_array_get(heredocs, index);

    if (location_contains(slice, heredoc->opening) != location_contains(slice, heredoc->closing)) { return true; }
  }

  return false;
}

bool herb_prism_tree_splits_heredoc(
  const pm_node_t* root,
  const uint8_t* source,
  pm_location_t slice,
  hb_allocator_T* allocator
) {
  hb_array_T heredocs;
  herb_prism_collect_heredocs(root, source, &heredocs, allocator);

  bool is_split = herb_prism_slice_splits_heredoc(slice, &heredocs);
  hb_array_deinit(&heredocs);

  return is_split;
}

char* herb_ruby_string_literal(const char* value, hb_allocator_T* allocator) {
  if (!value) { return NULL; }

  hb_buffer_T literal;
  hb_buffer_init(&literal, strlen(value) + 8, allocator);
  hb_buffer_append_char(&literal, '"');

  for (const char* cursor = value; *cursor; cursor++) {
    bool escape = *cursor == '\\' || *cursor == '"'
               || (*cursor == '#' && (cursor[1] == '{' || cursor[1] == '@' || cursor[1] == '$'));

    if (escape) { hb_buffer_append_char(&literal, '\\'); }
    hb_buffer_append_char(&literal, *cursor);
  }

  hb_buffer_append_char(&literal, '"');

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&literal));
  hb_buffer_free(&literal);

  return result;
}

void herb_prism_options_set_ruby_version(pm_options_t* options, const parser_options_T* parser_options) {
  if (options == NULL || parser_options == NULL || parser_options->ruby_version[0] == '\0') { return; }

  const char* version = parser_options->ruby_version;
  pm_options_version_set(options, version, strnlen(version, HERB_PARSER_OPTIONS_STRING_CAPACITY));
}

pm_parser_t* herb_prism_parser_new_with_options(
  pm_arena_t* arena,
  const uint8_t* source,
  size_t length,
  pm_options_t* options
) {
  if (options != NULL) {
    pm_options_stack_budget_set(options, HERB_PRISM_STACK_BUDGET);

    return pm_parser_new(arena, source, length, options);
  }

  pm_options_t* budget_options = pm_options_new();
  pm_options_stack_budget_set(budget_options, HERB_PRISM_STACK_BUDGET);

  pm_parser_t* parser = pm_parser_new(arena, source, length, budget_options);
  pm_options_free(budget_options);

  return parser;
}

pm_parser_t* herb_prism_parser_new(
  pm_arena_t* arena,
  const uint8_t* source,
  size_t length,
  const parser_options_T* parser_options
) {
  if (parser_options == NULL || parser_options->ruby_version[0] == '\0') {
    return herb_prism_parser_new_with_options(arena, source, length, NULL);
  }

  pm_options_t* options = pm_options_new();
  herb_prism_options_set_ruby_version(options, parser_options);

  pm_parser_t* parser = herb_prism_parser_new_with_options(arena, source, length, options);
  pm_options_free(options);

  return parser;
}

hb_string_T pm_error_level_to_string(pm_error_level_t level) {
  switch (level) {
    case PM_ERROR_LEVEL_SYNTAX: return hb_string("syntax");
    case PM_ERROR_LEVEL_ARGUMENT: return hb_string("argument");
    case PM_ERROR_LEVEL_LOAD: return hb_string("load");
    case PM_ERROR_LEVEL_STACK: return hb_string("stack");
    case PM_ERROR_LEVEL_ENCODING_COMPATIBILITY: return hb_string("encoding_compatibility");
  }
}

RUBY_PARSE_ERROR_T* ruby_parse_error_from_prism_error(
  const pm_diagnostic_t* error,
  const AST_NODE_T* node,
  const char* source,
  pm_parser_t* parser,
  hb_allocator_T* allocator
) {
  (void) parser;

  pm_location_t location = pm_diagnostic_location(error);

  position_T start = position_from_source_with_offset(source, location.start);
  position_T end = position_from_source_with_offset(source, herb_prism_location_end(location));

  return ruby_parse_error_init(
    hb_string(pm_diagnostic_message(error)),
    hb_string(pm_diagnostic_type(error)),
    pm_error_level_to_string(pm_diagnostic_error_level(error)),
    start,
    end,
    allocator
  );
}

RUBY_PARSE_ERROR_T* ruby_parse_error_from_prism_error_with_positions(
  const pm_diagnostic_t* error,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  return ruby_parse_error_init(
    hb_string(pm_diagnostic_message(error)),
    hb_string(pm_diagnostic_type(error)),
    pm_error_level_to_string(pm_diagnostic_error_level(error)),
    start,
    end,
    allocator
  );
}

typedef struct {
  pm_location_t then_keyword_loc;
  bool found;
} then_keyword_search_context_T;

static pm_visit_result_t search_then_keyword_location(const pm_node_t* node, void* data) {
  then_keyword_search_context_T* context = (then_keyword_search_context_T*) data;

  if (context->found) { return PM_VISIT_SKIP; }

  switch (node->type) {
    case PM_IF_NODE: {
      const pm_if_node_t* if_node = (const pm_if_node_t*) node;

      if (!herb_prism_location_present(if_node->if_keyword_loc)) { break; }

      if (herb_prism_location_present(if_node->then_keyword_loc)) {
        context->then_keyword_loc = if_node->then_keyword_loc;
        context->found = true;
        return PM_VISIT_SKIP;
      }
      break;
    }

    case PM_UNLESS_NODE: {
      const pm_unless_node_t* unless_node = (const pm_unless_node_t*) node;
      if (herb_prism_location_present(unless_node->then_keyword_loc)) {
        context->then_keyword_loc = unless_node->then_keyword_loc;
        context->found = true;
        return PM_VISIT_SKIP;
      }
      break;
    }

    case PM_WHEN_NODE: {
      const pm_when_node_t* when_node = (const pm_when_node_t*) node;
      if (herb_prism_location_present(when_node->then_keyword_loc)) {
        context->then_keyword_loc = when_node->then_keyword_loc;
        context->found = true;
        return PM_VISIT_SKIP;
      }
      break;
    }

    case PM_IN_NODE: {
      const pm_in_node_t* in_node = (const pm_in_node_t*) node;
      if (herb_prism_location_present(in_node->then_keyword_loc)) {
        context->then_keyword_loc = in_node->then_keyword_loc;
        context->found = true;
        return PM_VISIT_SKIP;
      }
      break;
    }

    default: break;
  }

  return PM_VISIT_DESCEND;
}

location_T* get_then_keyword_location(analyzed_ruby_T* analyzed, const char* source, hb_allocator_T* allocator) {
  if (analyzed == NULL || analyzed->root == NULL || source == NULL) { return NULL; }

  then_keyword_search_context_T context = { .then_keyword_loc = { .start = 0, .length = 0 }, .found = false };

  herb_prism_walk_children(analyzed->root, search_then_keyword_location, &context);

  if (!context.found) { return NULL; }

  position_T start_position = position_from_source_with_offset(source, context.then_keyword_loc.start);
  position_T end_position = position_from_source_with_offset(source, herb_prism_location_end(context.then_keyword_loc));

  return location_create(start_position, end_position, allocator);
}

static location_T* parse_wrapped_and_find_then_keyword(
  hb_buffer_T* buffer,
  const char* source,
  size_t source_length,
  size_t prefix_length,
  size_t adjustment_threshold,
  size_t adjustment_amount,
  hb_allocator_T* allocator
) {
  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser =
    herb_prism_parser_new_with_options(arena, (const uint8_t*) hb_buffer_value(buffer), hb_buffer_length(buffer), NULL);
  pm_node_t* root = pm_parse(parser);

  if (root == NULL) {
    pm_parser_free(parser);
    pm_arena_free(arena);

    return NULL;
  }

  then_keyword_search_context_T context = { .then_keyword_loc = { .start = 0, .length = 0 }, .found = false };

  herb_prism_walk_children(root, search_then_keyword_location, &context);

  location_T* location = NULL;

  if (context.found) {
    size_t start_offset = context.then_keyword_loc.start;
    size_t end_offset = herb_prism_location_end(context.then_keyword_loc);

    if (start_offset >= prefix_length && end_offset >= prefix_length) {
      start_offset -= prefix_length;
      end_offset -= prefix_length;

      if (start_offset > adjustment_threshold) {
        start_offset += adjustment_amount;
        end_offset += adjustment_amount;
      }

      if (start_offset <= source_length && end_offset <= source_length) {
        position_T start_position = position_from_source_with_offset(source, start_offset);
        position_T end_position = position_from_source_with_offset(source, end_offset);

        location = location_create(start_position, end_position, allocator);
      }
    }
  }

  pm_parser_free(parser);
  pm_arena_free(arena);

  return location;
}

location_T* get_then_keyword_location_wrapped(const char* source, bool is_in_clause, hb_allocator_T* allocator) {
  if (source == NULL) { return NULL; }

  size_t source_length = strlen(source);

  hb_buffer_T buffer;

  if (!hb_buffer_init(&buffer, source_length + 16, allocator)) { return NULL; }

  hb_buffer_append(&buffer, "case x\n");
  size_t prefix_length = hb_buffer_length(&buffer);
  hb_buffer_append(&buffer, source);
  hb_buffer_append(&buffer, "\nend");

  location_T* location =
    parse_wrapped_and_find_then_keyword(&buffer, source, source_length, prefix_length, SIZE_MAX, 0, allocator);

  hb_buffer_free(&buffer);

  return location;
}

location_T* get_then_keyword_location_elsif_wrapped(const char* source, hb_allocator_T* allocator) {
  if (source == NULL) { return NULL; }

  const char* elsif_position = strstr(source, "elsif");

  if (elsif_position == NULL) { return NULL; }

  size_t source_length = strlen(source);
  size_t elsif_offset = (size_t) (elsif_position - source);
  size_t replacement_diff = strlen("elsif") - strlen("if");

  hb_buffer_T buffer;

  if (!hb_buffer_init(&buffer, source_length + 8, allocator)) { return NULL; }

  hb_buffer_append_with_length(&buffer, source, elsif_offset);
  hb_buffer_append(&buffer, "if");
  size_t if_end_offset = hb_buffer_length(&buffer);
  hb_buffer_append(&buffer, source + elsif_offset + strlen("elsif"));
  hb_buffer_append(&buffer, "\nend");

  location_T* location =
    parse_wrapped_and_find_then_keyword(&buffer, source, source_length, 0, if_end_offset, replacement_diff, allocator);

  hb_buffer_free(&buffer);

  return location;
}

static size_t newline_index_for_offset(const pm_line_offset_list_t* newlines, size_t offset) {
  size_t low = 0;
  size_t high = newlines->size;

  while (low < high) {
    size_t middle = low + (high - low) / 2;

    if (newlines->offsets[middle] <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low > 0 ? low - 1 : 0;
}

void herb_prism_node_serialize(herb_prism_node_T prism_node, pm_buffer_t* buffer) {
  if (!prism_node.node || !prism_node.parser) { return; }

  pm_parser_t* parser = prism_node.parser;

  if (prism_node.source_end == 0 || parser->line_offsets.size == 0) {
    pm_serialize(parser, prism_node.node, buffer);
    return;
  }

  const pm_line_offset_list_t* newlines = &parser->line_offsets;
  size_t first_line = newline_index_for_offset(newlines, prism_node.source_start);
  size_t last_line = newline_index_for_offset(newlines, prism_node.source_end);
  size_t line_count = last_line - first_line + 1;

  if (last_line + 1 < newlines->size) { line_count++; }

  pm_parser_t view = *parser;

  view.line_offsets.offsets = newlines->offsets + first_line;
  view.line_offsets.size = line_count;
  view.line_offsets.capacity = line_count;
  view.start_line = parser->start_line + (int32_t) first_line;

  memset(&view.magic_comment_list, 0, sizeof(pm_list_t));
  memset(&view.error_list, 0, sizeof(pm_list_t));
  memset(&view.warning_list, 0, sizeof(pm_list_t));
  memset(&view.comment_list, 0, sizeof(pm_list_t));
  memset(&view.comment_attachments, 0, sizeof(view.comment_attachments));

  size_t comment_count = 0;

  for (pm_list_node_t* entry = parser->comment_list.head; entry; entry = entry->next) {
    pm_comment_t* comment = (pm_comment_t*) entry;
    size_t start = comment->location.start;

    if (start >= prism_node.source_start && start < prism_node.source_end) { comment_count++; }
  }

  pm_comment_t* comments = NULL;

  if (comment_count > 0) {
    comments = malloc(comment_count * sizeof(pm_comment_t));

    if (!comments) {
      pm_serialize(parser, prism_node.node, buffer);
      return;
    }

    size_t index = 0;

    for (pm_list_node_t* entry = parser->comment_list.head; entry; entry = entry->next) {
      pm_comment_t* comment = (pm_comment_t*) entry;
      size_t start = comment->location.start;

      if (start < prism_node.source_start || start >= prism_node.source_end) { continue; }

      comments[index] = *comment;
      comments[index].node.next = NULL;

      if (index > 0) { comments[index - 1].node.next = &comments[index].node; }

      index++;
    }

    view.comment_list.size = comment_count;
    view.comment_list.head = &comments[0].node;
    view.comment_list.tail = &comments[comment_count - 1].node;
  }

  pm_serialize(&view, prism_node.node, buffer);

  free(comments);
}
