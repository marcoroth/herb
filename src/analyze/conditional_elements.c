#include "../include/analyze/conditional_elements.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/prism/prism_helpers.h"
#include "../include/visitor.h"

#include <prism.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  hb_array_T** document_errors;
  hb_allocator_T* allocator;
} conditional_elements_context_T;

static hb_string_T extract_condition_from_erb_content(AST_NODE_T* erb_node, bool* is_if) {
  if (!erb_node) { return HB_STRING_NULL; }

  token_T* content_token = NULL;

  if (erb_node->type == AST_ERB_IF_NODE) {
    AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) erb_node;
    content_token = if_node->content;
    *is_if = true;
  } else if (erb_node->type == AST_ERB_UNLESS_NODE) {
    AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) erb_node;
    content_token = unless_node->content;
    *is_if = false;
  } else {
    return HB_STRING_NULL;
  }

  if (!content_token || hb_string_is_empty(content_token->value)) { return HB_STRING_NULL; }

  hb_string_T value = hb_string_trim_start(content_token->value);

  if (*is_if) {
    if (hb_string_starts_with(value, hb_string("if "))) { value = hb_string_slice(value, 3); }
  } else {
    if (hb_string_starts_with(value, hb_string("unless "))) { value = hb_string_slice(value, 7); }
  }

  value = hb_string_trim(value);

  if (hb_string_is_empty(value)) { return HB_STRING_NULL; }

  return value;
}

static bool is_simple_erb_conditional(AST_NODE_T* node) {
  if (node->type == AST_ERB_IF_NODE) {
    AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) node;
    return if_node->subsequent == NULL;
  } else if (node->type == AST_ERB_UNLESS_NODE) {
    AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) node;
    return unless_node->else_clause == NULL;
  }

  return false;
}

static hb_array_T* get_erb_conditional_statements(AST_NODE_T* node) {
  if (node->type == AST_ERB_IF_NODE) {
    return ((AST_ERB_IF_NODE_T*) node)->statements;
  } else if (node->type == AST_ERB_UNLESS_NODE) {
    return ((AST_ERB_UNLESS_NODE_T*) node)->statements;
  }

  return NULL;
}

static bool is_silent_erb_tag(const AST_NODE_T* node) {
  if (node->type == AST_ERB_COMMENT_NODE || node->type == AST_HERB_DIRECTIVE_NODE) { return true; }
  if (node->type != AST_ERB_CONTENT_NODE) { return false; }

  const AST_ERB_CONTENT_NODE_T* content_node = (const AST_ERB_CONTENT_NODE_T*) node;
  if (!content_node->tag_opening) { return false; }

  hb_string_T opening = content_node->tag_opening->value;

  return hb_string_equals(opening, hb_string("<%")) || hb_string_equals(opening, hb_string("<%-"));
}

static bool contains_only_tags_of_type(hb_array_T* statements, ast_node_type_T type) {
  if (!statements) { return false; }

  bool contains_tag = false;

  for (size_t statement_index = 0; statement_index < hb_array_size(statements); statement_index++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(statements, statement_index);

    if (!child) { continue; }
    if (child->type == AST_WHITESPACE_NODE) { continue; }
    if (is_silent_erb_tag(child)) { continue; }

    if (child->type == AST_HTML_TEXT_NODE && hb_string_is_blank(((AST_HTML_TEXT_NODE_T*) child)->content)) { continue; }

    if (child->type != type) { return false; }
    if (type == AST_HTML_OPEN_TAG_NODE && ((AST_HTML_OPEN_TAG_NODE_T*) child)->is_void) { return false; }

    contains_tag = true;
  }

  return contains_tag;
}

static size_t count_nodes_of_type(hb_array_T* array, ast_node_type_T type) {
  if (!array || hb_array_size(array) == 0) { return 0; }

  size_t count = 0;

  for (size_t index = 0; index < hb_array_size(array); index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(array, index);
    if (!node) { continue; }

    if (node->type == type) {
      if (type == AST_HTML_OPEN_TAG_NODE) {
        AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) node;
        if (!open_tag->is_void) { count++; }
      } else {
        count++;
      }
    }
  }

  return count;
}

