#include "include/test.h"
#include "../../src/include/lib/hb_array.h"

TEST(test_hb_array_init)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  ck_assert(hb_array_init(&array, sizeof(uint64_t), 1024, &allocator));

  ck_assert_int_eq(array.item_size, sizeof(uint64_t));
  ck_assert_int_eq(array.capacity, 1024);
  ck_assert_int_eq(array.size, 0);
  ck_assert_ptr_nonnull(array.items);

  hb_array_deinit(&array);
END

TEST(test_hb_array_pointer_init)
  hb_array_T array;

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  ck_assert(hb_array_pointer_init(&array, 1024, &allocator));

  ck_assert_int_eq(array.item_size, sizeof(void *));
  ck_assert_int_eq(array.capacity, 1024);
  ck_assert_int_eq(array.size, 0);
  ck_assert_ptr_nonnull(array.items);

  hb_array_deinit(&array);
END

TEST(test_hb_array_append)
  hb_array_T array;

  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  ck_assert(hb_array_init(&array, sizeof(uint64_t), 2, &allocator));

  uint64_t number = 1;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.capacity, 2);

  number = 2;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.capacity, 2);

  number = 3;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.capacity, 4);

  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 2);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 2), 3);

  ck_assert_int_eq(array.size, 3);

  hb_array_deinit(&array);
END

TEST(test_hb_array_first_last)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_init(&array, sizeof(uint64_t), 2, &allocator);

  ck_assert_ptr_null(hb_array_first(&array));
  ck_assert_ptr_null(hb_array_last(&array));

  uint64_t number = 1;
  hb_array_append(&array, &number);

  ck_assert_int_eq(*(uint64_t *)hb_array_first(&array), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_last(&array), 1);

  number = 2;
  hb_array_append(&array, &number);

  ck_assert_int_eq(*(uint64_t *)hb_array_first(&array), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_last(&array), 2);

  hb_array_deinit(&array);
END

TEST(test_hb_array_stack_behavior)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_init(&array, sizeof(uint64_t), 2, &allocator);

  for(uint64_t i = 0; i < 4; i++) {
    hb_array_push(&array, &i);
  }

  uint64_t number;

  ck_assert(hb_array_pop(&array, &number));
  ck_assert_int_eq(number, 3);
  ck_assert_int_eq(array.size, 3);

  ck_assert(hb_array_pop(&array, &number));
  ck_assert_int_eq(number, 2);
  ck_assert_int_eq(array.size, 2);

  ck_assert(hb_array_pop(&array, &number));
  ck_assert_int_eq(number, 1);
  ck_assert_int_eq(array.size, 1);

  ck_assert(hb_array_pop(&array, &number));
  ck_assert_int_eq(number, 0);
  ck_assert_int_eq(array.size, 0);

  ck_assert(!hb_array_pop(&array, &number));

  hb_array_deinit(&array);
END

TEST(test_hb_array_remove)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_init(&array, sizeof(uint64_t), 2, &allocator);

  for(uint64_t i = 0; i < 4; i++) {
    hb_array_push(&array, &i);
  }

  hb_array_remove(&array, 0);
  ck_assert_int_eq(array.size, 3);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 2);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 2), 3);

  hb_array_remove(&array, 1);
  ck_assert_int_eq(array.size, 2);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 3);

  hb_array_remove(&array, 1);
  ck_assert_int_eq(array.size, 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 1);

  hb_array_remove(&array, 0);
  ck_assert_int_eq(array.size, 0);

  hb_array_deinit(&array);
END

// Test hb_array_size with NULL safety
TEST(test_hb_array_size)
  ck_assert_int_eq(hb_array_size(NULL), 0);
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_T array;
  hb_array_init(&array, sizeof(uint64_t), 5, &allocator);
  ck_assert_int_eq(hb_array_size(&array), 0);

  uint64_t item1 = 42, item2 = 99;
  hb_array_append(&array, &item1);
  ck_assert_int_eq(hb_array_size(&array), 1);

  hb_array_append(&array, &item2);
  ck_assert_int_eq(hb_array_size(&array), 2);

  hb_array_deinit(&array);
END

TEST(test_hb_array_init_returns_bool)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  ck_assert(hb_array_init(&array, sizeof(uint64_t), 4, &allocator));
  ck_assert_ptr_nonnull(array.items);
  ck_assert_int_eq(array.size, 0);
  ck_assert_int_eq(array.capacity, 4);

  hb_array_deinit(&array);
END

TEST(test_hb_array_append_returns_bool)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  ck_assert(hb_array_init(&array, sizeof(uint64_t), 2, &allocator));

  uint64_t number = 42;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.size, 1);

  number = 43;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.size, 2);

  number = 44;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.size, 3);
  ck_assert_int_eq(array.capacity, 4);

  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 42);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 43);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 2), 44);

  hb_array_deinit(&array);
END

