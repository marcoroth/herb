#include "include/test.h"

#include "../../src/include/extract.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_buffer.h"
#include "../../src/include/lexer/lexer.h"
#include "../../src/include/parser/parser.h"

#include <string.h>

TEST(extract_ruby_single_erb_with_semicolons)
  char* source = "<% if %>\n<% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   if  ;\n   end  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_multiple_erb_same_line_with_semicolon)
  char* source = "<% x = 1 %> <% y = 2 %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "   x = 1  ;    y = 2  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_three_erb_same_line_with_semicolons)
  char* source = "<% a = 1 %> <% b = 2 %> <% c = 3 %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "   a = 1  ;    b = 2  ;    c = 3  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_different_lines_with_semicolons)
  char* source = "<% x = 1 %>\n<% y = 2 %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   x = 1  ;\n   y = 2  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_mixed_lines)
  char* source = "<% a = 1 %> <% b = 2 %>\n<% c = 3 %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   a = 1  ;    b = 2  ;\n   c = 3  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_output_tags_same_line)
  char* source = "<%= x %> <%= y %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "    x  ;     y  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_empty_erb_same_line)
  char* source = "<%  %> <%  %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "     ;      ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_comments_skipped)
  char* source = "<%# comment %> <% code %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "                  code  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_issue_135_if_without_condition)
  char* source = "<% if %>\n<% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   if  ;\n   end  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_same_line)
  char* source = "<% if true %><% # Comment here %><% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "   if true  ;                       end  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_with_newline)
  char* source = "<% if true %><% # Comment here %>\n<% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   if true  ;                    \n   end  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_comment_on_own_line)
  char* source = "<% if true %>\n<% # Comment here %>\n<% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   if true  ;\n   # Comment here   \n   end  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_with_spaces)
  char* source = "<%  # Comment %> <% code %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "                    code  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_multiline)
  char* source = "<% # Comment\nmore %> <% code %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  char expected[] = "   # Comment\nmore  ;    code  ;";
  ck_assert_str_eq(result, expected);

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_between_code)
  char* source = "<% if true %><% # Comment here %><%= hello %><% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "   if true  ;                        hello  ;   end  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_inline_comment_complex)
  char* source = "<% # Comment here %><% if true %><% # Comment here %><%= hello %><% end %>";

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  char* result = herb_extract_ruby_with_semicolons(source, &allocator);

  ck_assert_str_eq(result, "                       if true  ;                        hello  ;   end  ;");

  hb_allocator_dealloc(&allocator, result);
  hb_allocator_destroy(&allocator);
END

TEST(extract_ruby_with_options_semicolons_false)
  char* source = "<% x = 1 %> <% y = 2 %>";

  hb_buffer_T output;
  hb_allocator_T malloc_alloc = hb_allocator_with_malloc();
  hb_buffer_init(&output, strlen(source), &malloc_alloc);

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  herb_extract_ruby_options_T options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  options.semicolons = false;

  herb_extract_ruby_to_buffer_with_options(source, &output, &options, &allocator);

  ck_assert_str_eq(output.value, "   x = 1       y = 2   ");

  hb_allocator_destroy(&allocator);
  hb_buffer_free(&output);
END

TEST(extract_ruby_with_options_comments_true)
  char* source = "<%# comment %>\n<% code %>";

  hb_buffer_T output;
  hb_allocator_T malloc_alloc = hb_allocator_with_malloc();
  hb_buffer_init(&output, strlen(source), &malloc_alloc);

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  herb_extract_ruby_options_T options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  options.comments = true;

  herb_extract_ruby_to_buffer_with_options(source, &output, &options, &allocator);

  ck_assert_str_eq(output.value, "  # comment   \n   code  ;");

  hb_allocator_destroy(&allocator);
  hb_buffer_free(&output);
END

TEST(extract_ruby_with_options_preserve_positions_false)
  char* source = "<% x = 1 %> <% y = 2 %>";

  hb_buffer_T output;
  hb_allocator_T malloc_alloc = hb_allocator_with_malloc();
  hb_buffer_init(&output, strlen(source), &malloc_alloc);

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  herb_extract_ruby_options_T options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  options.preserve_positions = false;

  herb_extract_ruby_to_buffer_with_options(source, &output, &options, &allocator);

  ck_assert_str_eq(output.value, " x = 1 \n y = 2 ");

  hb_allocator_destroy(&allocator);
  hb_buffer_free(&output);
END

TEST(extract_ruby_with_options_preserve_positions_false_and_comments_true)
  char* source = "<%# comment %><%= something %>";

  hb_buffer_T output;
  hb_allocator_T malloc_alloc = hb_allocator_with_malloc();
  hb_buffer_init(&output, strlen(source), &malloc_alloc);

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  herb_extract_ruby_options_T options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  options.preserve_positions = false;
  options.comments = true;

  herb_extract_ruby_to_buffer_with_options(source, &output, &options, &allocator);

  ck_assert_str_eq(output.value, "# comment \n something ");

  hb_allocator_destroy(&allocator);
  hb_buffer_free(&output);
END

