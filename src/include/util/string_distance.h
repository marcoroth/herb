#ifndef HERB_STRING_DISTANCE_H
#define HERB_STRING_DISTANCE_H

#include "../lib/hb_string.h"

#include <stddef.h>

typedef struct {
  hb_string_T target;
  hb_string_T match;
  size_t distance;
} closest_match_T;

closest_match_T closest_match_init(hb_string_T target);
void closest_match_consider(closest_match_T* closest, hb_string_T candidate);

size_t string_distance(hb_string_T first, hb_string_T second);

#endif
