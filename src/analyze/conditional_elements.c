#include "../include/analyze/conditional_elements.h"
#include "../include/ast/ast_nodes.h"
#include "../include/errors.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_string.h"
#include "../include/macros.h"
#include "../include/visitor.h"

#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  AST_NODE_T* node;
  hb_array_T* array;
} conditional_elements_work_T;

typedef struct {
  conditional_elements_work_T* items;
  size_t size;
  size_t capacity;
} conditional_elements_work_list_T;

typedef struct {
  hb_array_T** document_errors;
  hb_allocator_T* allocator;
  conditional_elements_work_list_T pending;
  bool iterative;
  size_t depth;
} conditional_elements_context_T;

static void conditional_elements_work_list_push(
  conditional_elements_work_list_T* list,
  conditional_elements_work_T work
) {
  if (list->size == list->capacity) {
    size_t capacity = list->capacity == 0 ? 64 : list->capacity * 2;
    conditional_elements_work_T* items = realloc(list->items, capacity * sizeof(conditional_elements_work_T));

    if (items == NULL) { return; }

    list->items = items;
    list->capacity = capacity;
  }

  list->items[list->size++] = work;
}

static void schedule_conditional_elements_visit(conditional_elements_context_T* context, AST_NODE_T* node);
static void schedule_conditional_elements_rewrite(conditional_elements_context_T* context, hb_array_T* array);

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

static bool contains_single_open_tag(hb_array_T* statements, AST_HTML_OPEN_TAG_NODE_T** out_tag) {
  if (!statements || hb_array_size(statements) == 0) { return false; }

  *out_tag = NULL;
  size_t tag_count = 0;

  for (size_t statement_index = 0; statement_index < hb_array_size(statements); statement_index++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(statements, statement_index);

    if (!child) { continue; }
    if (child->type == AST_WHITESPACE_NODE) { continue; }

    if (child->type == AST_HTML_TEXT_NODE) {
      AST_HTML_TEXT_NODE_T* text = (AST_HTML_TEXT_NODE_T*) child;
      if (hb_string_is_blank(text->content)) { continue; }

      return false;
    }

    if (child->type == AST_HTML_OPEN_TAG_NODE) {
      AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) child;

      if (open_tag->is_void) { return false; }

      *out_tag = open_tag;
      tag_count++;

      if (tag_count > 1) { return false; }

      continue;
    }

    return false;
  }

  return tag_count == 1;
}

