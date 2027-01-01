#include "include/test.h"

#include "../../src/include/herb.h"
#include "../../src/include/diff/herb_diff.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_buffer.h"

#include <pthread.h>

typedef struct {
  hb_allocator_T allocator;
  AST_DOCUMENT_NODE_T* old_document;
  AST_DOCUMENT_NODE_T* new_document;
} diff_context_T;

static herb_diff_result_T* diff_sources_with_options(
  diff_context_T* context,
  const char* old_source,
  const char* new_source,
  const herb_diff_options_T* diff_options
) {
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.timeout_ms = 0;

  hb_allocator_init(&context->allocator, HB_ALLOCATOR_ARENA);

  context->old_document = herb_parse(old_source, &options, &context->allocator);
  context->new_document = herb_parse(new_source, &options, &context->allocator);

  return herb_diff(context->old_document, context->new_document, diff_options, &context->allocator);
}

static herb_diff_result_T* diff_sources(diff_context_T* context, const char* old_source, const char* new_source) {
  return diff_sources_with_options(context, old_source, new_source, NULL);
}

static herb_diff_result_T* diff_sources_tracking_whitespace(
  diff_context_T* context,
  const char* old_source,
  const char* new_source
) {
  herb_diff_options_T diff_options = HERB_DEFAULT_DIFF_OPTIONS;
  diff_options.track_whitespace_changes = true;

  return diff_sources_with_options(context, old_source, new_source, &diff_options);
}

static void diff_context_free(diff_context_T* context) {
  ast_node_free((AST_NODE_T*) context->old_document, &context->allocator);
  ast_node_free((AST_NODE_T*) context->new_document, &context->allocator);
  hb_allocator_destroy(&context->allocator);
}

TEST(test_diff_identical_documents)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello</div>", "<div>Hello</div>");

  ck_assert(herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 0);

  diff_context_free(&context);
END

TEST(test_diff_text_changed)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello</div>", "<div>World</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_attribute_value_changed)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div class=\"old\">Hi</div>", "<div class=\"new\">Hi</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ATTRIBUTE_VALUE_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_attribute_added)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hi</div>", "<div class=\"new\">Hi</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ATTRIBUTE_ADDED);

  diff_context_free(&context);
END

TEST(test_diff_attribute_removed)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div class=\"old\">Hi</div>", "<div>Hi</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ATTRIBUTE_REMOVED);

  diff_context_free(&context);
END

TEST(test_diff_node_inserted)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div></div>", "<div><span>New</span></div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_INSERTED);

  diff_context_free(&context);
END

TEST(test_diff_node_removed)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div><span>Old</span></div>", "<div></div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_REMOVED);

  diff_context_free(&context);
END

TEST(test_diff_erb_content_changed)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<%= foo %>", "<%= bar %>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ERB_CONTENT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_node_moved_with_attributes)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<ul><li class=\"a\">A</li><li class=\"b\">B</li></ul>",
    "<ul><li class=\"b\">B</li><li class=\"a\">A</li></ul>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  bool has_move = false;
  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    if (herb_diff_operation_at(result, index)->type == HERB_DIFF_NODE_MOVED) { has_move = true; }
  }
  ck_assert(has_move);

  diff_context_free(&context);
END

TEST(test_diff_plain_reorder_no_move)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<ul><li>A</li><li>B</li></ul>",
    "<ul><li>B</li><li>A</li></ul>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    ck_assert_uint_ne(herb_diff_operation_at(result, index)->type, HERB_DIFF_NODE_MOVED);
  }

  diff_context_free(&context);
END

TEST(test_diff_move_with_attribute_change)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<div id=\"x\" class=\"old\">A</div><div id=\"y\">B</div>",
    "<div id=\"y\">B</div><div id=\"x\" class=\"new\">A</div>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  bool has_move = false;
  bool has_attribute_change = false;
  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    if (herb_diff_operation_at(result, index)->type == HERB_DIFF_NODE_MOVED) { has_move = true; }
    if (herb_diff_operation_at(result, index)->type == HERB_DIFF_ATTRIBUTE_VALUE_CHANGED) { has_attribute_change = true; }
  }

  ck_assert(has_move);
  ck_assert(has_attribute_change);

  diff_context_free(&context);
END

TEST(test_diff_multiple_changes_with_unchanged_subtree)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<div class=\"old\"><span>Hello</span><p>Keep</p></div>",
    "<div class=\"new\"><span>World</span><p>Keep</p></div>"
  );

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 2);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ATTRIBUTE_VALUE_CHANGED);
  ck_assert_uint_eq(herb_diff_operation_at(result, 1)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_node_wrapped)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Content</div>", "<% if condition? %><div>Content</div><% end %>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_WRAPPED);

  diff_context_free(&context);