static bool conditions_are_equivalent(hb_string_T a, hb_string_T b) {
  if (hb_string_is_empty(a) || hb_string_is_empty(b)) { return false; }

  return hb_string_equals(a, b);
}

static pm_node_t* single_statement(pm_statements_node_t* statements) {
  if (!statements || statements->body.size != 1) { return NULL; }

  return statements->body.nodes[0];
}

static pm_location_t assigned_variable_location(pm_node_t* node) {
  while (node && node->type == PM_PARENTHESES_NODE) {
    pm_node_t* body = ((pm_parentheses_node_t*) node)->body;

    if (!body || body->type != PM_STATEMENTS_NODE) { return (pm_location_t) { 0 }; }

    node = single_statement((pm_statements_node_t*) body);
  }

  if (!node) { return (pm_location_t) { 0 }; }

  switch (node->type) {
    case PM_LOCAL_VARIABLE_WRITE_NODE: return ((pm_local_variable_write_node_t*) node)->name_loc;
    case PM_INSTANCE_VARIABLE_WRITE_NODE: return ((pm_instance_variable_write_node_t*) node)->name_loc;
    default: return (pm_location_t) { 0 };
  }
}

// Returns the variable a condition assigns to, as a slice of the condition
// itself, or HB_STRING_NULL when the condition is not a plain assignment.
// This parses the condition with Prism, so callers that compare one open
// condition against many close conditions must compute it once and reuse
// the result instead of parsing again for every pair.
static hb_string_T condition_assigned_variable(hb_string_T condition) {
  if (!condition.data || hb_string_is_empty(condition)) { return HB_STRING_NULL; }
  if (!memchr(condition.data, '=', condition.length)) { return HB_STRING_NULL; }

  pm_arena_t* arena = pm_arena_new();
  pm_parser_t* parser = herb_prism_parser_new(arena, (const uint8_t*) condition.data, condition.length, NULL);
  pm_node_t* root = pm_parse(parser);

  hb_string_T assigned_variable = HB_STRING_NULL;

  if (pm_parser_errors_size(parser) == 0 && root->type == PM_PROGRAM_NODE) {
    pm_location_t name = assigned_variable_location(single_statement(((pm_program_node_t*) root)->statements));

    if (herb_prism_location_present(name)) {
      assigned_variable = hb_string_from_data(condition.data + name.start, name.length);
    }
  }

  pm_parser_free(parser);
  pm_arena_free(arena);

  return assigned_variable;
}

typedef struct {
  size_t node_index;
  AST_NODE_T* conditional;
  hb_string_T condition;
  hb_string_T assigned_variable;
  bool is_if;
  bool is_open;
  bool excluded;
  size_t tag_count;
  size_t matched_count;
  size_t first_tag_index;
  size_t mismatched_open_tag_index;
} conditional_tag_group_T;

typedef struct {
  size_t group_index;
  AST_NODE_T* tag;
  hb_string_T tag_name;
  size_t open_tag_index;
  AST_HTML_CONDITIONAL_ELEMENT_NODE_T* element;
} conditional_tag_T;

#define NO_TAG_INDEX ((size_t) -1)

static hb_string_T conditional_tag_name(const AST_NODE_T* tag) {
  if (tag->type == AST_HTML_OPEN_TAG_NODE) { return ((const AST_HTML_OPEN_TAG_NODE_T*) tag)->tag_name->value; }

  return ((const AST_HTML_CLOSE_TAG_NODE_T*) tag)->tag_name->value;
}

