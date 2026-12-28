#ifndef HERB_ARRAY_H
#define HERB_ARRAY_H

#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

#include "hb_allocator.h"

typedef struct HB_ARRAY_STRUCT {
  hb_allocator_T* allocator;
  uint8_t* items;
  size_t item_size;
  size_t size;
  size_t capacity;
} hb_array_T;

bool hb_array_init(hb_array_T* array, size_t item_size, size_t initial_capacity, hb_allocator_T* allocator);
#define hb_array_pointer_init(array, initial_capacity, allocator)                                                      \
  (hb_array_init(array, sizeof(void*), initial_capacity, allocator))

hb_array_T* hb_array_new(size_t item_size, size_t initial_capacity, hb_allocator_T* allocator);
#define hb_array_pointer_new(initial_capacity, allocator) (hb_array_new(sizeof(void*), initial_capacity, allocator))

void* hb_array_get(const hb_array_T* array, size_t index);
void* hb_array_first(hb_array_T* array);
void* hb_array_last(hb_array_T* array);
size_t hb_array_size(const hb_array_T* array);

bool hb_array_append(hb_array_T* array, void* item);
bool hb_array_append_lazy(hb_array_T** array, size_t item_size, void* item, hb_allocator_T* allocator);
void hb_array_set(hb_array_T* array, size_t index, void* item);
void hb_array_remove(hb_array_T* array, size_t index);
void hb_array_replace_contents(hb_array_T* array, hb_array_T* source);
void hb_array_deinit(hb_array_T* array);
void hb_array_free(hb_array_T** array);

#define hb_array_push(array, item) (hb_array_append(array, item))
bool hb_array_pop(hb_array_T* array, void* item);

void* hb_array_pointer_get(const hb_array_T* array, size_t index);
void* hb_array_pointer_first(const hb_array_T* array);
void* hb_array_pointer_last(const hb_array_T* array);
bool hb_array_pointer_append(hb_array_T* array, void* item);
bool hb_array_pointer_append_lazy(hb_array_T** array, void* item, hb_allocator_T* allocator);
void hb_array_pointer_set(hb_array_T* array, size_t index, void* item);

#endif
