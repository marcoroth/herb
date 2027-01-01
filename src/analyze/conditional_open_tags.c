#include "../include/analyze/conditional_open_tags.h"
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
} conditional_open_tags_work_T;

typedef struct {
  conditional_open_tags_work_T* items;
  size_t size;
  size_t capacity;
} conditional_open_tags_work_list_T;

typedef struct {
  hb_array_T* document_errors;
  hb_allocator_T* allocator;
  conditional_open_tags_work_list_T pending;
  bool iterative;
  size_t depth;
} conditional_open_tags_context_T;

static void conditional_open_tags_work_list_push(
  conditional_open_tags_work_list_T* list,
  conditional_open_tags_work_T work
) {
  if (list->size == list->capacity) {
    size_t capacity = list->capacity == 0 ? 64 : list->capacity * 2;
    conditional_open_tags_work_T* items = realloc(list->items, capacity * sizeof(conditional_open_tags_work_T));

    if (items == NULL) { return; }

    list->items = items;
    list->capacity = capacity;
  }

  list->items[list->size++] = work;
}

static void schedule_conditional_open_tags_visit(conditional_open_tags_context_T* context, AST_NODE_T* node);
static void schedule_conditional_open_tags_rewrite(conditional_open_tags_context_T* context, hb_array_T* array);
static void rewrite_conditional_open_tags(hb_array_T* nodes, hb_array_T* document_errors, hb_allocator_T* allocator);

static bool transform_conditional_open_tags_visitor(const AST_NODE_T* node, void* data);

static void push_conditional_open_tags_child(const AST_NODE_T* child, void* data) {
  if (child) {
    conditional_open_tags_work_list_push(
      (conditional_open_tags_work_list_T*) data,
      (conditional_open_tags_work_T) { .node = (AST_NODE_T*) child, .array = NULL }
    );
  }
}

static void run_conditional_open_tags_iteratively(conditional_open_tags_context_T* context, AST_NODE_T* root) {
  conditional_open_tags_work_list_T stack = { .items = NULL, .size = 0, .capacity = 0 };
  conditional_open_tags_work_list_T outer_pending = context->pending;

  context->pending = (conditional_open_tags_work_list_T) { .items = NULL, .size = 0, .capacity = 0 };
  context->iterative = true;

  conditional_open_tags_work_list_push(&stack, (conditional_open_tags_work_T) { .node = root, .array = NULL });

  while (stack.size > 0) {
    conditional_open_tags_work_T work = stack.items[--stack.size];

    if (work.array) {
      rewrite_conditional_open_tags(work.array, context->document_errors, context->allocator);
      continue;
    }

    context->pending.size = 0;

    if (transform_conditional_open_tags_visitor(work.node, context)) {
      herb_visit_each_child_node_in_reverse(work.node, push_conditional_open_tags_child, &stack);
      continue;
    }

    for (size_t index = context->pending.size; index > 0; index--) {
      conditional_open_tags_work_list_push(&stack, context->pending.items[index - 1]);
    }
  }

  free(stack.items);
  free(context->pending.items);

  context->pending = outer_pending;
  context->iterative = false;
}

static void visit_conditional_open_tags_child(const AST_NODE_T* child, void* data) {
  if (child) { schedule_conditional_open_tags_visit((conditional_open_tags_context_T*) data, (AST_NODE_T*) child); }
}

static void schedule_conditional_open_tags_visit(conditional_open_tags_context_T* context, AST_NODE_T* node) {
  if (context->iterative) {
    conditional_open_tags_work_list_push(
      &context->pending,
      (conditional_open_tags_work_T) { .node = node, .array = NULL }
    );
    return;
  }

  if (context->depth >= HERB_WALK_RECURSION_LIMIT) {
    run_conditional_open_tags_iteratively(context, node);
    return;
  }

  context->depth++;

  if (transform_conditional_open_tags_visitor(node, context)) {
    herb_visit_each_child_node(node, visit_conditional_open_tags_child, context);
  }

  context->depth--;
}