static bool collect_conditional_tags(hb_array_T* nodes, hb_array_T* groups, hb_array_T* tags) {
  for (size_t node_index = 0; node_index < hb_array_size(nodes); node_index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, node_index);

    if (!node) { continue; }
    if (node->type != AST_ERB_IF_NODE && node->type != AST_ERB_UNLESS_NODE) { continue; }
    if (!is_simple_erb_conditional(node)) { continue; }

    hb_array_T* statements = get_erb_conditional_statements(node);
    bool is_open = contains_only_tags_of_type(statements, AST_HTML_OPEN_TAG_NODE);

    if (!is_open && !contains_only_tags_of_type(statements, AST_HTML_CLOSE_TAG_NODE)) { continue; }

    bool is_if = false;
    hb_string_T condition = extract_condition_from_erb_content(node, &is_if);

    conditional_tag_group_T group = {
      .node_index = node_index,
      .conditional = node,
      .condition = condition,
      .assigned_variable = is_open ? condition_assigned_variable(condition) : HB_STRING_NULL,
      .is_if = is_if,
      .is_open = is_open,
      .first_tag_index = hb_array_size(tags),
      .mismatched_open_tag_index = NO_TAG_INDEX,
    };

    size_t group_index = hb_array_size(groups);

    for (size_t statement_index = 0; statement_index < hb_array_size(statements); statement_index++) {
      AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(statements, statement_index);

      if (!child) { continue; }
      if (child->type != AST_HTML_OPEN_TAG_NODE && child->type != AST_HTML_CLOSE_TAG_NODE) { continue; }

      conditional_tag_T tag = { .group_index = group_index, .tag = child, .tag_name = conditional_tag_name(child) };

      if (!hb_array_append(tags, &tag)) { return false; }

      group.tag_count++;
    }

    if (!hb_array_append(groups, &group)) { return false; }
  }

  return true;
}

static void match_close_tag(hb_array_T* groups, hb_array_T* tags, hb_array_T* open_stack, size_t close_tag_index) {
  conditional_tag_T* close_tag = hb_array_get(tags, close_tag_index);
  conditional_tag_group_T* close_group = hb_array_get(groups, close_tag->group_index);
  size_t mismatched_open_tag_index = NO_TAG_INDEX;

  for (size_t stack_index = hb_array_size(open_stack); stack_index > 0; stack_index--) {
    size_t open_tag_index = *(size_t*) hb_array_get(open_stack, stack_index - 1);
    conditional_tag_T* open_tag = hb_array_get(tags, open_tag_index);
    conditional_tag_group_T* open_group = hb_array_get(groups, open_tag->group_index);

    if (!hb_string_equals_case_insensitive(open_tag->tag_name, close_tag->tag_name)) { continue; }
    if (open_group->is_if != close_group->is_if) { continue; }

    if (!conditions_are_equivalent(open_group->condition, close_group->condition)
        && (hb_string_is_empty(open_group->assigned_variable)
            || !hb_string_equals(open_group->assigned_variable, close_group->condition))) {
      if (mismatched_open_tag_index == NO_TAG_INDEX) { mismatched_open_tag_index = open_tag_index; }

      continue;
    }

    open_group->matched_count++;
    close_group->matched_count++;
    close_tag->open_tag_index = open_tag_index;
    open_stack->size = stack_index - 1;

    return;
  }

  if (close_group->mismatched_open_tag_index == NO_TAG_INDEX && !hb_string_is_null(close_group->condition)) {
    close_group->mismatched_open_tag_index = mismatched_open_tag_index;
  }
}

static bool exclude_partially_matched_groups(hb_array_T* groups) {
  bool excluded = false;

  for (size_t group_index = 0; group_index < hb_array_size(groups); group_index++) {
    conditional_tag_group_T* group = hb_array_get(groups, group_index);

    if (group->matched_count == 0 || group->matched_count == group->tag_count) { continue; }

    group->excluded = true;
    excluded = true;
  }

  return excluded;
}

