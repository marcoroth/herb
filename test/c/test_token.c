#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "include/test.h"
#include "../../src/include/herb.h"
#include "../../src/include/lexer/lex_helpers.h"
#include "../../src/include/lexer/lexer.h"
#include "../../src/include/lexer/token.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_string.h"

TEST(test_token)
  ck_assert(hb_string_equals(token_type_to_string(TOKEN_IDENTIFIER), hb_string("TOKEN_IDENTIFIER")));
END

TEST(test_token_type_to_friendly_string)
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_IDENTIFIER), hb_string("an identifier")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_WHITESPACE), hb_string("whitespace")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_NEWLINE), hb_string("a newline")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_QUOTE), hb_string("a quote")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_CHARACTER), hb_string("a character")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_EOF), hb_string("end of file")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_TAG_START), hb_string("`<`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_TAG_END), hb_string("`>`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_TAG_SELF_CLOSE), hb_string("`/>`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_TAG_START_CLOSE), hb_string("`</`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_COMMENT_START), hb_string("`<!--`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_HTML_COMMENT_END), hb_string("`-->`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_EQUALS), hb_string("`=`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_SLASH), hb_string("`/`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_COLON), hb_string("`:`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_ERB_START), hb_string("`<%`")));
  ck_assert(hb_string_equals(token_type_to_friendly_string(TOKEN_ERB_END), hb_string("`%>`")));
END

TEST(test_token_types_to_friendly_string)
  hb_allocator_T alloc = hb_allocator_with_malloc();

  char* result1 = token_types_to_friendly_string(&alloc, TOKEN_IDENTIFIER);
  ck_assert_str_eq(result1, "an identifier");
  hb_allocator_dealloc(&alloc, result1);

  char* result2 = token_types_to_friendly_string(&alloc, TOKEN_IDENTIFIER, TOKEN_QUOTE);
  ck_assert_str_eq(result2, "an identifier or a quote");
  hb_allocator_dealloc(&alloc, result2);

  char* result3 = token_types_to_friendly_string(&alloc, TOKEN_IDENTIFIER, TOKEN_QUOTE, TOKEN_ERB_START);
  ck_assert_str_eq(result3, "an identifier, a quote, or `<%`");
  hb_allocator_dealloc(&alloc, result3);

  char* result4 = token_types_to_friendly_string(&alloc, TOKEN_IDENTIFIER, TOKEN_ERB_START, TOKEN_WHITESPACE, TOKEN_NEWLINE);
  ck_assert_str_eq(result4, "an identifier, `<%`, whitespace, or a newline");
  hb_allocator_dealloc(&alloc, result4);

  char* result5 = token_types_to_friendly_string(&alloc, TOKEN_HTML_TAG_START, TOKEN_HTML_TAG_END, TOKEN_EQUALS);
  ck_assert_str_eq(result5, "`<`, `>`, or `=`");
  hb_allocator_dealloc(&alloc, result5);
END

TEST(test_token_to_string)
  hb_allocator_T allocator = hb_allocator_with_malloc();
  hb_buffer_T output;
  hb_buffer_init(&output, 1024, &allocator);
  herb_lex_to_buffer("hello", &output, &allocator);

  ck_assert_str_eq(
    output.value,
    "#<Herb::Token type=\"TOKEN_IDENTIFIER\" value=\"hello\" range=[0, 5] start=(1:0) end=(1:5)>\n"
    "#<Herb::Token type=\"TOKEN_EOF\" value=\"<EOF>\" range=[5, 5] start=(1:5) end=(1:5)>\n"
  );

  hb_buffer_free(&output);
END

TEST(test_token_to_string_with_many_newlines)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  token_T token = {
    .value = hb_string(
      "\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n"
      "\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n"
      "\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n"
      "\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n"
    ),
    .range = (range_T) { .from = 2, .to = 82 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 81, .column = 0 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  hb_string_T string = token_to_string(&allocator, &token);

  ck_assert_str_eq(
    string.data,
    "#<Herb::Token type=\"TOKEN_ERB_CONTENT\" value=\""
    "\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n"
    "\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n"
    "\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n"
    "\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n"
    "\" range=[2, 82] start=(1:2) end=(81:0)>"
  );
  ck_assert_int_eq(string.length, strlen(string.data));

  hb_allocator_dealloc(&allocator, string.data);
  ck_assert_int_eq(stats->deallocation_count, stats->allocation_count);

  hb_allocator_destroy(&allocator);
END

TEST(test_token_to_string_with_many_carriage_returns_and_newlines)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  token_T token = {
    .value = hb_string(
      "\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n"
      "\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n"
      "\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n"
      "\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n\r\n"
    ),
    .range = (range_T) { .from = 2, .to = 82 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 41, .column = 0 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  hb_string_T string = token_to_string(&allocator, &token);

  ck_assert_str_eq(
    string.data,
    "#<Herb::Token type=\"TOKEN_ERB_CONTENT\" value=\""
    "\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n"
    "\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n"
    "\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n"
    "\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n\\r\\n"
    "\" range=[2, 82] start=(1:2) end=(41:0)>"
  );
  ck_assert_int_eq(string.length, strlen(string.data));

  hb_allocator_dealloc(&allocator, string.data);
  ck_assert_int_eq(stats->deallocation_count, stats->allocation_count);

  hb_allocator_destroy(&allocator);
END

TEST(test_token_to_string_with_large_numbers)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  token_T token = {
    .value = hb_string("a"),
    .range = (range_T) { .from = UINT32_MAX, .to = UINT32_MAX },
    .location = { .start = { .line = UINT32_MAX, .column = UINT32_MAX }, .end = { .line = UINT32_MAX, .column = UINT32_MAX } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  hb_string_T string = token_to_string(&allocator, &token);

  ck_assert_str_eq(
    string.data,
    "#<Herb::Token type=\"TOKEN_ERB_CONTENT\" value=\"a\" "
    "range=[4294967295, 4294967295] start=(4294967295:4294967295) end=(4294967295:4294967295)>"
  );
  ck_assert_int_eq(string.length, strlen(string.data));

  hb_allocator_dealloc(&allocator, string.data);
  ck_assert_int_eq(stats->deallocation_count, stats->allocation_count);

  hb_allocator_destroy(&allocator);
END

TEST(test_token_split)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  token_T token = {
    .value = hb_string(" case variable when \"a\" "),
    .range = (range_T) { .from = 2, .to = 26 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 1, .column = 26 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  token_T* head = NULL;
  token_T* tail = NULL;

  ck_assert(token_split(&token, 15, &allocator, &head, &tail));

  ck_assert(hb_string_equals(head->value, hb_string(" case variable ")));
  ck_assert_int_eq(head->range.from, 2);
  ck_assert_int_eq(head->range.to, 17);
  ck_assert_int_eq(head->location.start.line, 1);
  ck_assert_int_eq(head->location.start.column, 2);
  ck_assert_int_eq(head->location.end.line, 1);
  ck_assert_int_eq(head->location.end.column, 17);

  ck_assert(hb_string_equals(tail->value, hb_string("when \"a\" ")));
  ck_assert_int_eq(tail->range.from, 17);
  ck_assert_int_eq(tail->range.to, 26);
  ck_assert_int_eq(tail->location.start.line, 1);
  ck_assert_int_eq(tail->location.start.column, 17);
  ck_assert_int_eq(tail->location.end.line, 1);
  ck_assert_int_eq(tail->location.end.column, 26);

  ck_assert_int_eq(head->type, TOKEN_ERB_CONTENT);
  ck_assert_int_eq(tail->type, TOKEN_ERB_CONTENT);

  token_free(head, &allocator);
  token_free(tail, &allocator);
END

TEST(test_token_split_across_newlines)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  token_T token = {
    .value = hb_string(" case variable\n   when \"a\" "),
    .range = (range_T) { .from = 2, .to = 29 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 2, .column = 12 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  token_T* head = NULL;
  token_T* tail = NULL;

  ck_assert(token_split(&token, 18, &allocator, &head, &tail));

  ck_assert(hb_string_equals(head->value, hb_string(" case variable\n   ")));
  ck_assert_int_eq(head->location.end.line, 2);
  ck_assert_int_eq(head->location.end.column, 3);

  ck_assert(hb_string_equals(tail->value, hb_string("when \"a\" ")));
  ck_assert_int_eq(tail->location.start.line, 2);
  ck_assert_int_eq(tail->location.start.column, 3);
  ck_assert_int_eq(tail->location.end.line, 2);
  ck_assert_int_eq(tail->location.end.column, 12);

  token_free(head, &allocator);
  token_free(tail, &allocator);
END

TEST(test_token_split_across_line_breaks_with_carriage_returns)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  token_T crlf = {
    .value = hb_string(" case variable\r\n   when \"a\" "),
    .range = (range_T) { .from = 2, .to = 30 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 2, .column = 12 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  token_T* head = NULL;
  token_T* tail = NULL;

  ck_assert(token_split(&crlf, 19, &allocator, &head, &tail));
  ck_assert_int_eq(head->location.end.line, 2);
  ck_assert_int_eq(head->location.end.column, 3);
  ck_assert_int_eq(tail->location.start.line, 2);
  ck_assert_int_eq(tail->location.start.column, 3);

  token_free(head, &allocator);
  token_free(tail, &allocator);

  ck_assert(token_split(&crlf, 15, &allocator, &head, &tail));
  ck_assert_int_eq(head->location.end.line, 1);
  ck_assert_int_eq(head->location.end.column, 17);

  token_free(head, &allocator);
  token_free(tail, &allocator);

  token_T lone = {
    .value = hb_string(" case variable\r   when \"a\" "),
    .range = (range_T) { .from = 2, .to = 29 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 2, .column = 12 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  ck_assert(token_split(&lone, 18, &allocator, &head, &tail));
  ck_assert_int_eq(tail->location.start.line, 2);
  ck_assert_int_eq(tail->location.start.column, 3);

  token_free(head, &allocator);
  token_free(tail, &allocator);
END

TEST(test_token_split_counts_columns_in_characters)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  token_T token = {
    .value = hb_string(" case \u00fcber when \"a\" "),
    .range = (range_T) { .from = 2, .to = 27 },
    .location = { .start = { .line = 1, .column = 2 }, .end = { .line = 1, .column = 26 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  token_T* head = NULL;
  token_T* tail = NULL;

  ck_assert(token_split(&token, 12, &allocator, &head, &tail));

  ck_assert(hb_string_equals(head->value, hb_string(" case \u00fcber ")));
  ck_assert_int_eq(head->location.end.column, 13);
  ck_assert_int_eq(tail->location.start.column, 13);

  token_free(head, &allocator);
  token_free(tail, &allocator);
END

TEST(test_token_split_rejects_invalid_offsets)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  token_T token = {
    .value = hb_string(" case \u00fcber "),
    .range = (range_T) { .from = 0, .to = 13 },
    .location = { .start = { .line = 1, .column = 0 }, .end = { .line = 1, .column = 12 } },
    .type = TOKEN_ERB_CONTENT,
    .owns_value = false,
  };

  token_T* head = NULL;
  token_T* tail = NULL;

  ck_assert(!token_split(&token, 0, &allocator, &head, &tail));
  ck_assert(!token_split(&token, token.value.length, &allocator, &head, &tail));
  ck_assert(!token_split(&token, token.value.length + 1, &allocator, &head, &tail));
  ck_assert(!token_split(&token, 7, &allocator, &head, &tail));
  ck_assert(!token_split(NULL, 3, &allocator, &head, &tail));

  ck_assert_ptr_eq(head, NULL);
  ck_assert_ptr_eq(tail, NULL);
END

TEST(test_lexer_init_clears_the_token_pool)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  lexer_T lexer;
  memset(&lexer, 0xFF, sizeof(lexer));
  lexer_init(&lexer, "a", &allocator);

  ck_assert_ptr_eq(lexer.token_pool, NULL);

  token_free(lexer_next_token(&lexer), &allocator);
END

TEST(test_token_release_reuses_the_token)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  lexer_token_pool_T pool = { 0 };
  lexer_T lexer = { 0 };
  lexer_init(&lexer, "a b", &allocator);
  lexer.token_pool = &pool;

  token_T* first = lexer_next_token(&lexer);
  token_release(first, &lexer);

  token_T* second = lexer_next_token(&lexer);

  ck_assert_ptr_eq(second, first);
  ck_assert_int_eq(second->type, TOKEN_WHITESPACE);
  ck_assert(hb_string_equals(second->value, hb_string(" ")));
  ck_assert_int_eq(second->range.from, 1);
  ck_assert_int_eq(second->range.to, 2);
  ck_assert_int_eq(stats->allocation_count, 1);
  ck_assert_int_eq(stats->deallocation_count, 0);

  token_release(second, &lexer);
  token_pool_free(&pool, &allocator);

  ck_assert_int_eq(pool.size, 0);
  ck_assert_int_eq(stats->deallocation_count, 1);

  hb_allocator_destroy(&allocator);
END

TEST(test_token_release_frees_when_the_pool_is_full)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  lexer_token_pool_T pool = { 0 };
  lexer_T lexer = { 0 };
  lexer_init(&lexer, "a b c d e f", &allocator);
  lexer.token_pool = &pool;

  token_T* tokens[LEXER_TOKEN_POOL_CAPACITY + 1];

  for (size_t i = 0; i < LEXER_TOKEN_POOL_CAPACITY + 1; i++) {
    tokens[i] = lexer_next_token(&lexer);
  }

  for (size_t i = 0; i < LEXER_TOKEN_POOL_CAPACITY + 1; i++) {
    token_release(tokens[i], &lexer);
  }

  ck_assert_int_eq(pool.size, LEXER_TOKEN_POOL_CAPACITY);
  ck_assert_int_eq(stats->deallocation_count, 1);

  token_pool_free(&pool, &allocator);

  ck_assert_int_eq(stats->deallocation_count, stats->allocation_count);

  hb_allocator_destroy(&allocator);
END

TEST(test_token_release_without_a_pool)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

  lexer_T lexer = { 0 };
  lexer_init(&lexer, "a b", &allocator);

  token_release(lexer_next_token(&lexer), &lexer);
  token_release(NULL, &lexer);

  ck_assert_int_eq(stats->allocation_count, 1);
  ck_assert_int_eq(stats->deallocation_count, 1);

  hb_allocator_destroy(&allocator);
END

TCase *token_tests(void) {
  TCase *token = tcase_create("Token");

  tcase_add_test(token, test_token);
  tcase_add_test(token, test_token_type_to_friendly_string);
  tcase_add_test(token, test_token_types_to_friendly_string);
  tcase_add_test(token, test_token_to_string);
  tcase_add_test(token, test_token_to_string_with_many_newlines);
  tcase_add_test(token, test_token_to_string_with_many_carriage_returns_and_newlines);
  tcase_add_test(token, test_token_to_string_with_large_numbers);
  tcase_add_test(token, test_token_split);
  tcase_add_test(token, test_token_split_across_newlines);
  tcase_add_test(token, test_token_split_across_line_breaks_with_carriage_returns);
  tcase_add_test(token, test_token_split_counts_columns_in_characters);
  tcase_add_test(token, test_token_split_rejects_invalid_offsets);
  tcase_add_test(token, test_lexer_init_clears_the_token_pool);
  tcase_add_test(token, test_token_release_reuses_the_token);
  tcase_add_test(token, test_token_release_frees_when_the_pool_is_full);
  tcase_add_test(token, test_token_release_without_a_pool);

  return token;
}