static void schedule_conditional_open_tags_rewrite(conditional_open_tags_context_T* context, hb_array_T* array) {
  if (context->iterative) {
    conditional_open_tags_work_list_push(
      &context->pending,
      (conditional_open_tags_work_T) { .node = NULL, .array = array }
    );
    return;
  }

  rewrite_conditional_open_tags(array, context->document_errors, context->allocator);
}
static void transform_conditional_open_tags_in_array(hb_array_T* array, conditional_open_tags_context_T* context);

static bool is_non_void_open_tag(AST_NODE_T* node) {
  if (!node || node->type != AST_HTML_OPEN_TAG_NODE) { return false; }

  AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) node;

  return !open_tag->is_void;
}

static hb_string_T get_open_tag_name(AST_HTML_OPEN_TAG_NODE_T* open_tag) {
  if (!open_tag || !open_tag->tag_name) { return HB_STRING_NULL; }

  return open_tag->tag_name->value;
}

typedef struct {
  AST_HTML_OPEN_TAG_NODE_T* tag;
  AST_HTML_OPEN_TAG_NODE_T* second_tag;
  bool has_multiple_tags;
} single_open_tag_result_T;

static bool has_matching_close_tag_in_statements(hb_array_T* statements, size_t open_tag_index, hb_string_T tag_name) {
  if (!statements || hb_string_is_empty(tag_name)) { return false; }

  int depth = 0;

  for (size_t i = open_tag_index + 1; i < hb_array_size(statements); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(statements, i);

    if (!node) { continue; }

    if (node->type == AST_HTML_OPEN_TAG_NODE) {
      AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) node;

      if (open_tag->tag_name && !hb_string_is_empty(open_tag->tag_name->value)) {
        if (hb_string_equals_case_insensitive(tag_name, open_tag->tag_name->value)) { depth++; }
      }
    } else if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      AST_HTML_CLOSE_TAG_NODE_T* close_tag = (AST_HTML_CLOSE_TAG_NODE_T*) node;

      if (close_tag->tag_name && !hb_string_is_empty(close_tag->tag_name->value)) {
        if (hb_string_equals_case_insensitive(tag_name, close_tag->tag_name->value)) {
          if (depth == 0) { return true; }
          depth--;
        }
      }
    }
  }

  return false;
}

static single_open_tag_result_T get_single_open_tag_from_statements(hb_array_T* statements) {
  single_open_tag_result_T result = { .tag = NULL, .second_tag = NULL, .has_multiple_tags = false };

  if (!statements || hb_array_size(statements) == 0) { return result; }

  size_t tag_count = 0;
  size_t first_tag_index = 0;

  for (size_t i = 0; i < hb_array_size(statements); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(statements, i);

    if (!node) { continue; }

    if (node->type == AST_HTML_TEXT_NODE) {
      AST_HTML_TEXT_NODE_T* text = (AST_HTML_TEXT_NODE_T*) node;
      if (hb_string_is_blank(text->content)) { continue; }

      if (result.tag) {
        hb_string_T tag_name = get_open_tag_name(result.tag);

        if (!hb_string_is_empty(tag_name)
            && has_matching_close_tag_in_statements(statements, first_tag_index, tag_name)) {
          result.tag = NULL;
          result.has_multiple_tags = false;
          result.second_tag = NULL;
        }
      }
      return result;
    }

    if (is_non_void_open_tag(node)) {
      tag_count++;

      if (tag_count == 1) {
        result.tag = (AST_HTML_OPEN_TAG_NODE_T*) node;
        first_tag_index = i;
      } else if (tag_count == 2) {
        result.second_tag = (AST_HTML_OPEN_TAG_NODE_T*) node;
        result.has_multiple_tags = true;
      }

      continue;
    }
  }

  if (tag_count != 1) {
    result.tag = NULL;

    if (result.has_multiple_tags && result.second_tag) {
      hb_string_T first_tag_name =
        get_open_tag_name((AST_HTML_OPEN_TAG_NODE_T*) hb_array_pointer_get(statements, first_tag_index));
      bool first_has_close = !hb_string_is_empty(first_tag_name)
                          && has_matching_close_tag_in_statements(statements, first_tag_index, first_tag_name);

      if (first_has_close) {
        result.has_multiple_tags = false;
        result.second_tag = NULL;
      }
    }
  }

  if (result.tag) {
    hb_string_T tag_name = get_open_tag_name(result.tag);

    if (!hb_string_is_empty(tag_name) && has_matching_close_tag_in_statements(statements, first_tag_index, tag_name)) {
      result.tag = NULL;
    }
  }

  return result;
}