static void match_conditional_tags(hb_array_T* groups, hb_array_T* tags, hb_array_T* open_stack) {
  do {
    open_stack->size = 0;

    for (size_t group_index = 0; group_index < hb_array_size(groups); group_index++) {
      ((conditional_tag_group_T*) hb_array_get(groups, group_index))->matched_count = 0;
    }

    for (size_t tag_index = 0; tag_index < hb_array_size(tags); tag_index++) {
      conditional_tag_T* tag = hb_array_get(tags, tag_index);
      conditional_tag_group_T* group = hb_array_get(groups, tag->group_index);

      if (group->excluded) { continue; }

      if (group->is_open) {
        hb_array_append(open_stack, &tag_index);
      } else {
        match_close_tag(groups, tags, open_stack, tag_index);
      }
    }
  } while (exclude_partially_matched_groups(groups));
}

static void append_condition_mismatch_errors(
  hb_array_T* groups,
  hb_array_T* tags,
  hb_array_T** document_errors,
  hb_allocator_T* allocator
) {
  for (size_t group_index = 0; group_index < hb_array_size(groups); group_index++) {
    conditional_tag_group_T* close_group = hb_array_get(groups, group_index);

    if (close_group->matched_count > 0) { continue; }
    if (close_group->mismatched_open_tag_index == NO_TAG_INDEX) { continue; }

    conditional_tag_T* open_tag = hb_array_get(tags, close_group->mismatched_open_tag_index);
    conditional_tag_group_T* open_group = hb_array_get(groups, open_tag->group_index);

    CONDITIONAL_ELEMENT_CONDITION_MISMATCH_ERROR_T* mismatch_error = conditional_element_condition_mismatch_error_init(
      open_tag->tag_name,
      open_group->condition,
      open_group->conditional->location.start.line,
      open_group->conditional->location.start.column,
      close_group->condition,
      close_group->conditional->location.start.line,
      close_group->conditional->location.start.column,
      open_group->conditional->location.start,
      close_group->conditional->location.end,
      allocator
    );

    hb_array_pointer_append_lazy(document_errors, mismatch_error, allocator);
  }
}

static bool is_matched_conditional(hb_array_T* groups, size_t node_index) {
  size_t low = 0;
  size_t high = hb_array_size(groups);

  while (low < high) {
    size_t middle = low + (high - low) / 2;
    conditional_tag_group_T* group = hb_array_get(groups, middle);

    if (group->node_index == node_index) { return group->matched_count > 0; }

    if (group->node_index < node_index) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return false;
}

static AST_HTML_CONDITIONAL_ELEMENT_NODE_T* create_conditional_element(
  hb_array_T* groups,
  hb_array_T* tags,
  size_t close_tag_index,
  hb_allocator_T* allocator
) {
  conditional_tag_T* close = hb_array_get(tags, close_tag_index);
  conditional_tag_T* open = hb_array_get(tags, close->open_tag_index);
  conditional_tag_group_T* close_group = hb_array_get(groups, close->group_index);
  conditional_tag_group_T* open_group = hb_array_get(groups, open->group_index);

  bool is_first_open_tag = close->open_tag_index == open_group->first_tag_index;
  bool is_last_open_tag = close->open_tag_index == open_group->first_tag_index + open_group->tag_count - 1;
  bool is_first_close_tag = close_tag_index == close_group->first_tag_index;
  bool is_last_close_tag = close_tag_index == close_group->first_tag_index + close_group->tag_count - 1;

  AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) open->tag;
  AST_NODE_T* open_conditional = is_first_open_tag ? open_group->conditional : NULL;
  AST_NODE_T* close_conditional = is_last_close_tag ? close_group->conditional : NULL;

  size_t capacity = close_group->node_index - open_group->node_index - 1;

  if (!is_last_open_tag) { capacity++; }
  if (!is_first_close_tag) { capacity++; }

  hb_array_T* body = hb_array_pointer_new(capacity, allocator);
  if (!body) { return NULL; }

  token_T* tag_name = token_copy(open_tag->tag_name, allocator);

  if (!tag_name) {
    hb_array_free(&body);
    return NULL;
  }

  AST_HTML_CONDITIONAL_ELEMENT_NODE_T* element = ast_html_conditional_element_node_init(
    open_group->condition,
    open_conditional,
    open_tag,
    body,
    close->tag,
    close_conditional,
    tag_name,
    hb_string("HTML"),
    open_conditional ? open_conditional->location.start : open->tag->location.start,
    close_conditional ? close_conditional->location.end : close->tag->location.end,
    NULL,
    allocator
  );

  if (!element) {
    token_free(tag_name, allocator);
    hb_array_free(&body);
  }

  return element;
}

