#include "../include/util/string_distance.h"
#include "../include/lib/hb_string.h"

#include <stddef.h>
#include <stdint.h>

#define MAX_COMPARED_LENGTH 32
#define MIN_SUGGESTED_LENGTH 4

static char lowercase(char character) {
  return character >= 'A' && character <= 'Z' ? (char) (character + ('a' - 'A')) : character;
}

static size_t minimum(size_t first, size_t second) {
  return first < second ? first : second;
}

size_t string_distance(hb_string_T first, hb_string_T second) {
  if (first.length > MAX_COMPARED_LENGTH || second.length > MAX_COMPARED_LENGTH) { return SIZE_MAX; }

  size_t distances[MAX_COMPARED_LENGTH + 1][MAX_COMPARED_LENGTH + 1];

  for (size_t row = 0; row <= first.length; row++) {
    distances[row][0] = row;
  }

  for (size_t column = 0; column <= second.length; column++) {
    distances[0][column] = column;
  }

  for (size_t row = 1; row <= first.length; row++) {
    for (size_t column = 1; column <= second.length; column++) {
      char first_character = lowercase(first.data[row - 1]);
      char second_character = lowercase(second.data[column - 1]);
      size_t substitution = distances[row - 1][column - 1] + (first_character == second_character ? 0 : 1);
      size_t insertion_or_deletion = minimum(distances[row - 1][column], distances[row][column - 1]) + 1;

      distances[row][column] = minimum(substitution, insertion_or_deletion);

      if (row > 1 && column > 1 && first_character == lowercase(second.data[column - 2])
          && lowercase(first.data[row - 2]) == second_character) {
        distances[row][column] = minimum(distances[row][column], distances[row - 2][column - 2] + 1);
      }
    }
  }

  return distances[first.length][second.length];
}

closest_match_T closest_match_init(hb_string_T target) {
  size_t allowed = target.length < MIN_SUGGESTED_LENGTH ? 0 : target.length / 3;

  return (closest_match_T) { .target = target, .match = HB_STRING_NULL, .distance = allowed + 1 };
}

void closest_match_consider(closest_match_T* closest, hb_string_T candidate) {
  if (hb_string_is_empty(candidate)) { return; }

  size_t distance = string_distance(closest->target, candidate);

  if (distance >= closest->distance) { return; }

  closest->match = candidate;
  closest->distance = distance;
}
