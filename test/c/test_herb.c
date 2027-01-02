#include "include/test.h"
#include "../../src/include/ast/ast_pretty_print.h"
#include "../../src/include/herb.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_array.h"
#include "../../src/include/lib/hb_buffer.h"
#include "../../src/include/lexer/token.h"
#include "../../src/include/util/source_length.h"

#include <pthread.h>
#include <stdio.h>
#include <string.h>

static void* (*tracked_alloc)(hb_allocator_T* self, size_t size);
static void* (*tracked_realloc)(hb_allocator_T* self, void* pointer, size_t old_size, size_t new_size);
static size_t failing_size;
static size_t failure_count;
static size_t matching_count;
static size_t failing_match;

static void* alloc_unless_failing_size(hb_allocator_T* self, size_t size) {
  if (size == failing_size) {
    failure_count++;
    return NULL;
  }

  return tracked_alloc(self, size);
}

static void* alloc_unless_failing_match_of_size(hb_allocator_T* self, size_t size) {
  if (size == failing_size && ++matching_count == failing_match) {
    failure_count++;
    return NULL;
  }

  return tracked_alloc(self, size);
}

static void* realloc_unless_first_of_failing_size(
  hb_allocator_T* self,
  void* pointer,
  size_t old_size,
  size_t new_size
) {
  if (pointer == NULL && new_size == failing_size) {
    failure_count++;
    return NULL;
  }

  return tracked_realloc(self, pointer, old_size, new_size);
}

static void* realloc_unless_growing_from_failing_size(
  hb_allocator_T* self,
  void* pointer,
  size_t old_size,
  size_t new_size
) {
  if (pointer != NULL && old_size == failing_size) {
    failure_count++;
    return NULL;
  }

  return tracked_realloc(self, pointer, old_size, new_size);
}

TEST(test_herb_version)
  ck_assert_str_eq(herb_version(), "0.12.0");
END

