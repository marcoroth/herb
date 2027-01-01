#include "../include/lib/hb_clock.h"

#include <stddef.h>
#include <time.h>

static uint64_t (*hb_clock_source)(void) = NULL;

void hb_clock_set_source(uint64_t (*source)(void)) {
  hb_clock_source = source;
}

uint64_t hb_monotonic_ms(void) {
  if (hb_clock_source != NULL) { return hb_clock_source(); }

  struct timespec now;

  clock_gettime(CLOCK_MONOTONIC, &now);

  return (uint64_t) now.tv_sec * 1000 + (uint64_t) now.tv_nsec / 1000000;
}