static hb_string_T check_erb_if_conditional_open_tag(AST_ERB_IF_NODE_T* if_node) {
  if (!if_node) { return HB_STRING_NULL; }

  if (!if_node->subsequent) { return HB_STRING_NULL; }

  single_open_tag_result_T if_result = get_single_open_tag_from_statements(if_node->statements);
  if (!if_result.tag) { return HB_STRING_NULL; }

  hb_string_T common_tag_name = get_open_tag_name(if_result.tag);
  if (hb_string_is_null(common_tag_name)) { return HB_STRING_NULL; }

  AST_NODE_T* current = if_node->subsequent;
  bool ends_with_else = false;

  while (current) {
    hb_array_T* branch_statements = NULL;
    AST_NODE_T* next_subsequent = NULL;

    if (current->type == AST_ERB_IF_NODE) {
      AST_ERB_IF_NODE_T* elsif_node = (AST_ERB_IF_NODE_T*) current;
      branch_statements = elsif_node->statements;
      next_subsequent = elsif_node->subsequent;
    } else if (current->type == AST_ERB_ELSE_NODE) {
      AST_ERB_ELSE_NODE_T* else_node = (AST_ERB_ELSE_NODE_T*) current;
      branch_statements = else_node->statements;
      next_subsequent = NULL;
      ends_with_else = true;
    } else {
      return HB_STRING_NULL;
    }

    single_open_tag_result_T branch_result = get_single_open_tag_from_statements(branch_statements);
    if (!branch_result.tag) { return HB_STRING_NULL; }

    hb_string_T branch_tag_name = get_open_tag_name(branch_result.tag);
    if (hb_string_is_null(branch_tag_name)) { return HB_STRING_NULL; }

    if (!hb_string_equals_case_insensitive(common_tag_name, branch_tag_name)) { return HB_STRING_NULL; }

    current = next_subsequent;
  }

  if (!ends_with_else) { return HB_STRING_NULL; }

  return common_tag_name;
}

static hb_string_T check_erb_unless_conditional_open_tag(AST_ERB_UNLESS_NODE_T* unless_node) {
  if (!unless_node) { return HB_STRING_NULL; }
  if (!unless_node->else_clause) { return HB_STRING_NULL; }

  single_open_tag_result_T unless_result = get_single_open_tag_from_statements(unless_node->statements);
  if (!unless_result.tag) { return HB_STRING_NULL; }

  hb_string_T common_tag_name = get_open_tag_name(unless_result.tag);
  if (hb_string_is_null(common_tag_name)) { return HB_STRING_NULL; }

  single_open_tag_result_T else_result = get_single_open_tag_from_statements(unless_node->else_clause->statements);
  if (!else_result.tag) { return HB_STRING_NULL; }

  hb_string_T else_tag_name = get_open_tag_name(else_result.tag);
  if (hb_string_is_null(else_tag_name)) { return HB_STRING_NULL; }

  if (!hb_string_equals_case_insensitive(common_tag_name, else_tag_name)) { return HB_STRING_NULL; }

  return common_tag_name;
}