TEST(test_herb_frees_an_error_with_an_empty_string_field)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.strict_locals = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%# locals: %>", &options, &allocator);

  ck_assert_ptr_nonnull(document);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_frees_a_tag_helper_with_an_empty_tag_name)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%= tag.", &options, &allocator);

  ck_assert_ptr_nonnull(document);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_parses_a_tag_helper_block_without_a_closing_tag)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%= tag.div do<% end %>", &options, &allocator);

  ck_assert_ptr_nonnull(document);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_parses_a_tag_helper_block_with_an_unclosed_end_tag)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%=javascript_tag do><%end<t", &options, &allocator);

  ck_assert_ptr_nonnull(document);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_ends_a_dot_notation_tag_name_before_an_erb_tag)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.dot_notation_tags = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<Dialog.<%= name %>></Dialog>", &options, &allocator);
  AST_HTML_ELEMENT_NODE_T* element = hb_array_pointer_get(document->children, 0);
  AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) element->open_tag;

  ck_assert_int_eq(open_tag->tag_name->value.length, 6);
  ck_assert_int_eq(strncmp(open_tag->tag_name->value.data, "Dialog", 6), 0);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_reports_a_missing_value_for_an_erb_attribute_name)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<div <%= x %>=></div>", &options, &allocator);
  AST_HTML_ELEMENT_NODE_T* element = hb_array_pointer_get(document->children, 0);
  AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) element->open_tag;
  AST_HTML_ATTRIBUTE_NODE_T* attribute = hb_array_pointer_get(open_tag->children, 0);
  ERROR_T* error = hb_array_pointer_get(attribute->value->base.errors, 0);

  hb_string_T expected = hb_string("Attribute `unknown` at (1:13) is missing a value after the equals sign.");

  ck_assert(hb_string_equals(error->message, expected));

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_frees_the_helper_name_of_a_void_element_helper_with_a_block)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_tracking();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%= tag.br do %>x<% end %>", &options, &allocator);
  ast_node_free((AST_NODE_T*) document, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_frees_mixed_when_and_in_conditions_of_an_inline_case)
  const char* sources[] = {
    "<% case x when 1 %>A<% in 2 %>B<% end %>",
    "<% case x in 1 %>A<% when 2 %>B<% end %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.strict = false;

    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_frees_pretty_printed_strings_that_start_with_a_null_byte)
  const char* sources[] = {
    "<%= \"\\0\" if condition %>",
    "<%= \"\\0text\" if condition %>",
    "<%= condition ? \"\\0\" : \"\\0text\" %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.action_view_helpers = true;

    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);

    hb_buffer_T output;
    ck_assert(hb_buffer_init(&output, 4096, &allocator));
    ast_pretty_print_node((AST_NODE_T*) document, 0, 0, &output);
    hb_buffer_free(&output);

    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_frees_overlapping_conditional_elements)
  const char* sources[] = {
    "<% if a %><div><% end %>1<% if b %><div><% end %>2<% if a %></div><% end %>3<% if b %></div><% end %>",
    "<% if a %><div><% end %><% if b %><span><% end %><% if a %></div><% end %><% if b %></span><% end %>",
    "<% if c %><p><% end %><% if a %><div><% end %>1<% if b %><div><% end %>2<% if a %></div><% end %>3<% if b %></div><% end %><% if c %></p><% end %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);
    ck_assert_uint_eq(stats->untracked_deallocation_count, 0);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_frees_the_attributes_of_an_empty_tag_attributes_call)
  const char* sources[] = {
    "<div <%= tag.attributes(**options) %>></div>",
    "<div <%= tag.attributes(data: { \"#{controller}-target\": \"card\" }) %>></div>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.action_view_helpers = true;

    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_frees_the_nonce_attribute_of_a_tag_helper_with_nonce_false)
  const char* sources[] = {
    "<%= javascript_tag nonce: false %>",
    "<%= javascript_tag nonce: false do %>x<% end %>",
    "<%= javascript_include_tag \"a\", nonce: false %>",
    "<%= javascript_include_tag \"a\", \"b\", nonce: false %>",
    "<%= stylesheet_link_tag \"a\", nonce: false %>",
    "<%= stylesheet_link_tag \"a\", \"b\", nonce: \"false\" %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.action_view_helpers = true;

    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_frees_the_keyword_partial_of_a_render_call_with_a_positional_partial)
  const char* sources[] = {
    "<%= render \"card\", partial: \"other\" %>",
    "<%= render \"card\", partial: other %>",
    "<%= render \"card\", partial: %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.render_nodes = true;

    hb_allocator_T allocator = hb_allocator_with_tracking();

    AST_DOCUMENT_NODE_T* document = herb_parse(sources[index], &options, &allocator);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
  }
END

TEST(test_herb_keeps_nodes_when_a_replacement_cannot_be_stored)
  const struct {
    const char* before;
    const char* repeated;
    const char* after;
    size_t stored_nodes;
    ast_node_type_T last_node_type;
  } cases[] = {
    { "", "<br>", "<%= javascript_include_tag \"a\", \"b\" %>", 103, AST_ERB_CONTENT_NODE },
    { "<div <%= tag.attributes(", "a: \"b\", ", "c: \"d\") %>></div>", 101, AST_HTML_ELEMENT_NODE },
    { "<div", " a", " <%= tag.attributes(id: \"a\", class: \"b\") %>></div>", 102, AST_HTML_ELEMENT_NODE },
    { "", "<br>", "<%= tag.script do %>\n  n <o.length\n<% end %>\n", 102, AST_HTML_ELEMENT_NODE },
    { "<%= javascript_tag do %>", "a<%= b %>", "<% end %>", 200, AST_HTML_ELEMENT_NODE },
    { "<% if a %><div><% end %>", "<br>", "<% if a %></div><% end %>", 100, AST_ERB_IF_NODE },
    { "<% if a %><div class=\"b\"><% else %><div><% end %>", "<br>", "</div>", 100, AST_HTML_CLOSE_TAG_NODE },
  };

  for (size_t index = 0; index < sizeof(cases) / sizeof(cases[0]); index++) {
    hb_allocator_T source_allocator = hb_allocator_with_malloc();
    hb_buffer_T source;
    hb_buffer_init(&source, 1024, &source_allocator);

    hb_buffer_append(&source, cases[index].before);
    for (size_t i = 0; i < 100; i++) { hb_buffer_append(&source, cases[index].repeated); }
    hb_buffer_append(&source, cases[index].after);

    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.action_view_helpers = true;
    options.transform_conditionals = true;

    hb_allocator_T allocator = hb_allocator_with_tracking();
    tracked_alloc = allocator.alloc;
    allocator.alloc = alloc_unless_failing_size;
    failing_size = cases[index].stored_nodes * sizeof(AST_NODE_T*);
    failure_count = 0;

    AST_DOCUMENT_NODE_T* document = herb_parse(source.value, &options, &allocator);
    AST_NODE_T* last_node = hb_array_pointer_last(document->children);

    ck_assert_uint_eq(failure_count, 1);
    ck_assert_int_eq(last_node->type, cases[index].last_node_type);

    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

    hb_allocator_destroy(&allocator);
    hb_buffer_free(&source);
  }