END

TEST(test_diff_node_unwrapped)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<% if condition? %><div>Content</div><% end %>", "<div>Content</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_UNWRAPPED);

  diff_context_free(&context);
END

TEST(test_diff_node_wrapped_html)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello</div>", "<h1><div>Hello</div></h1>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_WRAPPED);

  diff_context_free(&context);
END

TEST(test_diff_operation_path)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello</div>", "<div>World</div>");

  ck_assert_uint_eq(herb_diff_operation_count(result), 1);

  const herb_diff_operation_T* operation = herb_diff_operation_at(result, 0);
  ck_assert_uint_gt(operation->path.depth, 0);

  diff_context_free(&context);
END

TEST(test_diff_operation_nodes)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello</div>", "<div>World</div>");

  const herb_diff_operation_T* operation = herb_diff_operation_at(result, 0);
  ck_assert_ptr_nonnull(operation->old_node);
  ck_assert_ptr_nonnull(operation->new_node);

  diff_context_free(&context);
END

TEST(test_diff_inserted_has_null_old_node)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div></div>", "<div><span>New</span></div>");

  const herb_diff_operation_T* operation = herb_diff_operation_at(result, 0);
  ck_assert_ptr_null(operation->old_node);
  ck_assert_ptr_nonnull(operation->new_node);

  diff_context_free(&context);
END

TEST(test_diff_removed_has_null_new_node)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div><span>Old</span></div>", "<div></div>");

  const herb_diff_operation_T* operation = herb_diff_operation_at(result, 0);
  ck_assert_ptr_nonnull(operation->old_node);
  ck_assert_ptr_null(operation->new_node);

  diff_context_free(&context);
END

TEST(test_diff_empty_documents)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "", "");

  ck_assert(herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 0);

  diff_context_free(&context);
END

TEST(test_diff_multiple_moves)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<ul><li id=\"a\">A</li><li id=\"b\">B</li><li id=\"c\">C</li><li id=\"d\">D</li></ul>",
    "<ul><li id=\"d\">D</li><li id=\"c\">C</li><li id=\"b\">B</li><li id=\"a\">A</li></ul>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  size_t move_count = 0;
  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    if (herb_diff_operation_at(result, index)->type == HERB_DIFF_NODE_MOVED) { move_count++; }
  }
  ck_assert_uint_ge(move_count, 2);

  diff_context_free(&context);
END

TEST(test_diff_move_preserves_indices)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<ul><li id=\"first\">1</li><li id=\"second\">2</li></ul>",
    "<ul><li id=\"second\">2</li><li id=\"first\">1</li></ul>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    const herb_diff_operation_T* op = herb_diff_operation_at(result, index);
    if (op->type == HERB_DIFF_NODE_MOVED) {
      ck_assert_uint_ne(op->old_index, op->new_index);
    }
  }

  diff_context_free(&context);
END

TEST(test_diff_move_among_other_changes)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<div id=\"keep\">Keep</div><div id=\"remove\">Remove</div>",
    "<div>New</div><div id=\"keep\">Keep</div>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  bool has_move = false;

  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    herb_diff_operation_type_T type = herb_diff_operation_at(result, index)->type;
    if (type == HERB_DIFF_NODE_MOVED) { has_move = true; }
  }

  ck_assert(has_move);
  ck_assert_uint_ge(herb_diff_operation_count(result), 2);

  diff_context_free(&context);
END

TEST(test_diff_no_move_without_attributes)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<ul><li>A</li><li>B</li><li>C</li></ul>",
    "<ul><li>C</li><li>A</li><li>B</li></ul>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    ck_assert_uint_ne(herb_diff_operation_at(result, index)->type, HERB_DIFF_NODE_MOVED);
  }

  diff_context_free(&context);
END

TEST(test_diff_move_with_unchanged_middle)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<div id=\"a\">A</div><div id=\"static\">S</div><div id=\"b\">B</div>",
    "<div id=\"b\">B</div><div id=\"static\">S</div><div id=\"a\">A</div>"
  );

  ck_assert(!herb_diff_trees_identical(result));

  size_t move_count = 0;
  for (size_t index = 0; index < herb_diff_operation_count(result); index++) {
    if (herb_diff_operation_at(result, index)->type == HERB_DIFF_NODE_MOVED) { move_count++; }
  }
  ck_assert_uint_ge(move_count, 1);

  diff_context_free(&context);
