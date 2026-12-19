#include "../include/prism/prism_walk.h"
#include "../include/lib/hb_allocator.h"

#include <prism.h>
#include <stdbool.h>
#include <stddef.h>
#include <string.h>

#define HERB_PRISM_WALK_INLINE_CAPACITY 64

typedef struct {
  const pm_node_t** nodes;
  size_t size;
  size_t capacity;
  bool failed;
  hb_allocator_T allocator;
  const pm_node_t* inline_nodes[HERB_PRISM_WALK_INLINE_CAPACITY];
} prism_walk_stack_T;

static bool prism_walk_stack_push(prism_walk_stack_T* stack, const pm_node_t* node) {
  if (stack->failed) { return false; }

  if (stack->size == stack->capacity) {
    size_t new_capacity = stack->capacity * 2;
    const pm_node_t** nodes = NULL;

    if (stack->nodes == stack->inline_nodes) {
      nodes = hb_allocator_alloc(&stack->allocator, new_capacity * sizeof(const pm_node_t*));
      if (nodes != NULL) { memcpy(nodes, stack->inline_nodes, stack->size * sizeof(const pm_node_t*)); }
    } else {
      nodes = hb_allocator_realloc(
        &stack->allocator,
        stack->nodes,
        stack->capacity * sizeof(const pm_node_t*),
        new_capacity * sizeof(const pm_node_t*)
      );
    }

    if (nodes == NULL) {
      stack->failed = true;
      return false;
    }

    stack->nodes = nodes;
    stack->capacity = new_capacity;
  }

  stack->nodes[stack->size++] = node;

  return true;
}

static pm_visit_result_t prism_walk_collect_child(const pm_node_t* node, void* data) {
  return prism_walk_stack_push((prism_walk_stack_T*) data, node) ? PM_VISIT_SKIP : PM_VISIT_STOP;
}

static bool prism_walk_push_children(prism_walk_stack_T* stack, const pm_node_t* node) {
  size_t first = stack->size;

  pm_visit_child_nodes(node, prism_walk_collect_child, stack);

  if (stack->failed) { return false; }

  for (size_t left = first, right = stack->size; left + 1 < right; left++, right--) {
    const pm_node_t* swap = stack->nodes[left];
    stack->nodes[left] = stack->nodes[right - 1];
    stack->nodes[right - 1] = swap;
  }

  return true;
}

static bool prism_walk(const pm_node_t* root, bool include_root, pm_visit_callback_t visitor, void* data) {
  if (root == NULL) { return true; }

  prism_walk_stack_T stack;
  stack.nodes = stack.inline_nodes;
  stack.size = 0;
  stack.capacity = HERB_PRISM_WALK_INLINE_CAPACITY;
  stack.failed = false;
  stack.allocator = hb_allocator_with_malloc();

  bool completed = include_root ? prism_walk_stack_push(&stack, root) : prism_walk_push_children(&stack, root);

  while (completed && stack.size > 0) {
    const pm_node_t* node = stack.nodes[--stack.size];
    pm_visit_result_t result = visitor(node, data);

    if (result == PM_VISIT_STOP) {
      completed = false;
    } else if (result == PM_VISIT_DESCEND) {
      completed = prism_walk_push_children(&stack, node);
    }
  }

  if (stack.nodes != stack.inline_nodes) { hb_allocator_dealloc(&stack.allocator, stack.nodes); }

  return completed;
}

bool herb_prism_walk(const pm_node_t* root, pm_visit_callback_t visitor, void* data) {
  return prism_walk(root, true, visitor, data);
}

bool herb_prism_walk_children(const pm_node_t* root, pm_visit_callback_t visitor, void* data) {
  return prism_walk(root, false, visitor, data);
}