END

TEST(test_herb_matches_close_tags_when_their_names_cannot_be_stored)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;

  hb_allocator_T allocator = hb_allocator_with_tracking();
  tracked_realloc = allocator.realloc;
  allocator.realloc = realloc_unless_first_of_failing_size;
  failing_size = sizeof(hb_string_T) + sizeof(size_t);
  failure_count = 0;

  AST_DOCUMENT_NODE_T* document = herb_parse("<div></div><span></span>", &options, &allocator);

  ck_assert_uint_eq(failure_count, 1);
  ck_assert_uint_eq(hb_array_size(document->children), 2);
  ck_assert_int_eq(((AST_NODE_T*) hb_array_pointer_first(document->children))->type, AST_HTML_ELEMENT_NODE);
  ck_assert_int_eq(((AST_NODE_T*) hb_array_pointer_last(document->children))->type, AST_HTML_ELEMENT_NODE);

  ast_node_free((AST_NODE_T*) document, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_skips_conditional_elements_when_their_open_tags_cannot_be_stored)
  const char* source = "<% if a %><div><% end %><% if a %><div><% end %><% if a %><div><% end %>"
                       "<% if a %><div><% end %><% if a %><div><% end %><% if a %><div><% end %>"
                       "<% if a %><div><% end %><% if a %><div><% end %><% if a %><div><% end %>"
                       "<% if a %></div><% end %><% if a %></div><% end %><% if a %></div><% end %>"
                       "<% if a %></div><% end %><% if a %></div><% end %><% if a %></div><% end %>"
                       "<% if a %></div><% end %><% if a %></div><% end %><% if a %></div><% end %>";

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.transform_conditionals = true;

  hb_allocator_T allocator = hb_allocator_with_tracking();
  tracked_realloc = allocator.realloc;
  allocator.realloc = realloc_unless_growing_from_failing_size;
  failing_size = 768;
  failure_count = 0;

  AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);

  ck_assert_uint_eq(hb_array_size(document->children), 18);
  ck_assert_uint_eq(failure_count, 1);

  ast_node_free((AST_NODE_T*) document, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_keeps_the_nodes_when_a_shared_conditional_element_cannot_be_stored)
  const char* source = "<% if a %><div><span><% end %>b<% if a %></span></div><% end %>";

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.transform_conditionals = true;

  hb_allocator_T allocator = hb_allocator_with_tracking();
  tracked_alloc = allocator.alloc;
  allocator.alloc = alloc_unless_failing_match_of_size;
  failing_size = sizeof(AST_HTML_CONDITIONAL_ELEMENT_NODE_T);
  failure_count = 0;
  matching_count = 0;
  failing_match = 4;

  AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);

  ck_assert_uint_eq(sizeof(AST_ERB_IF_NODE_T), failing_size);
  ck_assert_uint_eq(matching_count, failing_match);
  ck_assert_uint_eq(failure_count, 1);
  ck_assert_uint_eq(hb_array_size(document->children), 3);
  ck_assert_int_eq(((AST_NODE_T*) hb_array_pointer_get(document->children, 0))->type, AST_ERB_IF_NODE);
  ck_assert_int_eq(((AST_NODE_T*) hb_array_pointer_get(document->children, 1))->type, AST_HTML_TEXT_NODE);
  ck_assert_int_eq(((AST_NODE_T*) hb_array_pointer_get(document->children, 2))->type, AST_ERB_IF_NODE);

  ast_node_free((AST_NODE_T*) document, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_points_error_tokens_of_a_reparsed_helper_body_into_the_source)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  const char* source = "<%= javascript_tag do %><% x ><% end %>";
  AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);
  AST_HTML_ELEMENT_NODE_T* element = hb_array_pointer_get(document->children, 0);
  AST_CDATA_NODE_T* cdata = hb_array_pointer_get(element->body, 0);
  AST_NODE_T* erb = hb_array_pointer_get(cdata->children, 0);
  MALFORMED_ERB_CLOSING_TAG_ERROR_T* error = hb_array_pointer_get(erb->errors, 0);

  ck_assert_int_eq(error->base.type, MALFORMED_ERB_CLOSING_TAG_ERROR);
  ck_assert_ptr_eq(error->closing_tag->value.data, source + 29);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_keeps_the_unclosed_tag_error_of_a_herb_state_directive)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.herb_directives = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%# herb:state () ", &options, &allocator);
  AST_HERB_STATE_DIRECTIVE_NODE_T* directive = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(directive->base.type, AST_HERB_STATE_DIRECTIVE_NODE);
  ck_assert_ptr_null(directive->tag_closing);
  ck_assert_int_eq(hb_array_size(directive->base.errors), 1);

  ERROR_T* error = hb_array_pointer_get(directive->base.errors, 0);

  ck_assert_int_eq(error->type, UNCLOSED_ERB_TAG_ERROR);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_keeps_the_unclosed_tag_error_of_a_herb_directive)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.herb_directives = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%# herb:example ", &options, &allocator);
  AST_HERB_DIRECTIVE_NODE_T* directive = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(directive->base.type, AST_HERB_DIRECTIVE_NODE);
  ck_assert_ptr_null(directive->tag_closing);
  ck_assert_int_eq(hb_array_size(directive->base.errors), 1);

  ERROR_T* error = hb_array_pointer_get(directive->base.errors, 0);

  ck_assert_int_eq(error->type, UNCLOSED_ERB_TAG_ERROR);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_reports_ruby_parse_errors_of_a_herb_state_directive)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.herb_directives = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<%# herb:state (1 +) %>", &options, &allocator);
  AST_HERB_STATE_DIRECTIVE_NODE_T* directive = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(directive->base.type, AST_HERB_STATE_DIRECTIVE_NODE);
  ck_assert_int_eq(hb_array_size(directive->base.errors), 5);

  ERROR_T* error = hb_array_pointer_get(directive->base.errors, 0);

  ck_assert_int_eq(error->type, RUBY_PARSE_ERROR);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