static bool contains_single_close_tag(hb_array_T* statements, AST_HTML_CLOSE_TAG_NODE_T** out_tag) {
  if (!statements || hb_array_size(statements) == 0) { return false; }

  *out_tag = NULL;
  size_t tag_count = 0;

  for (size_t statement_index = 0; statement_index < hb_array_size(statements); statement_index++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(statements, statement_index);
    if (!child) { continue; }

    if (child->type == AST_WHITESPACE_NODE) { continue; }

    if (child->type == AST_HTML_TEXT_NODE) {
      AST_HTML_TEXT_NODE_T* text = (AST_HTML_TEXT_NODE_T*) child;
      if (hb_string_is_blank(text->content)) { continue; }

      return false;
    }

    if (child->type == AST_HTML_CLOSE_TAG_NODE) {
      *out_tag = (AST_HTML_CLOSE_TAG_NODE_T*) child;
      tag_count++;

      if (tag_count > 1) { return false; }

      continue;
    }

    return false;
  }

  return tag_count == 1;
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

typedef struct {
  size_t open_index;
  AST_NODE_T* open_conditional;
  AST_HTML_OPEN_TAG_NODE_T* open_tag;
  hb_string_T tag_name;
  hb_string_T condition;
  bool is_if;
} conditional_open_tag_T;

static void rewrite_conditional_elements(hb_array_T* nodes, hb_array_T** document_errors, hb_allocator_T* allocator) {
  if (!nodes || hb_array_size(nodes) == 0) { return; }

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

  hb_array_T open_stack;
  hb_array_init(&open_stack, sizeof(conditional_open_tag_T), 0, allocator);

  for (size_t node_index = 0; node_index < hb_array_size(nodes); node_index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, node_index);

    if (!node) { continue; }
    if (node->type != AST_ERB_IF_NODE && node->type != AST_ERB_UNLESS_NODE) { continue; }
    if (!is_simple_erb_conditional(node)) { continue; }

    hb_array_T* statements = get_erb_conditional_statements(node);
    AST_HTML_OPEN_TAG_NODE_T* open_tag = NULL;

    if (contains_single_open_tag(statements, &open_tag)) {
      bool is_if;
      hb_string_T condition = extract_condition_from_erb_content(node, &is_if);

      conditional_open_tag_T entry = {
        .open_index = node_index,
        .open_conditional = node,
        .open_tag = open_tag,
        .tag_name = open_tag->tag_name->value,
        .condition = condition,
        .is_if = is_if,
      };

      if (!hb_array_append(&open_stack, &entry)) {
        hb_array_deinit(&open_stack);
        return;
      }
    }
  }

  bool rewritten = false;
  hb_array_T consumed_indices;
  hb_array_init(&consumed_indices, sizeof(size_t), 0, allocator);

  for (size_t node_index = 0; node_index < hb_array_size(nodes); node_index++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, node_index);

    if (!node) { continue; }
    if (node->type != AST_ERB_IF_NODE && node->type != AST_ERB_UNLESS_NODE) { continue; }
    if (!is_simple_erb_conditional(node)) { continue; }

    hb_array_T* statements = get_erb_conditional_statements(node);
    AST_HTML_CLOSE_TAG_NODE_T* close_tag = NULL;

    if (!contains_single_close_tag(statements, &close_tag)) { continue; }

    conditional_open_tag_T* matched_open = NULL;
    size_t matched_stack_index = (size_t) -1;

    conditional_open_tag_T* mismatched_open = NULL;
    hb_string_T mismatched_close_condition = HB_STRING_NULL;

    for (size_t stack_index = hb_array_size(&open_stack); stack_index > 0; stack_index--) {
      conditional_open_tag_T* entry = hb_array_get(&open_stack, stack_index - 1);

      if (!hb_string_equals_case_insensitive(entry->tag_name, close_tag->tag_name->value)) { continue; }

      bool close_is_if;
      hb_string_T close_condition = extract_condition_from_erb_content(node, &close_is_if);

      if (entry->is_if != close_is_if) { continue; }

      if (!conditions_are_equivalent(entry->condition, close_condition)) {
        if (!mismatched_open && entry->open_index < node_index) {
          mismatched_open = entry;
          mismatched_close_condition = close_condition;
        }

        continue;
      }

      if (!hb_string_is_null(mismatched_close_condition)) {
        mismatched_close_condition = HB_STRING_NULL;
        mismatched_open = NULL;
      }

      if (entry->open_index >= node_index) { continue; }

      matched_open = entry;
      matched_stack_index = stack_index - 1;

      break;
    }

    if (!matched_open && mismatched_open && !hb_string_is_null(mismatched_close_condition)) {
      CONDITIONAL_ELEMENT_CONDITION_MISMATCH_ERROR_T* mismatch_error =
        conditional_element_condition_mismatch_error_init(
          mismatched_open->tag_name,
          mismatched_open->condition,
          mismatched_open->open_conditional->location.start.line,
          mismatched_open->open_conditional->location.start.column,
          mismatched_close_condition,
          node->location.start.line,
          node->location.start.column,
          mismatched_open->open_conditional->location.start,
          node->location.end,
          allocator
        );

      hb_array_pointer_append_lazy(document_errors, mismatch_error, allocator);
      continue;
    }

    if (!matched_open) { continue; }

    hb_array_T* body = hb_array_pointer_new(node_index - matched_open->open_index - 1, allocator);

    if (!body) {
      hb_array_remove(&open_stack, matched_stack_index);
      continue;
    }

    for (size_t body_index = matched_open->open_index + 1; body_index < node_index; body_index++) {
      AST_NODE_T* body_node = (AST_NODE_T*) hb_array_pointer_get(nodes, body_index);

      if (body_node) { hb_array_pointer_append(body, body_node); }
    }

    position_T start_position = matched_open->open_conditional->location.start;
    position_T end_position = node->location.end;
    hb_array_T* errors = NULL;

    AST_HTML_CONDITIONAL_ELEMENT_NODE_T* conditional_element = ast_html_conditional_element_node_init(
      matched_open->condition,
      matched_open->open_conditional,
      matched_open->open_tag,
      body,
      (AST_NODE_T*) close_tag,
      node,
      token_copy(matched_open->open_tag->tag_name, allocator),
      hb_string("HTML"),
      start_position,
      end_position,
      errors,
      allocator
    );

    for (size_t body_index = matched_open->open_index + 1; body_index < node_index; body_index++) {
      hb_array_append(&consumed_indices, &body_index);
      hb_array_pointer_set(nodes, body_index, NULL);
    }

    hb_array_pointer_set(nodes, matched_open->open_index, conditional_element);

    hb_array_append(&consumed_indices, &node_index);
    hb_array_pointer_set(nodes, node_index, NULL);

    rewritten = true;

    while (matched_stack_index < hb_array_size(&open_stack)) {
      conditional_open_tag_T* entry = hb_array_get(&open_stack, matched_stack_index);
      if (entry->open_index >= node_index) { break; }

      hb_array_remove(&open_stack, matched_stack_index);
    }
  }

  hb_array_deinit(&open_stack);

  if (rewritten) {
    size_t kept = 0;

    for (size_t node_index = 0; node_index < hb_array_size(nodes); node_index++) {
      bool consumed = false;

      for (size_t consumed_index = 0; consumed_index < hb_array_size(&consumed_indices); consumed_index++) {
        if (*(size_t*) hb_array_get(&consumed_indices, consumed_index) == node_index) {
          consumed = true;
          break;
        }
      }

      if (!consumed) {
        AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, node_index);
        if (node) { hb_array_pointer_set(nodes, kept++, node); }
      }
    }

    nodes->size = kept;
  }

  hb_array_deinit(&consumed_indices);
}