TEST(test_hb_array_init_zero_capacity)
  hb_array_T array;
  hb_allocator_T allocator = hb_allocator_with_tracking();

  ck_assert(hb_array_init(&array, sizeof(uint64_t), 0, &allocator));
  ck_assert_int_eq(array.capacity, 0);
  ck_assert_int_eq(array.size, 0);
  ck_assert_ptr_null(array.items);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
  ck_assert_int_eq(stats->allocation_count, 0);

  uint64_t number = 1;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.capacity, 1);

  number = 2;
  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.capacity, 2);

  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 2);

  hb_array_deinit(&array);

  ck_assert_int_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_int_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

static void* failing_alloc(hb_allocator_T* self, size_t size) {
  return NULL;
}

static void* failing_realloc(hb_allocator_T* self, void* pointer, size_t old_size, size_t new_size) {
  return NULL;
}

TEST(test_hb_array_init_failure_leaves_empty_array)
  hb_array_T array;
  hb_allocator_T allocator = hb_allocator_with_malloc();
  allocator.alloc = failing_alloc;

  ck_assert(!hb_array_init(&array, sizeof(uint64_t), 4, &allocator));
  ck_assert_int_eq(array.capacity, 0);
  ck_assert_int_eq(array.size, 0);
  ck_assert_ptr_null(array.items);

  allocator.realloc = failing_realloc;

  uint64_t number = 42;
  ck_assert(!hb_array_append(&array, &number));
  ck_assert_int_eq(array.size, 0);
  ck_assert_ptr_null(array.items);

  allocator = hb_allocator_with_malloc();

  ck_assert(hb_array_append(&array, &number));
  ck_assert_int_eq(array.size, 1);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 42);

  hb_array_deinit(&array);
END

TEST(test_hb_array_new_and_free)
  hb_allocator_T allocator = hb_allocator_with_tracking();

  hb_array_T* array = hb_array_new(sizeof(uint64_t), 2, &allocator);
  ck_assert_ptr_nonnull(array);
  ck_assert_int_eq(array->item_size, sizeof(uint64_t));
  ck_assert_int_eq(array->capacity, 2);
  ck_assert_int_eq(array->size, 0);

  for (uint64_t i = 0; i < 3; i++) {
    ck_assert(hb_array_append(array, &i));
  }

  ck_assert_int_eq(hb_array_size(array), 3);
  ck_assert_int_eq(*(uint64_t *)hb_array_last(array), 2);

  hb_array_free(&array);
  ck_assert_ptr_null(array);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
  ck_assert_int_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_int_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_hb_array_pointer_new)
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_T* array = hb_array_pointer_new(0, &allocator);
  ck_assert_ptr_nonnull(array);
  ck_assert_int_eq(array->item_size, sizeof(void *));
  ck_assert_int_eq(array->capacity, 0);

  hb_array_free(&array);
END

TEST(test_hb_array_free_null)
  hb_array_T* array = NULL;

  hb_array_free(&array);
  hb_array_free(NULL);

  ck_assert_ptr_null(array);
END

TEST(test_hb_array_append_lazy)
  hb_allocator_T allocator = hb_allocator_with_tracking();
  hb_array_T* array = NULL;

  uint64_t first = 42, second = 99;

  ck_assert(hb_array_pointer_append_lazy(&array, &first, &allocator));
  ck_assert_ptr_nonnull(array);
  ck_assert_int_eq(array->item_size, sizeof(void *));
  ck_assert_int_eq(hb_array_size(array), 1);
  ck_assert_ptr_eq(hb_array_pointer_get(array, 0), &first);

  hb_array_T* allocated = array;
  ck_assert(hb_array_pointer_append_lazy(&array, &second, &allocator));
  ck_assert_ptr_eq(array, allocated);
  ck_assert_int_eq(hb_array_size(array), 2);
  ck_assert_ptr_eq(hb_array_pointer_get(array, 1), &second);

  hb_array_free(&array);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
  ck_assert_int_eq(stats->allocation_count, stats->deallocation_count);

  hb_allocator_destroy(&allocator);
END

TEST(test_hb_array_set)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_init(&array, sizeof(uint64_t), 4, &allocator);

  for (uint64_t i = 0; i < 3; i++) {
    hb_array_append(&array, &i);
  }

  uint64_t number = 42;
  hb_array_set(&array, 1, &number);

  ck_assert_int_eq(array.size, 3);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 0);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 42);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 2), 2);

  hb_array_deinit(&array);
END

TEST(test_hb_array_pointer_set_null)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_pointer_init(&array, 2, &allocator);

  uint64_t number = 7;
  hb_array_pointer_append(&array, &number);
  hb_array_pointer_set(&array, 0, NULL);

  ck_assert_int_eq(array.size, 1);
  ck_assert_ptr_null(hb_array_pointer_get(&array, 0));

  hb_array_deinit(&array);
END