typedef struct {
  const char* source;
  char diagnostic_id[32];
  char level[32];
} deep_ruby_parse_T;

static void* parse_deep_ruby(void* data) {
  deep_ruby_parse_T* parse = data;
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.analyze = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();
  AST_DOCUMENT_NODE_T* document = herb_parse(parse->source, &options, &allocator);

  if (hb_array_size(document->base.errors) > 0) {
    RUBY_PARSE_ERROR_T* error = hb_array_pointer_get(document->base.errors, 0);

    snprintf(parse->diagnostic_id, sizeof(parse->diagnostic_id), "%.*s", (int) error->diagnostic_id.length, error->diagnostic_id.data);
    snprintf(parse->level, sizeof(parse->level), "%.*s", (int) error->level.length, error->level.data);
  }

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);

  return NULL;
}

static void parse_on_a_small_stack(deep_ruby_parse_T* parse) {
  pthread_attr_t attributes;
  pthread_attr_init(&attributes);
  pthread_attr_setstacksize(&attributes, 512 * 1024);

  pthread_t thread;
  ck_assert_int_eq(pthread_create(&thread, &attributes, parse_deep_ruby, parse), 0);
  ck_assert_int_eq(pthread_join(thread, NULL), 0);
  pthread_attr_destroy(&attributes);
}

static void append_nested(hb_buffer_T* buffer, const char* opening, const char* inner, const char* closing, size_t depth) {
  for (size_t index = 0; index < depth; index++) { hb_buffer_append(buffer, opening); }
  hb_buffer_append(buffer, inner);
  for (size_t index = 0; index < depth; index++) { hb_buffer_append(buffer, closing); }
}