static bool create_conditional_elements(hb_array_T* groups, hb_array_T* tags, hb_allocator_T* allocator) {
  for (size_t tag_index = 0; tag_index < hb_array_size(tags); tag_index++) {
    conditional_tag_T* close_tag = hb_array_get(tags, tag_index);
    conditional_tag_group_T* close_group = hb_array_get(groups, close_tag->group_index);

    if (close_group->is_open || close_group->matched_count == 0) { continue; }

    conditional_tag_T* open_tag = hb_array_get(tags, close_tag->open_tag_index);
    open_tag->element = create_conditional_element(groups, tags, tag_index, allocator);

    if (!open_tag->element) { return false; }
  }

  return true;
}

static void free_unused_conditional_elements(hb_array_T* tags, hb_allocator_T* allocator) {
  for (size_t tag_index = 0; tag_index < hb_array_size(tags); tag_index++) {
    conditional_tag_T* tag = hb_array_get(tags, tag_index);

    if (!tag->element) { continue; }

    tag->element->open_conditional = NULL;
    tag->element->close_conditional = NULL;

    ast_node_free((AST_NODE_T*) tag->element, allocator);
  }
}

static void append_to_innermost_body(
  hb_array_T* nodes,
  size_t* kept,
  hb_array_T* tags,
  hb_array_T* open_stack,
  AST_NODE_T* node
) {
  size_t* open_tag_index = hb_array_last(open_stack);

  if (open_tag_index) {
    conditional_tag_T* open_tag = hb_array_get(tags, *open_tag_index);
    hb_array_pointer_append(open_tag->element->body, node);
  } else {
    hb_array_pointer_set(nodes, (*kept)++, node);
  }
}

static void build_conditional_elements(
  hb_array_T* nodes,
  hb_array_T* groups,
  hb_array_T* tags,
  hb_array_T* open_stack
) {
  open_stack->size = 0;

  size_t group_index = 0;
  size_t kept = 0;

  for (size_t node_index = 0; node_index < hb_array_size(nodes); node_index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, node_index);
    conditional_tag_group_T* group = NULL;

    if (!node) { continue; }

    if (group_index < hb_array_size(groups)) {
      group = hb_array_get(groups, group_index);

      if (group->node_index == node_index) {
        group_index++;
      } else {
        group = NULL;
      }
    }

    if (!group || group->matched_count == 0) {
      append_to_innermost_body(nodes, &kept, tags, open_stack, node);
      continue;
    }

    for (size_t offset = 0; offset < group->tag_count; offset++) {
      size_t tag_index = group->first_tag_index + offset;

      if (group->is_open) {
        hb_array_append(open_stack, &tag_index);
        continue;
      }

      conditional_tag_T* close_tag = hb_array_get(tags, tag_index);
      conditional_tag_T* open_tag = hb_array_get(tags, close_tag->open_tag_index);

      open_stack->size--;
      append_to_innermost_body(nodes, &kept, tags, open_stack, (AST_NODE_T*) open_tag->element);
    }
  }

  nodes->size = kept;
}

