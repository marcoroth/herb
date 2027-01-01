#include "../include/lib/hb_array.h"

#include <assert.h>
#include <stdbool.h>
#include <string.h>

bool hb_array_init(hb_array_T* array, size_t item_size, size_t initial_capacity, hb_allocator_T* allocator) {
  array->allocator = allocator;
  array->item_size = item_size;
  array->capacity = initial_capacity;
  array->size = 0;

  if (initial_capacity == 0) {
    array->items = NULL;
    return true;
  }

  array->items = hb_allocator_alloc(array->allocator, array->capacity * array->item_size);

  if (!array->items) {
    array->capacity = 0;
    return false;
  }

  return true;
}

hb_array_T* hb_array_new(size_t item_size, size_t initial_capacity, hb_allocator_T* allocator) {
  hb_array_T* array = hb_allocator_alloc(allocator, sizeof(hb_array_T));

  if (!array) { return NULL; }

  if (!hb_array_init(array, item_size, initial_capacity, allocator)) {
    hb_allocator_dealloc(allocator, array);
    return NULL;
  }

  return array;
}

bool hb_array_append(hb_array_T* array, void* item) {
  if (array->size + 1 > array->capacity) {
    size_t new_capacity = array->capacity == 0 ? 1 : array->capacity * 2;
    void* new_buffer = hb_allocator_realloc(
      array->allocator,
      array->items,
      array->capacity * array->item_size,
      new_capacity * array->item_size
    );

    if (!new_buffer) { return false; }

    array->items = new_buffer;
    array->capacity = new_capacity;
  }

  memcpy(array->items + (array->size * array->item_size), item, array->item_size);
  array->size += 1;

  return true;
}

bool hb_array_append_lazy(hb_array_T** array, size_t item_size, void* item, hb_allocator_T* allocator) {
  if (*array == NULL) {
    *array = hb_array_new(item_size, 8, allocator);

    if (!*array) { return false; }
  }

  assert((*array)->item_size == item_size);

  return hb_array_append(*array, item);
}

static inline uint8_t* hb_array_memory_position(const hb_array_T* array, size_t index) {
  return array->items + (array->item_size * index);
}

void hb_array_set(hb_array_T* array, size_t index, void* item) {
  assert(index < array->size);

  memcpy(hb_array_memory_position(array, index), item, array->item_size);
}

void hb_array_remove(hb_array_T* array, size_t index) {
  assert(index < array->size);

  if (array->size - 1 > index) {
    size_t elements_to_shift = (array->size - 1) - index;
    size_t bytes_to_shift = array->item_size * elements_to_shift;

    memmove(hb_array_memory_position(array, index), hb_array_memory_position(array, index + 1), bytes_to_shift);
  }

  array->size -= 1;
}

void hb_array_replace_contents(hb_array_T* array, hb_array_T* source) {
  if (!array || !source) { return; }

  assert(array->item_size == source->item_size);

  hb_allocator_dealloc(array->allocator, array->items);

  array->items = source->items;
  array->size = source->size;
  array->capacity = source->capacity;

  source->items = NULL;
  source->size = 0;
  source->capacity = 0;
}

void* hb_array_get(const hb_array_T* array, size_t index) {
  assert(index < array->size);

  return hb_array_memory_position(array, index);
}

void* hb_array_first(hb_array_T* array) {
  if (array->size == 0) { return NULL; }

  return hb_array_get(array, 0);
}

void* hb_array_last(hb_array_T* array) {
  if (array->size == 0) { return NULL; }
  return hb_array_get(array, array->size - 1);
}

bool hb_array_pop(hb_array_T* array, void* item) {
  if (!array || array->size == 0) { return false; }

  memcpy(item, hb_array_last(array), array->item_size);
  array->size -= 1;

  return true;
}

void hb_array_deinit(hb_array_T* array) {
  array->item_size = 0;
  array->capacity = 0;
  array->size = 0;
  hb_allocator_dealloc(array->allocator, array->items);
  array->items = NULL;
}

void hb_array_free(hb_array_T** array) {
  if (!array || !*array) { return; }

  hb_allocator_T* allocator = (*array)->allocator;

  hb_array_deinit(*array);
  hb_allocator_dealloc(allocator, *array);

  *array = NULL;
}

size_t hb_array_size(const hb_array_T* array) {
  if (array == NULL) { return 0; }

  return array->size;
}

void* hb_array_pointer_get(const hb_array_T* array, size_t index) {
  if (!array || index >= array->size) { return NULL; }

  assert(array->item_size == sizeof(void*));

  return *(void**) hb_array_memory_position(array, index);
}

void* hb_array_pointer_first(const hb_array_T* array) {
  return hb_array_pointer_get(array, 0);
}

void* hb_array_pointer_last(const hb_array_T* array) {
  if (!array || array->size == 0) { return NULL; }

  return hb_array_pointer_get(array, array->size - 1);
}

bool hb_array_pointer_append(hb_array_T* array, void* item) {
  assert(array != NULL);

  if (!array) { return false; }

  assert(array->item_size == sizeof(void*));

  return hb_array_append(array, &item);
}

bool hb_array_pointer_append_lazy(hb_array_T** array, void* item, hb_allocator_T* allocator) {
  return hb_array_append_lazy(array, sizeof(void*), &item, allocator);
}

void hb_array_pointer_set(hb_array_T* array, size_t index, void* item) {
  assert(array->item_size == sizeof(void*));

  hb_array_set(array, index, &item);
}