TEST(test_herb_reports_deeply_nested_ruby_on_a_small_stack)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T source;
  hb_buffer_init(&source, 4096, &allocator);

  hb_buffer_append(&source, "<%= ");
  append_nested(&source, "(", "1", ")", 2000);
  hb_buffer_append(&source, " %>");

  deep_ruby_parse_T parse = { .source = hb_buffer_value(&source) };
  parse_on_a_small_stack(&parse);

  ck_assert_str_eq(parse.diagnostic_id, "stack_exhausted");
  ck_assert_str_eq(parse.level, "stack");

  hb_buffer_free(&source);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_reports_deeply_nested_regexp_groups_on_a_small_stack)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T source;
  hb_buffer_init(&source, 8192, &allocator);

  hb_buffer_append(&source, "<%= /");
  append_nested(&source, "(", "a", ")", 4095);
  hb_buffer_append(&source, "/ %>");

  deep_ruby_parse_T parse = { .source = hb_buffer_value(&source) };
  parse_on_a_small_stack(&parse);

  ck_assert_str_eq(parse.diagnostic_id, "stack_exhausted");
  ck_assert_str_eq(parse.level, "stack");

  hb_buffer_free(&source);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_supports_sources_up_to_uint32_max_bytes)
  ck_assert(herb_source_length_supported(0));
  ck_assert(herb_source_length_supported(UINT32_MAX));
  ck_assert(!herb_source_length_supported((size_t) UINT32_MAX + 1));
END

TEST(test_herb_lexes_an_oversized_source_to_an_error_token)
  hb_allocator_T allocator = hb_allocator_with_tracking();

  hb_array_T* tokens = herb_lex_oversized_source((size_t) UINT32_MAX + 1, &allocator);

  ck_assert_uint_eq(hb_array_size(tokens), 2);

  token_T* error = hb_array_pointer_get(tokens, 0);
  token_T* eof = hb_array_pointer_get(tokens, 1);
  hb_string_T expected = hb_string("Source is 4294967296 bytes, but Herb can lex at most 4294967295 bytes.");

  ck_assert_int_eq(error->type, TOKEN_ERROR);
  ck_assert(hb_string_equals(error->value, expected));
  ck_assert_int_eq(eof->type, TOKEN_EOF);

  herb_free_tokens(&tokens, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_parses_an_oversized_source_to_an_empty_document_with_an_error)
  uint32_t error_count = 0;
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.error_count = &error_count;

  hb_allocator_T allocator = hb_allocator_with_tracking();

  AST_DOCUMENT_NODE_T* document = herb_parse_oversized_source((size_t) UINT32_MAX + 1, &options, &allocator);

  ck_assert_ptr_nonnull(document);
  ck_assert_uint_eq(hb_array_size(document->children), 0);
  ck_assert_uint_eq(hb_array_size(document->base.errors), 1);
  ck_assert_uint_eq(error_count, 1);

  SOURCE_TOO_LARGE_ERROR_T* error = hb_array_pointer_get(document->base.errors, 0);
  hb_string_T expected = hb_string("Source is 4294967296 bytes, but Herb can parse at most 4294967295 bytes.");

  ck_assert_int_eq(error->base.type, SOURCE_TOO_LARGE_ERROR);
  ck_assert_uint_eq(error->length, (size_t) UINT32_MAX + 1);
  ck_assert_uint_eq(error->max_length, UINT32_MAX);
  ck_assert(hb_string_equals(error->base.message, expected));

  ast_node_free((AST_NODE_T*) document, &allocator);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_uint_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_reports_a_missing_operand_after_a_deeply_nested_ruby_expression)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_allocator_T allocator = hb_allocator_with_malloc();

  hb_buffer_T source;
  hb_buffer_init(&source, 1024, &allocator);
  hb_buffer_append(&source, "<%= value");

  for (size_t index = 0; index < 200000; index++) {
    hb_buffer_append(&source, ".call");
  }

  hb_buffer_append(&source, " + %>");

  AST_DOCUMENT_NODE_T* document = herb_parse(hb_buffer_value(&source), &options, &allocator);

  ck_assert_int_eq(hb_array_size(document->children), 1);

  AST_NODE_T* erb_node = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(hb_array_size(erb_node->errors), 1);

  ERROR_T* error = hb_array_pointer_get(erb_node->errors, 0);

  ck_assert_int_eq(error->type, RUBY_PARSE_ERROR);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_buffer_free(&source);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_analyzes_a_deeply_nested_ruby_expression)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_allocator_T allocator = hb_allocator_with_malloc();

  hb_buffer_T source;
  hb_buffer_init(&source, 1024, &allocator);
  hb_buffer_append(&source, "<% if value");

  for (size_t index = 0; index < 200000; index++) {
    hb_buffer_append(&source, ".call");
  }

  hb_buffer_append(&source, " %><% end %>");

  AST_DOCUMENT_NODE_T* document = herb_parse(hb_buffer_value(&source), &options, &allocator);

  ck_assert_int_eq(hb_array_size(document->children), 1);

  AST_ERB_IF_NODE_T* if_node = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(if_node->base.type, AST_ERB_IF_NODE);
  ck_assert_ptr_nonnull(if_node->end_node);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_buffer_free(&source);
  hb_allocator_destroy(&allocator);