static size_t find_matching_close_tag(
  hb_array_T* siblings,
  size_t start_index,
  hb_string_T tag_name,
  AST_HTML_CLOSE_TAG_NODE_T** out_close_tag
) {
  *out_close_tag = NULL;

  for (size_t i = start_index + 1; i < hb_array_size(siblings); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(siblings, i);
    if (!node) { continue; }

    if (node->type == AST_HTML_CLOSE_TAG_NODE) {
      AST_HTML_CLOSE_TAG_NODE_T* close_tag = (AST_HTML_CLOSE_TAG_NODE_T*) node;

      if (close_tag->tag_name && !hb_string_is_empty(close_tag->tag_name->value)) {
        if (hb_string_equals_case_insensitive(tag_name, close_tag->tag_name->value)) {
          *out_close_tag = close_tag;
          return i;
        }
      }
    }
  }

  return (size_t) -1;
}

static token_T* get_first_branch_tag_name_token(AST_ERB_IF_NODE_T* if_node) {
  single_open_tag_result_T result = get_single_open_tag_from_statements(if_node->statements);

  return result.tag ? result.tag->tag_name : NULL;
}

static token_T* get_first_branch_tag_name_token_unless(AST_ERB_UNLESS_NODE_T* unless_node) {
  single_open_tag_result_T result = get_single_open_tag_from_statements(unless_node->statements);

  return result.tag ? result.tag->tag_name : NULL;
}

static void add_multiple_tags_error_to_erb_node(
  AST_NODE_T* erb_node,
  AST_HTML_OPEN_TAG_NODE_T* second_tag,
  hb_allocator_T* allocator
) {
  if (!erb_node || !second_tag) { return; }

  CONDITIONAL_ELEMENT_MULTIPLE_TAGS_ERROR_T* error = conditional_element_multiple_tags_error_init(
    second_tag->base.location.start.line,
    second_tag->base.location.start.column,
    erb_node->location.start,
    erb_node->location.end,
    allocator
  );

  hb_array_pointer_append_lazy(&erb_node->errors, error, allocator);
}

static void check_and_report_multiple_tags_in_if(AST_ERB_IF_NODE_T* if_node, hb_allocator_T* allocator) {
  if (!if_node || !if_node->subsequent) { return; }

  single_open_tag_result_T if_result = get_single_open_tag_from_statements(if_node->statements);

  if (if_result.has_multiple_tags) {
    add_multiple_tags_error_to_erb_node((AST_NODE_T*) if_node, if_result.second_tag, allocator);
    return;
  }

  if (!if_result.tag) { return; }

  AST_NODE_T* current = if_node->subsequent;
  bool ends_with_else = false;

  while (current) {
    hb_array_T* branch_statements = NULL;
    AST_NODE_T* next_subsequent = NULL;

    if (current->type == AST_ERB_IF_NODE) {
      AST_ERB_IF_NODE_T* elsif_node = (AST_ERB_IF_NODE_T*) current;
      branch_statements = elsif_node->statements;
      next_subsequent = elsif_node->subsequent;
    } else if (current->type == AST_ERB_ELSE_NODE) {
      AST_ERB_ELSE_NODE_T* else_node = (AST_ERB_ELSE_NODE_T*) current;
      branch_statements = else_node->statements;
      next_subsequent = NULL;
      ends_with_else = true;
    } else {
      return;
    }

    single_open_tag_result_T branch_result = get_single_open_tag_from_statements(branch_statements);
    if (branch_result.has_multiple_tags) {
      add_multiple_tags_error_to_erb_node(current, branch_result.second_tag, allocator);
      return;
    }
    if (!branch_result.tag) { return; }

    current = next_subsequent;
  }

  (void) ends_with_else;
}

static void check_and_report_multiple_tags_in_unless(AST_ERB_UNLESS_NODE_T* unless_node, hb_allocator_T* allocator) {
  if (!unless_node || !unless_node->else_clause) { return; }

  single_open_tag_result_T unless_result = get_single_open_tag_from_statements(unless_node->statements);

  if (unless_result.has_multiple_tags) {
    add_multiple_tags_error_to_erb_node((AST_NODE_T*) unless_node, unless_result.second_tag, allocator);
    return;
  }

  if (!unless_result.tag) { return; }

  single_open_tag_result_T else_result = get_single_open_tag_from_statements(unless_node->else_clause->statements);

  if (else_result.has_multiple_tags) {
    add_multiple_tags_error_to_erb_node((AST_NODE_T*) unless_node->else_clause, else_result.second_tag, allocator);
    return;
  }
}