static void append_multiple_tags_errors(
  hb_array_T* nodes,
  hb_array_T* groups,
  hb_array_T** document_errors,
  hb_allocator_T* allocator
) {
  for (size_t open_index = 0; open_index < hb_array_size(nodes); open_index++) {
    AST_NODE_T* open_node = (AST_NODE_T*) hb_array_pointer_get(nodes, open_index);

    if (!open_node) { continue; }
    if (open_node->type != AST_ERB_IF_NODE && open_node->type != AST_ERB_UNLESS_NODE) { continue; }
    if (!is_simple_erb_conditional(open_node)) { continue; }

    hb_array_T* open_statements = get_erb_conditional_statements(open_node);

    size_t open_tag_count = count_nodes_of_type(open_statements, AST_HTML_OPEN_TAG_NODE);
    if (open_tag_count < 2) { continue; }

    size_t open_close_tag_count = count_nodes_of_type(open_statements, AST_HTML_CLOSE_TAG_NODE);
    if (open_tag_count <= open_close_tag_count) { continue; }
    if (is_matched_conditional(groups, open_index)) { continue; }

    bool open_is_if;
    hb_string_T open_condition = extract_condition_from_erb_content(open_node, &open_is_if);

    if (hb_string_is_null(open_condition)) { continue; }

    for (size_t close_index = open_index + 1; close_index < hb_array_size(nodes); close_index++) {
      AST_NODE_T* close_node = (AST_NODE_T*) hb_array_pointer_get(nodes, close_index);

      if (!close_node) { continue; }
      if (close_node->type != AST_ERB_IF_NODE && close_node->type != AST_ERB_UNLESS_NODE) { continue; }
      if (!is_simple_erb_conditional(close_node)) { continue; }

      hb_array_T* close_statements = get_erb_conditional_statements(close_node);

      size_t close_tag_count = count_nodes_of_type(close_statements, AST_HTML_CLOSE_TAG_NODE);
      if (close_tag_count < 2) { continue; }

      size_t close_open_tag_count = count_nodes_of_type(close_statements, AST_HTML_OPEN_TAG_NODE);
      if (close_tag_count <= close_open_tag_count) { continue; }
      if (is_matched_conditional(groups, close_index)) { continue; }

      bool close_is_if;
      hb_string_T close_condition = extract_condition_from_erb_content(close_node, &close_is_if);

      if (hb_string_is_null(close_condition)) { continue; }

      if (open_is_if == close_is_if && conditions_are_equivalent(open_condition, close_condition)) {
        CONDITIONAL_ELEMENT_MULTIPLE_TAGS_ERROR_T* multiple_tags_error = conditional_element_multiple_tags_error_init(
          open_node->location.start.line,
          open_node->location.start.column,
          open_node->location.start,
          open_node->location.end,
          allocator
        );

        hb_array_pointer_append_lazy(document_errors, multiple_tags_error, allocator);
        break;
      }
    }
  }
}

static void rewrite_conditional_elements(hb_array_T* nodes, hb_array_T** document_errors, hb_allocator_T* allocator) {
  if (!nodes || hb_array_size(nodes) == 0) { return; }

  hb_array_T groups;
  hb_array_T tags;
  hb_array_T open_stack;

  hb_array_init(&groups, sizeof(conditional_tag_group_T), 0, allocator);
  hb_array_init(&tags, sizeof(conditional_tag_T), 0, allocator);
  hb_array_init(&open_stack, sizeof(size_t), 0, allocator);

  if (collect_conditional_tags(nodes, &groups, &tags)
      && hb_array_init(&open_stack, sizeof(size_t), hb_array_size(&tags), allocator)) {
    match_conditional_tags(&groups, &tags, &open_stack);

    append_multiple_tags_errors(nodes, &groups, document_errors, allocator);
    append_condition_mismatch_errors(&groups, &tags, document_errors, allocator);

    if (create_conditional_elements(&groups, &tags, allocator)) {
      build_conditional_elements(nodes, &groups, &tags, &open_stack);
    } else {
      free_unused_conditional_elements(&tags, allocator);
    }
  }

  hb_array_deinit(&open_stack);
  hb_array_deinit(&tags);
  hb_array_deinit(&groups);
}