END

static void assert_attribute_equals(AST_NODE_T* node, const char* name, const char* value) {
  AST_HTML_ATTRIBUTE_NODE_T* attribute = (AST_HTML_ATTRIBUTE_NODE_T*) node;
  AST_LITERAL_NODE_T* name_literal = hb_array_pointer_get(attribute->name->children, 0);
  AST_LITERAL_NODE_T* value_literal = hb_array_pointer_get(attribute->value->children, 0);

  ck_assert(hb_string_equals(name_literal->content, hb_string_from_c_string(name)));
  ck_assert(hb_string_equals(value_literal->content, hb_string_from_c_string(value)));
}

static void assert_image_tag_size(const char* size, const char* width, const char* height) {
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  char source[256];
  snprintf(source, sizeof(source), "<%%= image_tag \"a.png\", size: \"%s\" %%>", size);

  AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);
  AST_HTML_ELEMENT_NODE_T* element = hb_array_pointer_get(document->children, 0);

  ck_assert_int_eq(element->base.type, AST_HTML_ELEMENT_NODE);

  AST_ERB_OPEN_TAG_NODE_T* open_tag = (AST_ERB_OPEN_TAG_NODE_T*) element->open_tag;

  ck_assert_int_eq(open_tag->base.type, AST_ERB_OPEN_TAG_NODE);
  ck_assert_int_eq(hb_array_size(open_tag->children), 3);

  assert_attribute_equals(hb_array_pointer_get(open_tag->children, 0), "width", width);
  assert_attribute_equals(hb_array_pointer_get(open_tag->children, 1), "height", height);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
}

TEST(test_herb_splits_an_image_tag_size)
  assert_image_tag_size("16x32", "16", "32");
  assert_image_tag_size("16", "16", "16");
END

TEST(test_herb_splits_an_image_tag_size_with_long_dimensions)
  const char* number = "1234567890123456789012345678901234567890";

  assert_image_tag_size("1234567890123456789012345678901234567890x1", number, "1");
  assert_image_tag_size("1x1234567890123456789012345678901234567890", "1", number);
  assert_image_tag_size(number, number, number);
END

static size_t count_erb_start_tokens(hb_array_T* tokens) {
  size_t count = 0;

  for (size_t index = 0; index < hb_array_size(tokens); index++) {
    token_T* token = hb_array_pointer_get(tokens, index);
    if (token->type == TOKEN_ERB_START) { count++; }
  }

  return count;
}

static hb_array_T* lex_string_with_nested_erb_starts(size_t nested_starts, hb_allocator_T* allocator) {
  hb_buffer_T source;
  hb_buffer_init(&source, 128, allocator);
  hb_buffer_append(&source, "<% \"");

  for (size_t index = 0; index < nested_starts; index++) {
    hb_buffer_append(&source, "<%");
  }

  hb_buffer_append(&source, "\" %>");

  hb_array_T* tokens = herb_lex(hb_buffer_value(&source), allocator);
  hb_buffer_free(&source);

  return tokens;
}