static void rewrite_conditional_open_tags(hb_array_T* nodes, hb_array_T* document_errors, hb_allocator_T* allocator) {
  (void) document_errors;

  if (!nodes || hb_array_size(nodes) == 0) { return; }

  bool rewritten = false;

  for (size_t i = 0; i < hb_array_size(nodes); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, i);
    if (!node) { continue; }

    hb_string_T tag_name = HB_STRING_NULL;
    AST_NODE_T* conditional_node = NULL;
    token_T* tag_name_token = NULL;

    if (node->type == AST_ERB_IF_NODE) {
      AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) node;
      tag_name = check_erb_if_conditional_open_tag(if_node);

      if (!hb_string_is_null(tag_name)) {
        conditional_node = node;
        tag_name_token = get_first_branch_tag_name_token(if_node);
      } else {
        check_and_report_multiple_tags_in_if(if_node, allocator);
      }
    } else if (node->type == AST_ERB_UNLESS_NODE) {
      AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) node;
      tag_name = check_erb_unless_conditional_open_tag(unless_node);

      if (!hb_string_is_null(tag_name)) {
        conditional_node = node;
        tag_name_token = get_first_branch_tag_name_token_unless(unless_node);
      } else {
        check_and_report_multiple_tags_in_unless(unless_node, allocator);
      }
    }

    if (hb_string_is_null(tag_name) || !conditional_node || !tag_name_token) { continue; }

    AST_HTML_CLOSE_TAG_NODE_T* close_tag = NULL;
    size_t close_index = find_matching_close_tag(nodes, i, tag_name, &close_tag);

    if (close_index == (size_t) -1 || !close_tag) { continue; }

    hb_array_T* body = hb_array_pointer_new(close_index - i - 1, allocator);

    if (!body) { continue; }

    for (size_t j = i + 1; j < close_index; j++) {
      AST_NODE_T* body_node = (AST_NODE_T*) hb_array_pointer_get(nodes, j);
      if (body_node) { hb_array_pointer_append(body, body_node); }
    }

    position_T start_position = conditional_node->location.start;
    position_T end_position = close_tag->base.location.end;

    hb_array_T* conditional_open_tag_errors = hb_array_pointer_new(0, allocator);

    AST_HTML_CONDITIONAL_OPEN_TAG_NODE_T* conditional_open_tag = ast_html_conditional_open_tag_node_init(
      conditional_node,
      token_copy(tag_name_token, allocator),
      false,
      conditional_node->location.start,
      conditional_node->location.end,
      conditional_open_tag_errors,
      allocator
    );

    hb_array_T* element_errors = hb_array_pointer_new(0, allocator);

    AST_HTML_ELEMENT_NODE_T* element = ast_html_element_node_init(
      (AST_NODE_T*) conditional_open_tag,
      token_copy(tag_name_token, allocator),
      body,
      (AST_NODE_T*) close_tag,
      false,
      hb_string("HTML"),
      start_position,
      end_position,
      element_errors,
      allocator
    );

    hb_array_pointer_set(nodes, i, element);

    for (size_t j = i + 1; j <= close_index; j++) {
      hb_array_pointer_set(nodes, j, NULL);
    }

    rewritten = true;
    i = close_index;
  }

  if (rewritten) {
    size_t kept = 0;

    for (size_t i = 0; i < hb_array_size(nodes); i++) {
      AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, i);
      if (node) { hb_array_pointer_set(nodes, kept++, node); }
    }

    nodes->size = kept;
  }
}

static void transform_conditional_open_tags_in_array(hb_array_T* array, conditional_open_tags_context_T* context) {
  if (!array) { return; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_pointer_get(array, i);
    if (child) { schedule_conditional_open_tags_visit(context, child); }
  }

  schedule_conditional_open_tags_rewrite(context, array);
}

