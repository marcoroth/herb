#include "include/test.h"
#include "../../src/include/herb.h"
#include "../../src/include/lib/hb_allocator.h"

TEST(test_herb_version)
  ck_assert_str_eq(herb_version(), "0.11.2");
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

TCase *herb_tests(void) {
  TCase *herb = tcase_create("Herb");

  tcase_add_test(herb, test_herb_version);
  tcase_add_test(herb, test_herb_frees_an_error_with_an_empty_string_field);
  tcase_add_test(herb, test_herb_frees_a_tag_helper_with_an_empty_tag_name);
  tcase_add_test(herb, test_herb_parses_a_tag_helper_block_without_a_closing_tag);

  return herb;
}