TEST(test_herb_lexes_an_erb_start_inside_a_ruby_string_as_content)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_array_T* tokens = herb_lex("<% x = \"<%\" %><% y %>", &allocator);

  ck_assert_int_eq(count_erb_start_tokens(tokens), 2);

  token_T* content = hb_array_pointer_get(tokens, 1);

  ck_assert_int_eq(content->type, TOKEN_ERB_CONTENT);
  ck_assert(hb_string_equals(content->value, hb_string(" x = \"<%\" ")));

  herb_free_tokens(&tokens, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_rechecks_a_nested_erb_start_after_the_checked_erb_end)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_array_T* tokens = herb_lex("<% x = ?<%> <% y %>", &allocator);

  ck_assert_int_eq(count_erb_start_tokens(tokens), 2);

  token_T* content = hb_array_pointer_get(tokens, 1);

  ck_assert_int_eq(content->type, TOKEN_ERB_CONTENT);
  ck_assert(hb_string_equals(content->value, hb_string(" x = ?<%> ")));

  herb_free_tokens(&tokens, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_lexes_up_to_sixteen_erb_starts_inside_a_ruby_string_as_content)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  hb_array_T* within_limit = lex_string_with_nested_erb_starts(16, &allocator);
  ck_assert_int_eq(count_erb_start_tokens(within_limit), 1);
  herb_free_tokens(&within_limit, &allocator);

  hb_array_T* over_limit = lex_string_with_nested_erb_starts(17, &allocator);
  ck_assert_int_eq(count_erb_start_tokens(over_limit), 18);
  herb_free_tokens(&over_limit, &allocator);

  hb_allocator_destroy(&allocator);
END

TEST(test_herb_lexes_many_unclosed_erb_tags)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T source;
  hb_buffer_init(&source, 4096, &allocator);

  for (size_t index = 0; index < 2000; index++) {
    hb_buffer_append(&source, "<% xi");
  }

  hb_array_T* tokens = herb_lex(hb_buffer_value(&source), &allocator);

  ck_assert_int_eq(count_erb_start_tokens(tokens), 2000);
  ck_assert_int_eq(hb_array_size(tokens), 4001);

  token_T* last_content = hb_array_pointer_get(tokens, 3999);

  ck_assert_int_eq(last_content->type, TOKEN_ERB_CONTENT);
  ck_assert_int_eq(last_content->value.length, 3);

  herb_free_tokens(&tokens, &allocator);
  hb_buffer_free(&source);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_reports_ruby_parse_error_positions_on_later_lines)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<% end %>\n<% end %>\n  <% end %>", &options, &allocator);

  ck_assert_int_eq(hb_array_size(document->base.errors), 3);

  uint32_t expected[3][4] = { { 1, 3, 1, 6 }, { 2, 3, 2, 6 }, { 3, 5, 3, 8 } };

  for (size_t index = 0; index < 3; index++) {
    ERROR_T* error = hb_array_pointer_get(document->base.errors, index);

    ck_assert_int_eq(error->type, RUBY_PARSE_ERROR);
    ck_assert_int_eq(error->location.start.line, expected[index][0]);
    ck_assert_int_eq(error->location.start.column, expected[index][1]);
    ck_assert_int_eq(error->location.end.line, expected[index][2]);
    ck_assert_int_eq(error->location.end.column, expected[index][3]);
  }

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TEST(test_herb_keeps_block_locals_that_shadow_the_tag_helper_in_every_block)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.action_view_helpers = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse(
    "<% [1].each do |tag| %><%= tag.name %><% end %><%= tag.div %><% [2].each do |tag| %><%= tag.span %><% end %>",
    &options,
    &allocator
  );

  ck_assert_int_eq(hb_array_size(document->children), 3);

  AST_ERB_BLOCK_NODE_T* first_block = hb_array_pointer_get(document->children, 0);
  AST_NODE_T* helper = hb_array_pointer_get(document->children, 1);
  AST_ERB_BLOCK_NODE_T* second_block = hb_array_pointer_get(document->children, 2);

  ck_assert_int_eq(first_block->base.type, AST_ERB_BLOCK_NODE);
  ck_assert_int_eq(helper->type, AST_HTML_ELEMENT_NODE);
  ck_assert_int_eq(second_block->base.type, AST_ERB_BLOCK_NODE);

  AST_NODE_T* first_body = hb_array_pointer_get(first_block->body, 0);
  AST_NODE_T* second_body = hb_array_pointer_get(second_block->body, 0);

  ck_assert_int_eq(first_body->type, AST_ERB_CONTENT_NODE);
  ck_assert_int_eq(second_body->type, AST_ERB_CONTENT_NODE);

  ast_node_free((AST_NODE_T*) document, &allocator);
  hb_allocator_destroy(&allocator);