TEST(extract_ruby_with_options_default)
  char* source = "<% x = 1 %> <% y = 2 %>";

  hb_buffer_T output;
  hb_allocator_T malloc_alloc = hb_allocator_with_malloc();
  hb_buffer_init(&output, strlen(source), &malloc_alloc);

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  herb_extract_ruby_to_buffer_with_options(source, &output, &HERB_EXTRACT_RUBY_DEFAULT_OPTIONS, &allocator);

  ck_assert_str_eq(output.value, "   x = 1  ;    y = 2  ;");

  hb_allocator_destroy(&allocator);
  hb_buffer_free(&output);
END

static void assert_replayed_extraction_matches(const char* source, const hb_string_T* erb_openers, size_t erb_opener_count) {
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA);

  parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
  options.timeout_ms = 0;
  options.erb_openers = erb_openers;
  options.erb_opener_count = erb_opener_count;

  lexer_T lexer = { 0 };
  lexer_init(&lexer, source, &allocator);
  lexer_apply_erb_openers(&lexer, &options);

  lexer_erb_tokens_T erb_tokens = { 0 };
  hb_narray_init(&erb_tokens.tokens, sizeof(token_T), 8, &allocator);
  lexer.erb_tokens = &erb_tokens;

  parser_T parser = { 0 };
  herb_parser_init(&parser, &lexer, options);
  herb_parser_parse(&parser);
  herb_parser_deinit(&parser);

  ck_assert(erb_tokens.complete);

  herb_extract_ruby_options_T extract_options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  extract_options.erb_openers = erb_openers;
  extract_options.erb_opener_count = erb_opener_count;

  hb_buffer_T lexed;
  hb_buffer_T replayed;
  hb_buffer_init(&lexed, strlen(source) + 1, &allocator);
  hb_buffer_init(&replayed, strlen(source) + 1, &allocator);

  herb_extract_ruby_to_buffer_with_options(source, &lexed, &extract_options, &allocator);
  herb_extract_ruby_from_erb_tokens(source, &erb_tokens.tokens, &replayed, &extract_options);

  ck_assert_uint_eq(replayed.length, lexed.length);
  ck_assert(memcmp(replayed.value, lexed.value, lexed.length) == 0);

  hb_allocator_destroy(&allocator);
}

TEST(extract_ruby_from_erb_tokens_matches_lexed_extraction)
  const char* sources[] = {
    "",
    "<div>no erb</div>",
    "<% if x %>\n  <p><%= y %></p>\n<% end %>",
    "<%% escaped %> <%%= escaped %>",
    "<%# one line comment %>\n<%#\n  multi\n  line\n%>",
    "<p><% # inline comment %></p>\n<% # own line %>\n",
    "<%- x -%>\n<%= y =%>",
    "line\r\n<% x %>\r\n<%= y %>",
    "<div class=\"<%= klass %>\" <%= attrs %>>",
    "<% unterminated",
    "<%= a %><%= b %><% c %>",
    "<script>var x = <%= value.to_json %>;</script>",
    "<!-- <% commented %> -->",
    "<%graphql query { user } %>\n<%= render x %>",
  };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    assert_replayed_extraction_matches(sources[index], NULL, 0);
  }

  hb_string_T openers[] = { hb_string("<%graphql") };

  for (size_t index = 0; index < sizeof(sources) / sizeof(sources[0]); index++) {
    assert_replayed_extraction_matches(sources[index], openers, 1);
  }
END

TCase *extract_tests(void) {
  TCase *extract = tcase_create("Extract");

  tcase_add_test(extract, extract_ruby_single_erb_with_semicolons);
  tcase_add_test(extract, extract_ruby_multiple_erb_same_line_with_semicolon);
  tcase_add_test(extract, extract_ruby_three_erb_same_line_with_semicolons);
  tcase_add_test(extract, extract_ruby_different_lines_with_semicolons);
  tcase_add_test(extract, extract_ruby_mixed_lines);
  tcase_add_test(extract, extract_ruby_output_tags_same_line);
  tcase_add_test(extract, extract_ruby_empty_erb_same_line);
  tcase_add_test(extract, extract_ruby_comments_skipped);
  tcase_add_test(extract, extract_ruby_issue_135_if_without_condition);
  tcase_add_test(extract, extract_ruby_inline_comment_same_line);
  tcase_add_test(extract, extract_ruby_inline_comment_with_newline);
  tcase_add_test(extract, extract_ruby_comment_on_own_line);
  tcase_add_test(extract, extract_ruby_inline_comment_with_spaces);
  tcase_add_test(extract, extract_ruby_inline_comment_multiline);
  tcase_add_test(extract, extract_ruby_inline_comment_between_code);
  tcase_add_test(extract, extract_ruby_inline_comment_complex);
  tcase_add_test(extract, extract_ruby_with_options_semicolons_false);
  tcase_add_test(extract, extract_ruby_with_options_comments_true);
  tcase_add_test(extract, extract_ruby_with_options_preserve_positions_false);
  tcase_add_test(extract, extract_ruby_with_options_preserve_positions_false_and_comments_true);
  tcase_add_test(extract, extract_ruby_with_options_default);
  tcase_add_test(extract, extract_ruby_from_erb_tokens_matches_lexed_extraction);

  return extract;
}
