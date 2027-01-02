#include "include/test.h"
#include "../../src/include/herb.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_clock.h"
#include "../../src/include/parser/parser.h"

static uint64_t stub_now = 0;

static uint64_t stub_clock(void) {
  return stub_now++;
}

TEST(test_clock_reports_real_time_by_default)
  uint64_t first = hb_monotonic_ms();
  uint64_t second = hb_monotonic_ms();

  ck_assert_uint_ge(second, first);
  ck_assert_uint_gt(first, 0);
END

TEST(test_clock_source_can_be_replaced_and_restored)
  uint64_t real = hb_monotonic_ms();

  stub_now = 0;
  hb_clock_set_source(stub_clock);

  ck_assert_uint_eq(hb_monotonic_ms(), 0);
  ck_assert_uint_eq(hb_monotonic_ms(), 1);
  ck_assert_uint_eq(hb_monotonic_ms(), 2);

  hb_clock_set_source(NULL);

  ck_assert_uint_ge(hb_monotonic_ms(), real);
END

TEST(test_timeout_frees_every_node_wherever_the_parse_stops)
  const char* source = "<div><% if a %><span><%= a %></span><% end %><p><%= b %></p><em><%= c %></em></div>\n";

  for (uint32_t ticks = 1; ticks <= 128; ticks++) {
    hb_allocator_T allocator = hb_allocator_with_tracking();

    parser_options_T options = HERB_DEFAULT_PARSER_OPTIONS;
    options.timeout_ms = ticks;

    stub_now = 0;
    hb_clock_set_source(stub_clock);

    AST_DOCUMENT_NODE_T* document = herb_parse(source, &options, &allocator);
    hb_clock_set_source(NULL);

    ck_assert_ptr_nonnull(document);
    ast_node_free((AST_NODE_T*) document, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);

    ck_assert_uint_eq(stats->allocation_count, stats->deallocation_count);
    ck_assert_uint_eq(stats->untracked_deallocation_count, 0);

    hb_allocator_destroy(&allocator);
  }
END

TCase *hb_clock_tests(void) {
  TCase *clock = tcase_create("hb_clock");

  tcase_add_test(clock, test_clock_reports_real_time_by_default);
  tcase_add_test(clock, test_clock_source_can_be_replaced_and_restored);
  tcase_add_test(clock, test_timeout_frees_every_node_wherever_the_parse_stops);

  return clock;
}