END

TCase *herb_tests(void) {
  TCase *herb = tcase_create("Herb");

  tcase_add_test(herb, test_herb_version);
  tcase_add_test(herb, test_herb_frees_an_error_with_an_empty_string_field);
  tcase_add_test(herb, test_herb_frees_a_tag_helper_with_an_empty_tag_name);
  tcase_add_test(herb, test_herb_parses_a_tag_helper_block_without_a_closing_tag);
  tcase_add_test(herb, test_herb_parses_a_tag_helper_block_with_an_unclosed_end_tag);
  tcase_add_test(herb, test_herb_ends_a_dot_notation_tag_name_before_an_erb_tag);
  tcase_add_test(herb, test_herb_reports_a_missing_value_for_an_erb_attribute_name);
  tcase_add_test(herb, test_herb_frees_the_helper_name_of_a_void_element_helper_with_a_block);
  tcase_add_test(herb, test_herb_frees_mixed_when_and_in_conditions_of_an_inline_case);
  tcase_add_test(herb, test_herb_frees_pretty_printed_strings_that_start_with_a_null_byte);
  tcase_add_test(herb, test_herb_frees_overlapping_conditional_elements);
  tcase_add_test(herb, test_herb_frees_the_attributes_of_an_empty_tag_attributes_call);
  tcase_add_test(herb, test_herb_frees_the_nonce_attribute_of_a_tag_helper_with_nonce_false);
  tcase_add_test(herb, test_herb_frees_the_keyword_partial_of_a_render_call_with_a_positional_partial);
  tcase_add_test(herb, test_herb_keeps_nodes_when_a_replacement_cannot_be_stored);
  tcase_add_test(herb, test_herb_matches_close_tags_when_their_names_cannot_be_stored);
  tcase_add_test(herb, test_herb_skips_conditional_elements_when_their_open_tags_cannot_be_stored);
  tcase_add_test(herb, test_herb_keeps_the_nodes_when_a_shared_conditional_element_cannot_be_stored);
  tcase_add_test(herb, test_herb_points_error_tokens_of_a_reparsed_helper_body_into_the_source);
  tcase_add_test(herb, test_herb_keeps_the_unclosed_tag_error_of_a_herb_state_directive);
  tcase_add_test(herb, test_herb_keeps_the_unclosed_tag_error_of_a_herb_directive);
  tcase_add_test(herb, test_herb_reports_ruby_parse_errors_of_a_herb_state_directive);
  tcase_add_test(herb, test_herb_reports_deeply_nested_ruby_on_a_small_stack);
  tcase_add_test(herb, test_herb_reports_deeply_nested_regexp_groups_on_a_small_stack);
  tcase_add_test(herb, test_herb_supports_sources_up_to_uint32_max_bytes);
  tcase_add_test(herb, test_herb_lexes_an_oversized_source_to_an_error_token);
  tcase_add_test(herb, test_herb_parses_an_oversized_source_to_an_empty_document_with_an_error);
  tcase_add_test(herb, test_herb_reports_a_missing_operand_after_a_deeply_nested_ruby_expression);
  tcase_add_test(herb, test_herb_analyzes_a_deeply_nested_ruby_expression);
  tcase_add_test(herb, test_herb_splits_an_image_tag_size);
  tcase_add_test(herb, test_herb_splits_an_image_tag_size_with_long_dimensions);
  tcase_add_test(herb, test_herb_lexes_an_erb_start_inside_a_ruby_string_as_content);
  tcase_add_test(herb, test_herb_rechecks_a_nested_erb_start_after_the_checked_erb_end);
  tcase_add_test(herb, test_herb_lexes_up_to_sixteen_erb_starts_inside_a_ruby_string_as_content);
  tcase_add_test(herb, test_herb_lexes_many_unclosed_erb_tags);
  tcase_add_test(herb, test_herb_reports_ruby_parse_error_positions_on_later_lines);
  tcase_add_test(herb, test_herb_keeps_block_locals_that_shadow_the_tag_helper_in_every_block);

  return herb;
}