static bool transform_conditional_open_tags_visitor(const AST_NODE_T* node, void* data) {
  if (!node) { return false; }

  conditional_open_tags_context_T* context = (conditional_open_tags_context_T*) data;

  switch (node->type) {
    case AST_DOCUMENT_NODE: {
      AST_DOCUMENT_NODE_T* document = (AST_DOCUMENT_NODE_T*) node;
      transform_conditional_open_tags_in_array(document->children, context);
      return false;
    }

    case AST_HTML_ELEMENT_NODE: {
      AST_HTML_ELEMENT_NODE_T* element = (AST_HTML_ELEMENT_NODE_T*) node;
      transform_conditional_open_tags_in_array(element->body, context);
      return false;
    }

    case AST_HTML_CONDITIONAL_ELEMENT_NODE: {
      AST_HTML_CONDITIONAL_ELEMENT_NODE_T* conditional = (AST_HTML_CONDITIONAL_ELEMENT_NODE_T*) node;
      transform_conditional_open_tags_in_array(conditional->body, context);
      return false;
    }

    case AST_ERB_IF_NODE: {
      AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) node;
      transform_conditional_open_tags_in_array(if_node->statements, context);

      if (if_node->subsequent) { schedule_conditional_open_tags_visit(context, if_node->subsequent); }

      return false;
    }

    case AST_ERB_ELSE_NODE: {
      AST_ERB_ELSE_NODE_T* else_node = (AST_ERB_ELSE_NODE_T*) node;
      transform_conditional_open_tags_in_array(else_node->statements, context);
      return false;
    }

    case AST_ERB_UNLESS_NODE: {
      AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) node;
      transform_conditional_open_tags_in_array(unless_node->statements, context);

      if (unless_node->else_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) unless_node->else_clause);
      }
      return false;
    }

    case AST_ERB_BLOCK_NODE: {
      AST_ERB_BLOCK_NODE_T* block_node = (AST_ERB_BLOCK_NODE_T*) node;
      transform_conditional_open_tags_in_array(block_node->body, context);

      if (block_node->rescue_clause) {
        herb_visit_node((AST_NODE_T*) block_node->rescue_clause, transform_conditional_open_tags_visitor, data);
      }

      if (block_node->else_clause) {
        herb_visit_node((AST_NODE_T*) block_node->else_clause, transform_conditional_open_tags_visitor, data);
      }

      if (block_node->ensure_clause) {
        herb_visit_node((AST_NODE_T*) block_node->ensure_clause, transform_conditional_open_tags_visitor, data);
      }

      return false;
    }

    case AST_ERB_RENDER_NODE: {
      AST_ERB_RENDER_NODE_T* render_node = (AST_ERB_RENDER_NODE_T*) node;
      transform_conditional_open_tags_in_array(render_node->body, context);

      if (render_node->rescue_clause) {
        herb_visit_node((AST_NODE_T*) render_node->rescue_clause, transform_conditional_open_tags_visitor, data);
      }

      if (render_node->else_clause) {
        herb_visit_node((AST_NODE_T*) render_node->else_clause, transform_conditional_open_tags_visitor, data);
      }

      if (render_node->ensure_clause) {
        herb_visit_node((AST_NODE_T*) render_node->ensure_clause, transform_conditional_open_tags_visitor, data);
      }

      return false;
    }

    case AST_ERB_ITERATION_BLOCK_NODE: {
      AST_ERB_ITERATION_BLOCK_NODE_T* iteration_block_node = (AST_ERB_ITERATION_BLOCK_NODE_T*) node;
      transform_conditional_open_tags_in_array(iteration_block_node->body, context);
      return false;
    }

    case AST_ERB_WHILE_NODE: {
      AST_ERB_WHILE_NODE_T* while_node = (AST_ERB_WHILE_NODE_T*) node;
      transform_conditional_open_tags_in_array(while_node->statements, context);
      return false;
    }

    case AST_ERB_UNTIL_NODE: {
      AST_ERB_UNTIL_NODE_T* until_node = (AST_ERB_UNTIL_NODE_T*) node;
      transform_conditional_open_tags_in_array(until_node->statements, context);
      return false;
    }

    case AST_ERB_FOR_NODE: {
      AST_ERB_FOR_NODE_T* for_node = (AST_ERB_FOR_NODE_T*) node;
      transform_conditional_open_tags_in_array(for_node->statements, context);
      return false;
    }

    case AST_ERB_CASE_NODE: {
      AST_ERB_CASE_NODE_T* case_node = (AST_ERB_CASE_NODE_T*) node;
      transform_conditional_open_tags_in_array(case_node->children, context);

      for (size_t i = 0; i < hb_array_size(case_node->conditions); i++) {
        AST_NODE_T* when_node = (AST_NODE_T*) hb_array_pointer_get(case_node->conditions, i);
        if (when_node) { schedule_conditional_open_tags_visit(context, when_node); }
      }

      if (case_node->else_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) case_node->else_clause);
      }

      return false;
    }

    case AST_ERB_CASE_MATCH_NODE: {
      AST_ERB_CASE_MATCH_NODE_T* case_match_node = (AST_ERB_CASE_MATCH_NODE_T*) node;
      transform_conditional_open_tags_in_array(case_match_node->children, context);

      for (size_t i = 0; i < hb_array_size(case_match_node->conditions); i++) {
        AST_NODE_T* in_node = (AST_NODE_T*) hb_array_pointer_get(case_match_node->conditions, i);
        if (in_node) { schedule_conditional_open_tags_visit(context, in_node); }
      }

      if (case_match_node->else_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) case_match_node->else_clause);
      }

      return false;
    }

    case AST_ERB_WHEN_NODE: {
      AST_ERB_WHEN_NODE_T* when_node = (AST_ERB_WHEN_NODE_T*) node;
      transform_conditional_open_tags_in_array(when_node->statements, context);
      return false;
    }

    case AST_ERB_IN_NODE: {
      AST_ERB_IN_NODE_T* in_node = (AST_ERB_IN_NODE_T*) node;
      transform_conditional_open_tags_in_array(in_node->statements, context);
      return false;
    }

    case AST_ERB_BEGIN_NODE: {
      AST_ERB_BEGIN_NODE_T* begin_node = (AST_ERB_BEGIN_NODE_T*) node;
      transform_conditional_open_tags_in_array(begin_node->statements, context);

      if (begin_node->rescue_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) begin_node->rescue_clause);
      }

      if (begin_node->else_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) begin_node->else_clause);
      }

      if (begin_node->ensure_clause) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) begin_node->ensure_clause);
      }

      return false;
    }

    case AST_ERB_RESCUE_NODE: {
      AST_ERB_RESCUE_NODE_T* rescue_node = (AST_ERB_RESCUE_NODE_T*) node;
      transform_conditional_open_tags_in_array(rescue_node->statements, context);

      if (rescue_node->subsequent) {
        schedule_conditional_open_tags_visit(context, (AST_NODE_T*) rescue_node->subsequent);
      }

      return false;
    }

    case AST_ERB_ENSURE_NODE: {
      AST_ERB_ENSURE_NODE_T* ensure_node = (AST_ERB_ENSURE_NODE_T*) node;
      transform_conditional_open_tags_in_array(ensure_node->statements, context);
      return false;
    }

    default: return true;
  }
}

void herb_transform_conditional_open_tags(AST_DOCUMENT_NODE_T* document, hb_allocator_T* allocator) {
  conditional_open_tags_context_T context = { .document_errors = document->base.errors,
                                              .allocator = allocator,
                                              .iterative = false,
                                              .depth = 0 };
  context.pending = (conditional_open_tags_work_list_T) { .items = NULL, .size = 0, .capacity = 0 };

  schedule_conditional_open_tags_visit(&context, (AST_NODE_T*) document);
}