TEST(test_hb_array_replace_contents)
  hb_allocator_T allocator = hb_allocator_with_tracking();

  hb_array_T array;
  hb_array_init(&array, sizeof(uint64_t), 2, &allocator);

  for (uint64_t i = 1; i <= 2; i++) {
    hb_array_append(&array, &i);
  }

  hb_array_T source;
  hb_array_init(&source, sizeof(uint64_t), 4, &allocator);

  for (uint64_t i = 7; i <= 9; i++) {
    hb_array_append(&source, &i);
  }

  void* source_items = source.items;

  hb_array_replace_contents(&array, &source);

  ck_assert_ptr_eq(array.items, source_items);
  ck_assert_int_eq(array.size, 3);
  ck_assert_int_eq(array.capacity, 4);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 0), 7);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 1), 8);
  ck_assert_int_eq(*(uint64_t *)hb_array_get(&array, 2), 9);

  ck_assert_ptr_null(source.items);
  ck_assert_int_eq(source.size, 0);
  ck_assert_int_eq(source.capacity, 0);

  hb_array_deinit(&source);
  hb_array_deinit(&array);

  hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
  ck_assert_int_eq(stats->allocation_count, stats->deallocation_count);
  ck_assert_int_eq(stats->bytes_allocated, stats->bytes_deallocated);

  hb_allocator_destroy(&allocator);
END

TEST(test_hb_array_pointer_append_and_get)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_pointer_init(&array, 0, &allocator);

  uint64_t first = 1, second = 2, third = 3;

  ck_assert(hb_array_pointer_append(&array, &first));
  ck_assert(hb_array_pointer_append(&array, &second));
  ck_assert(hb_array_pointer_append(&array, &third));

  ck_assert_int_eq(array.size, 3);
  ck_assert_ptr_eq(hb_array_pointer_get(&array, 0), &first);
  ck_assert_ptr_eq(hb_array_pointer_get(&array, 1), &second);
  ck_assert_ptr_eq(hb_array_pointer_get(&array, 2), &third);
  ck_assert_ptr_null(hb_array_pointer_get(&array, 3));
  ck_assert_ptr_null(hb_array_pointer_get(NULL, 0));

  hb_array_deinit(&array);
END

TEST(test_hb_array_null_array)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_pointer_init(&array, 2, &allocator);

  uint64_t number = 7;
  void* popped = NULL;
  ck_assert(hb_array_pointer_append(&array, &number));

  ck_assert(!hb_array_pointer_append(NULL, &number));
  ck_assert(!hb_array_pop(NULL, &popped));
  ck_assert_ptr_null(popped);

  hb_array_replace_contents(&array, NULL);
  hb_array_replace_contents(NULL, &array);

  ck_assert_int_eq(array.size, 1);
  ck_assert_ptr_eq(hb_array_pointer_first(&array), &number);

  hb_array_deinit(&array);
END

TEST(test_hb_array_pointer_first_last)
  hb_array_T array;
  hb_allocator_T allocator;
  hb_allocator_init(&allocator, HB_ALLOCATOR_MALLOC);

  hb_array_pointer_init(&array, 2, &allocator);

  ck_assert_ptr_null(hb_array_pointer_first(&array));
  ck_assert_ptr_null(hb_array_pointer_last(&array));
  ck_assert_ptr_null(hb_array_pointer_first(NULL));
  ck_assert_ptr_null(hb_array_pointer_last(NULL));

  uint64_t first = 1, second = 2;
  hb_array_pointer_append(&array, &first);

  ck_assert_ptr_eq(hb_array_pointer_first(&array), &first);
  ck_assert_ptr_eq(hb_array_pointer_last(&array), &first);

  hb_array_pointer_append(&array, &second);

  ck_assert_ptr_eq(hb_array_pointer_first(&array), &first);
  ck_assert_ptr_eq(hb_array_pointer_last(&array), &second);

  hb_array_deinit(&array);
END

TCase *hb_array_tests(void) {
  TCase *array = tcase_create("Herb Array");

  tcase_add_test(array, test_hb_array_init);
  tcase_add_test(array, test_hb_array_pointer_init);
  tcase_add_test(array, test_hb_array_append);
  tcase_add_test(array, test_hb_array_first_last);
  tcase_add_test(array, test_hb_array_stack_behavior);
  tcase_add_test(array, test_hb_array_remove);
  tcase_add_test(array, test_hb_array_size);
  tcase_add_test(array, test_hb_array_init_returns_bool);
  tcase_add_test(array, test_hb_array_append_returns_bool);
  tcase_add_test(array, test_hb_array_init_zero_capacity);
  tcase_add_test(array, test_hb_array_init_failure_leaves_empty_array);
  tcase_add_test(array, test_hb_array_new_and_free);
  tcase_add_test(array, test_hb_array_pointer_new);
  tcase_add_test(array, test_hb_array_free_null);
  tcase_add_test(array, test_hb_array_append_lazy);
  tcase_add_test(array, test_hb_array_set);
  tcase_add_test(array, test_hb_array_pointer_set_null);
  tcase_add_test(array, test_hb_array_replace_contents);
  tcase_add_test(array, test_hb_array_pointer_append_and_get);
  tcase_add_test(array, test_hb_array_pointer_first_last);
  tcase_add_test(array, test_hb_array_null_array);

  return array;
}
