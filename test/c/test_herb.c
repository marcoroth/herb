#include "include/test.h"
#include "../../src/include/herb.h"
#include "../../src/include/lib/hb_allocator.h"

#include <string.h>

TEST(test_herb_version)
  ck_assert_str_eq(herb_version(), "0.11.3");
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

TEST(test_herb_ends_a_dot_notation_tag_name_before_an_erb_tag)
  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.dot_notation_tags = true;

  hb_allocator_T allocator = hb_allocator_with_malloc();

  AST_DOCUMENT_NODE_T* document = herb_parse("<Dialog.<%= name %>></Dialog>", &options, &allocator);
  AST_HTML_ELEMENT_NODE_T* element = hb_narray_pointer_get(document->children, 0);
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
  AST_HTML_ELEMENT_NODE_T* element = hb_narray_pointer_get(document->children, 0);
  AST_HTML_OPEN_TAG_NODE_T* open_tag = (AST_HTML_OPEN_TAG_NODE_T*) element->open_tag;
  AST_HTML_ATTRIBUTE_NODE_T* attribute = hb_narray_pointer_get(open_tag->children, 0);
  ERROR_T* error = hb_narray_pointer_get(attribute->value->base.errors, 0);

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

TCase *herb_tests(void) {
  TCase *herb = tcase_create("Herb");

  tcase_add_test(herb, test_herb_version);
  tcase_add_test(herb, test_herb_frees_an_error_with_an_empty_string_field);
  tcase_add_test(herb, test_herb_frees_a_tag_helper_with_an_empty_tag_name);
  tcase_add_test(herb, test_herb_parses_a_tag_helper_block_without_a_closing_tag);
  tcase_add_test(herb, test_herb_ends_a_dot_notation_tag_name_before_an_erb_tag);
  tcase_add_test(herb, test_herb_reports_a_missing_value_for_an_erb_attribute_name);
  tcase_add_test(herb, test_herb_frees_the_helper_name_of_a_void_element_helper_with_a_block);
  tcase_add_test(herb, test_herb_frees_mixed_when_and_in_conditions_of_an_inline_case);
  tcase_add_test(herb, test_herb_frees_the_attributes_of_an_empty_tag_attributes_call);

  return herb;
}
