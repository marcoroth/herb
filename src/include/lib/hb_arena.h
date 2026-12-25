#ifndef HERB_ARENA_H
#define HERB_ARENA_H

#include <stdbool.h>
#include <stddef.h>

typedef struct HB_ARENA_PAGE_STRUCT hb_arena_page_T;

struct HB_ARENA_PAGE_STRUCT {
  hb_arena_page_T* next;
  size_t capacity;
  size_t position;
  char memory[];
};

typedef void (*hb_arena_failure_handler_T)(void* data);

typedef struct HB_ARENA_CLEANUP_STRUCT {
  void (*run)(void* data);
  void* data;
  struct HB_ARENA_CLEANUP_STRUCT* next;
  struct HB_ARENA_CLEANUP_STRUCT** link;
} hb_arena_cleanup_T;

typedef struct HB_ARENA_STRUCT {
  hb_arena_page_T* head;
  hb_arena_page_T* tail;
  size_t default_page_size;
  size_t allocation_count;
  hb_arena_failure_handler_T failure_handler;
  void* failure_data;
  hb_arena_cleanup_T* cleanups;
} hb_arena_T;

#define hb_arena_for_each_page(arena) for (hb_arena_page_T* page = (arena)->head; page != NULL; page = page->next)

#define hb_arena_for_each_page_const(arena)                                                                            \
  for (const hb_arena_page_T* page = (arena)->head; page != NULL; page = page->next)

bool hb_arena_init(hb_arena_T* allocator, size_t initial_size);
void* hb_arena_alloc(hb_arena_T* allocator, size_t size);
size_t hb_arena_position(hb_arena_T* allocator);
size_t hb_arena_capacity(hb_arena_T* allocator);
void hb_arena_reset(hb_arena_T* allocator);
void hb_arena_reset_to(hb_arena_T* allocator, size_t target_position);
void hb_arena_free(hb_arena_T* allocator);

void hb_arena_cleanup_register(hb_arena_T* allocator, hb_arena_cleanup_T* cleanup, void (*run)(void* data), void* data);
void hb_arena_cleanup_cancel(hb_arena_cleanup_T* cleanup);

#endif