END

TEST(test_diff_insignificant_whitespace_change)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello World</div>", "<div>Hello    World</div>");

  ck_assert(herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 0);

  diff_context_free(&context);
END

TEST(test_diff_significant_whitespace_change)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<div>Hello World</div>", "<div>HelloWorld</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_whitespace_change_in_preserving_element)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, "<pre>Hello World</pre>", "<pre>Hello    World</pre>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_whitespace_change_detected_when_opted_in)
  diff_context_T context;
  herb_diff_result_T* result =
    diff_sources_tracking_whitespace(&context, "<div>Hello World</div>", "<div>Hello    World</div>");

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_WHITESPACE_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_significant_change_stays_text_changed_when_opted_in)
  diff_context_T context;
  herb_diff_result_T* result =
    diff_sources_tracking_whitespace(&context, "<div>Hello World</div>", "<div>HelloWorld</div>");

  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_preserving_element_stays_text_changed_when_opted_in)
  diff_context_T context;
  herb_diff_result_T* result =
    diff_sources_tracking_whitespace(&context, "<pre>Hello World</pre>", "<pre>Hello    World</pre>");

  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_operation_type_to_string)
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_NODE_INSERTED), "node_inserted");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_NODE_REMOVED), "node_removed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_NODE_REPLACED), "node_replaced");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_NODE_MOVED), "node_moved");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_TEXT_CHANGED), "text_changed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_WHITESPACE_CHANGED), "whitespace_changed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_ERB_CONTENT_CHANGED), "erb_content_changed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_ATTRIBUTE_ADDED), "attribute_added");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_ATTRIBUTE_REMOVED), "attribute_removed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_ATTRIBUTE_VALUE_CHANGED), "attribute_value_changed");
  ck_assert_str_eq(herb_diff_operation_type_to_string(HERB_DIFF_TAG_NAME_CHANGED), "tag_name_changed");
END

TEST(test_diff_moves_a_sibling_past_a_conditional_open_tag)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<% if a %><div class=\"a\"><% else %><div><% end %></div><p></p>",
    "<p></p><% if a %><div class=\"a\"><% else %><div><% end %></div>"
  );

  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_NODE_MOVED);

  diff_context_free(&context);
END

TEST(test_diff_attribute_value_changed_in_a_conditional_open_tag)
  diff_context_T context;
  herb_diff_result_T* result = diff_sources(
    &context,
    "<% if a %><div class=\"a\"><% else %><div><% end %></div>",
    "<% if a %><div class=\"b\"><% else %><div><% end %></div>"
  );

  ck_assert_uint_eq(herb_diff_operation_count(result), 1);
  ck_assert_uint_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_ATTRIBUTE_VALUE_CHANGED);

  diff_context_free(&context);
END

TEST(test_diff_long_elsif_chains)
  diff_context_T context;
  hb_allocator_T source_allocator = hb_allocator_with_malloc();
  hb_buffer_T old_source;
  hb_buffer_T new_source;
  hb_buffer_init(&old_source, 1024, &source_allocator);
  hb_buffer_init(&new_source, 1024, &source_allocator);

  hb_buffer_append(&old_source, "<% if a %>");
  hb_buffer_append(&new_source, "<% if a %>");

  for (size_t index = 0; index < 100000; index++) {
    hb_buffer_append(&old_source, "<% elsif b %>");
    hb_buffer_append(&new_source, "<% elsif b %>");
  }

  hb_buffer_append(&old_source, "<% else %>old<% end %>");
  hb_buffer_append(&new_source, "<% else %>new<% end %>");

  herb_diff_result_T* result = diff_sources(&context, hb_buffer_value(&old_source), hb_buffer_value(&new_source));

  ck_assert(!herb_diff_trees_identical(result));
  ck_assert_int_eq(herb_diff_operation_count(result), 1);
  ck_assert_int_eq(herb_diff_operation_at(result, 0)->type, HERB_DIFF_TEXT_CHANGED);

  hb_buffer_free(&old_source);
  hb_buffer_free(&new_source);
  diff_context_free(&context);
END

typedef struct {
  const char* old_source;
  const char* new_source;
  size_t operation_count;
  herb_diff_operation_type_T operation_type;
} nested_diff_T;

