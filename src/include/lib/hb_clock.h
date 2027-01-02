#ifndef HERB_CLOCK_H
#define HERB_CLOCK_H

#include <stdint.h>

uint64_t hb_monotonic_ms(void);

void hb_clock_set_source(uint64_t (*source)(void));

#endif
