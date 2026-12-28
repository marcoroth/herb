#include "include/test.h"
#include "../../src/include/util/io.h"
#include "../../src/include/lib/hb_allocator.h"

// Create a temporary file for testing
void create_test_file(const char* filename, const char* content) {
  FILE* fp = fopen(filename, "w");

  ck_assert_ptr_nonnull(fp);  // Ensure file opened successfully

  fputs(content, fp);
  fclose(fp);
}

TEST(test_herb_read_file_nonexistent_returns_null)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  ck_assert_ptr_null(herb_read_file("non_existent_file.txt", &allocator));
END

TEST(test_herb_read_file_directory_returns_null)
  hb_allocator_T allocator = hb_allocator_with_malloc();

  ck_assert_ptr_null(herb_read_file(".", &allocator));
END

// Test reading from a file
TEST(test_herb_read_file)
  const char* filename = "test_herb_read_file.txt";
  const char* file_content = "Hello, World!\nThis is a test file.\n";

  create_test_file(filename, file_content);

  hb_allocator_T allocator = hb_allocator_with_malloc();
  char* result = herb_read_file(filename, &allocator);

  ck_assert_ptr_nonnull(result);
  ck_assert_str_eq(result, file_content);

  hb_allocator_dealloc(&allocator, result);
  remove(filename);
END

TCase* io_tests(void) {
  TCase* io = tcase_create("IO");

  tcase_add_test(io, test_herb_read_file);
  tcase_add_test(io, test_herb_read_file_nonexistent_returns_null);
  tcase_add_test(io, test_herb_read_file_directory_returns_null);

  return io;
}
