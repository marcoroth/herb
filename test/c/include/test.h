#ifndef TEST_H
#define TEST_H

#include <check.h>

#define TEST(name) START_TEST(name) {
#define END } END_TEST

#if defined(__SANITIZE_ADDRESS__)
#  define TEST_ADDRESS_SANITIZER 1
#elif defined(__has_feature)
#  if __has_feature(address_sanitizer)
#    define TEST_ADDRESS_SANITIZER 1
#  endif
#endif

#ifdef TEST_ADDRESS_SANITIZER
#  define TEST_SMALL_STACK_SIZE (4 * 1024 * 1024)
#else
#  define TEST_SMALL_STACK_SIZE (512 * 1024)
#endif

#endif