static void* diff_nested_sources(void* data) {
  nested_diff_T* diff = data;

  diff_context_T context;
  herb_diff_result_T* result = diff_sources(&context, diff->old_source, diff->new_source);

  diff->operation_count = herb_diff_operation_count(result);
  if (diff->operation_count > 0) { diff->operation_type = herb_diff_operation_at(result, 0)->type; }

  diff_context_free(&context);

  return NULL;
}

TEST(test_diff_deeply_nested_elements_on_a_small_stack)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T old_source;
  hb_buffer_T new_source;
  hb_buffer_init(&old_source, 1024, &allocator);
  hb_buffer_init(&new_source, 1024, &allocator);

  for (size_t index = 0; index < 3000; index++) {
    hb_buffer_append(&old_source, "<div>");
    hb_buffer_append(&new_source, "<div>");
  }

  hb_buffer_append(&old_source, "old");
  hb_buffer_append(&new_source, "new");

  for (size_t index = 0; index < 3000; index++) {
    hb_buffer_append(&old_source, "</div>");
    hb_buffer_append(&new_source, "</div>");
  }

  nested_diff_T diff = { .old_source = hb_buffer_value(&old_source), .new_source = hb_buffer_value(&new_source) };

  pthread_attr_t attributes;
  pthread_attr_init(&attributes);
  pthread_attr_setstacksize(&attributes, TEST_SMALL_STACK_SIZE);

  pthread_t thread;
  ck_assert_int_eq(pthread_create(&thread, &attributes, diff_nested_sources, &diff), 0);
  ck_assert_int_eq(pthread_join(thread, NULL), 0);
  pthread_attr_destroy(&attributes);

  ck_assert_int_eq(diff.operation_count, 1);
  ck_assert_int_eq(diff.operation_type, HERB_DIFF_TEXT_CHANGED);

  hb_buffer_free(&old_source);
  hb_buffer_free(&new_source);
  hb_allocator_destroy(&allocator);
END

TCase *diff_tests(void) {
  TCase *diff = tcase_create("Diff");

  tcase_add_test(diff, test_diff_identical_documents);
  tcase_add_test(diff, test_diff_text_changed);
  tcase_add_test(diff, test_diff_attribute_value_changed);
  tcase_add_test(diff, test_diff_attribute_added);
  tcase_add_test(diff, test_diff_attribute_removed);
  tcase_add_test(diff, test_diff_node_inserted);
  tcase_add_test(diff, test_diff_node_removed);
  tcase_add_test(diff, test_diff_erb_content_changed);
  tcase_add_test(diff, test_diff_node_moved_with_attributes);
  tcase_add_test(diff, test_diff_plain_reorder_no_move);
  tcase_add_test(diff, test_diff_move_with_attribute_change);
  tcase_add_test(diff, test_diff_multiple_changes_with_unchanged_subtree);
  tcase_add_test(diff, test_diff_node_wrapped);
  tcase_add_test(diff, test_diff_node_unwrapped);
  tcase_add_test(diff, test_diff_node_wrapped_html);
  tcase_add_test(diff, test_diff_operation_path);
  tcase_add_test(diff, test_diff_operation_nodes);
  tcase_add_test(diff, test_diff_inserted_has_null_old_node);
  tcase_add_test(diff, test_diff_removed_has_null_new_node);
  tcase_add_test(diff, test_diff_empty_documents);
  tcase_add_test(diff, test_diff_multiple_moves);
  tcase_add_test(diff, test_diff_move_preserves_indices);
  tcase_add_test(diff, test_diff_move_among_other_changes);
  tcase_add_test(diff, test_diff_no_move_without_attributes);
  tcase_add_test(diff, test_diff_move_with_unchanged_middle);
  tcase_add_test(diff, test_diff_insignificant_whitespace_change);
  tcase_add_test(diff, test_diff_significant_whitespace_change);
  tcase_add_test(diff, test_diff_whitespace_change_in_preserving_element);
  tcase_add_test(diff, test_diff_whitespace_change_detected_when_opted_in);
  tcase_add_test(diff, test_diff_significant_change_stays_text_changed_when_opted_in);
  tcase_add_test(diff, test_diff_preserving_element_stays_text_changed_when_opted_in);
  tcase_add_test(diff, test_diff_operation_type_to_string);
  tcase_add_test(diff, test_diff_moves_a_sibling_past_a_conditional_open_tag);
  tcase_add_test(diff, test_diff_attribute_value_changed_in_a_conditional_open_tag);
  tcase_add_test(diff, test_diff_long_elsif_chains);
  tcase_add_test(diff, test_diff_deeply_nested_elements_on_a_small_stack);

  return diff;
}