static bool transform_conditional_elements_visitor(const AST_NODE_T* node, void* data);

static void push_conditional_elements_child(const AST_NODE_T* child, void* data) {
  if (child) {
    conditional_elements_work_list_push(
      (conditional_elements_work_list_T*) data,
      (conditional_elements_work_T) { .node = (AST_NODE_T*) child, .array = NULL }
    );
  }
}

static void run_conditional_elements_iteratively(conditional_elements_context_T* context, AST_NODE_T* root) {
  conditional_elements_work_list_T stack = { .items = NULL, .size = 0, .capacity = 0 };
  conditional_elements_work_list_T outer_pending = context->pending;

  context->pending = (conditional_elements_work_list_T) { .items = NULL, .size = 0, .capacity = 0 };
  context->iterative = true;

  conditional_elements_work_list_push(&stack, (conditional_elements_work_T) { .node = root, .array = NULL });

  while (stack.size > 0) {
    conditional_elements_work_T work = stack.items[--stack.size];

    if (work.array) {
      rewrite_conditional_elements(work.array, context->document_errors, context->allocator);
      continue;
    }

    context->pending.size = 0;

    if (transform_conditional_elements_visitor(work.node, context)) {
      herb_visit_each_child_node_in_reverse(work.node, push_conditional_elements_child, &stack);
      continue;
    }

    for (size_t index = context->pending.size; index > 0; index--) {
      conditional_elements_work_list_push(&stack, context->pending.items[index - 1]);
    }
  }

  free(stack.items);
  free(context->pending.items);

  context->pending = outer_pending;
  context->iterative = false;
}

static void visit_conditional_elements_child(const AST_NODE_T* child, void* data) {
  if (child) { schedule_conditional_elements_visit((conditional_elements_context_T*) data, (AST_NODE_T*) child); }
}

static void schedule_conditional_elements_visit(conditional_elements_context_T* context, AST_NODE_T* node) {
  if (context->iterative) {
    conditional_elements_work_list_push(
      &context->pending,
      (conditional_elements_work_T) { .node = node, .array = NULL }
    );
    return;
  }

  if (context->depth >= HERB_WALK_RECURSION_LIMIT) {
    run_conditional_elements_iteratively(context, node);
    return;
  }

  context->depth++;

  if (transform_conditional_elements_visitor(node, context)) {
    herb_visit_each_child_node(node, visit_conditional_elements_child, context);
  }

  context->depth--;
}

static void schedule_conditional_elements_rewrite(conditional_elements_context_T* context, hb_array_T* array) {
  if (context->iterative) {
    conditional_elements_work_list_push(
      &context->pending,
      (conditional_elements_work_T) { .node = NULL, .array = array }
    );
    return;
  }

  rewrite_conditional_elements(array, context->document_errors, context->allocator);
}

static void transform_conditional_elements_in_array(hb_array_T* array, conditional_elements_context_T* context) {
  if (!array) { return; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(array, i);

    if (child) { schedule_conditional_elements_visit(context, child); }
  }

  schedule_conditional_elements_rewrite(context, array);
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

      if (if_node->subsequent) { schedule_conditional_elements_visit(context, if_node->subsequent); }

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
        schedule_conditional_elements_visit(context, (AST_NODE_T*) unless_node->else_clause);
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
        if (when) { schedule_conditional_elements_visit(context, when); }
      }

      if (case_node->else_clause) {
        schedule_conditional_elements_visit(context, (AST_NODE_T*) case_node->else_clause);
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
        schedule_conditional_elements_visit(context, (AST_NODE_T*) begin_node->rescue_clause);
      }

      if (begin_node->else_clause) {
        schedule_conditional_elements_visit(context, (AST_NODE_T*) begin_node->else_clause);
      }

      if (begin_node->ensure_clause) {
        schedule_conditional_elements_visit(context, (AST_NODE_T*) begin_node->ensure_clause);
      }

      return false;
    }

    case AST_ERB_RESCUE_NODE: {
      AST_ERB_RESCUE_NODE_T* rescue_node = (AST_ERB_RESCUE_NODE_T*) node;
      transform_conditional_elements_in_array(rescue_node->statements, context);

      if (rescue_node->subsequent) {
        schedule_conditional_elements_visit(context, (AST_NODE_T*) rescue_node->subsequent);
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
  conditional_elements_context_T context = { .document_errors = &document->base.errors,
                                             .allocator = allocator,
                                             .iterative = false,
                                             .depth = 0 };
  context.pending = (conditional_elements_work_list_T) { .items = NULL, .size = 0, .capacity = 0 };

  schedule_conditional_elements_visit(&context, (AST_NODE_T*) document);
}