static bool transform_conditional_elements_visitor(const AST_NODE_T* node, void* data);

static void transform_conditional_elements_in_array(hb_array_T* array, conditional_elements_context_T* context) {
  if (!array) { return; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(array, i);

    if (child) { herb_visit_node(child, transform_conditional_elements_visitor, context); }
  }

  rewrite_conditional_elements(array, context->document_errors, context->allocator);
}

static bool transform_conditional_elements_visitor(const AST_NODE_T* node, void* data) {
  if (!node) { return false; }

  conditional_elements_context_T* context = (conditional_elements_context_T*) data;

  switch (node->type) {
    case AST_DOCUMENT_NODE: {
      AST_DOCUMENT_NODE_T* document = (AST_DOCUMENT_NODE_T*) node;
      transform_conditional_elements_in_array(document->children, context);
      return false;
    }

    case AST_HTML_ELEMENT_NODE: {
      AST_HTML_ELEMENT_NODE_T* element = (AST_HTML_ELEMENT_NODE_T*) node;
      transform_conditional_elements_in_array(element->body, context);
      return false;
    }

    case AST_ERB_IF_NODE: {
      AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) node;
      transform_conditional_elements_in_array(if_node->statements, context);

      if (if_node->subsequent) { herb_visit_node(if_node->subsequent, transform_conditional_elements_visitor, data); }

      return false;
    }

    case AST_ERB_ELSE_NODE: {
      AST_ERB_ELSE_NODE_T* else_node = (AST_ERB_ELSE_NODE_T*) node;
      transform_conditional_elements_in_array(else_node->statements, context);
      return false;
    }

    case AST_ERB_UNLESS_NODE: {
      AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) node;
      transform_conditional_elements_in_array(unless_node->statements, context);

      if (unless_node->else_clause) {
        herb_visit_node((AST_NODE_T*) unless_node->else_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_BLOCK_NODE: {
      AST_ERB_BLOCK_NODE_T* block_node = (AST_ERB_BLOCK_NODE_T*) node;
      transform_conditional_elements_in_array(block_node->body, context);

      if (block_node->rescue_clause) {
        herb_visit_node((AST_NODE_T*) block_node->rescue_clause, transform_conditional_elements_visitor, data);
      }

      if (block_node->else_clause) {
        herb_visit_node((AST_NODE_T*) block_node->else_clause, transform_conditional_elements_visitor, data);
      }

      if (block_node->ensure_clause) {
        herb_visit_node((AST_NODE_T*) block_node->ensure_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_RENDER_NODE: {
      AST_ERB_RENDER_NODE_T* render_node = (AST_ERB_RENDER_NODE_T*) node;
      transform_conditional_elements_in_array(render_node->body, context);

      if (render_node->rescue_clause) {
        herb_visit_node((AST_NODE_T*) render_node->rescue_clause, transform_conditional_elements_visitor, data);
      }

      if (render_node->else_clause) {
        herb_visit_node((AST_NODE_T*) render_node->else_clause, transform_conditional_elements_visitor, data);
      }

      if (render_node->ensure_clause) {
        herb_visit_node((AST_NODE_T*) render_node->ensure_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_ITERATION_BLOCK_NODE: {
      AST_ERB_ITERATION_BLOCK_NODE_T* iteration_block_node = (AST_ERB_ITERATION_BLOCK_NODE_T*) node;
      transform_conditional_elements_in_array(iteration_block_node->body, context);
      return false;
    }

    case AST_ERB_WHILE_NODE: {
      AST_ERB_WHILE_NODE_T* while_node = (AST_ERB_WHILE_NODE_T*) node;
      transform_conditional_elements_in_array(while_node->statements, context);
      return false;
    }

    case AST_ERB_UNTIL_NODE: {
      AST_ERB_UNTIL_NODE_T* until_node = (AST_ERB_UNTIL_NODE_T*) node;
      transform_conditional_elements_in_array(until_node->statements, context);
      return false;
    }

    case AST_ERB_FOR_NODE: {
      AST_ERB_FOR_NODE_T* for_node = (AST_ERB_FOR_NODE_T*) node;
      transform_conditional_elements_in_array(for_node->statements, context);
      return false;
    }

    case AST_ERB_CASE_NODE: {
      AST_ERB_CASE_NODE_T* case_node = (AST_ERB_CASE_NODE_T*) node;
      transform_conditional_elements_in_array(case_node->children, context);

      for (size_t i = 0; i < hb_array_size(case_node->conditions); i++) {
        AST_NODE_T* when = (AST_NODE_T*) hb_array_pointer_get(case_node->conditions, i);
        if (when) { herb_visit_node(when, transform_conditional_elements_visitor, data); }
      }

      if (case_node->else_clause) {
        herb_visit_node((AST_NODE_T*) case_node->else_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_CASE_MATCH_NODE: {
      AST_ERB_CASE_MATCH_NODE_T* case_match_node = (AST_ERB_CASE_MATCH_NODE_T*) node;
      transform_conditional_elements_in_array(case_match_node->children, context);

      for (size_t i = 0; i < hb_array_size(case_match_node->conditions); i++) {
        AST_NODE_T* in_node = (AST_NODE_T*) hb_array_pointer_get(case_match_node->conditions, i);
        if (in_node) { herb_visit_node(in_node, transform_conditional_elements_visitor, data); }
      }

      if (case_match_node->else_clause) {
        herb_visit_node((AST_NODE_T*) case_match_node->else_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_WHEN_NODE: {
      AST_ERB_WHEN_NODE_T* when_node = (AST_ERB_WHEN_NODE_T*) node;
      transform_conditional_elements_in_array(when_node->statements, context);
      return false;
    }

    case AST_ERB_IN_NODE: {
      AST_ERB_IN_NODE_T* in_node = (AST_ERB_IN_NODE_T*) node;
      transform_conditional_elements_in_array(in_node->statements, context);
      return false;
    }

    case AST_ERB_BEGIN_NODE: {
      AST_ERB_BEGIN_NODE_T* begin_node = (AST_ERB_BEGIN_NODE_T*) node;
      transform_conditional_elements_in_array(begin_node->statements, context);

      if (begin_node->rescue_clause) {
        herb_visit_node((AST_NODE_T*) begin_node->rescue_clause, transform_conditional_elements_visitor, data);
      }

      if (begin_node->else_clause) {
        herb_visit_node((AST_NODE_T*) begin_node->else_clause, transform_conditional_elements_visitor, data);
      }

      if (begin_node->ensure_clause) {
        herb_visit_node((AST_NODE_T*) begin_node->ensure_clause, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_RESCUE_NODE: {
      AST_ERB_RESCUE_NODE_T* rescue_node = (AST_ERB_RESCUE_NODE_T*) node;
      transform_conditional_elements_in_array(rescue_node->statements, context);

      if (rescue_node->subsequent) {
        herb_visit_node((AST_NODE_T*) rescue_node->subsequent, transform_conditional_elements_visitor, data);
      }

      return false;
    }

    case AST_ERB_ENSURE_NODE: {
      AST_ERB_ENSURE_NODE_T* ensure_node = (AST_ERB_ENSURE_NODE_T*) node;
      transform_conditional_elements_in_array(ensure_node->statements, context);
      return false;
    }

    default: return true;
  }
}

void herb_transform_conditional_elements(AST_DOCUMENT_NODE_T* document, hb_allocator_T* allocator) {
  conditional_elements_context_T context = { .document_errors = &document->base.errors, .allocator = allocator };
  herb_visit_node((AST_NODE_T*) document, transform_conditional_elements_visitor, &context);
}
