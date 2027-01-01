exec = herb
test_exec = run_herb_tests

sources = $(shell find src -name '*.c')
headers = $(shell find src -name '*.h')
objects = $(sources:%.c=$(obj_dir)/%.o)

extension_sources = $(wildcard ext/**/*.c)
extension_headers = $(wildcard ext/**/*.h)
extension_objects = $(extension_sources:.o)

prism_objects = $(filter-out src/main.c, $(sources))

project_files = $(sources) $(headers)
extension_files = $(extension_sources) $(extension_headers)
nodejs_extension_files = $(wildcard node/**/*.cpp) $(wildcard node/**/*.h) $(wildcard node/**/*.hpp)
project_and_extension_files = $(project_files) $(extension_files) $(nodejs_extension_files)

test_sources = $(wildcard test/**/*.c)
test_objects = $(test_sources:%.c=$(obj_dir)/%.o)
non_main_objects = $(filter-out $(obj_dir)/src/main.o, $(objects))

sanitize_exec = $(build_dir)/run_herb_tests_sanitize
sanitize_obj_dir = $(build_dir)/obj-sanitize
sanitize_objects = $(patsubst %.c,$(sanitize_obj_dir)/%.o,$(filter-out src/main.c, $(sources)) $(test_sources))
sanitize_flags = -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer

bench_allocs_exec = bench_allocs
bench_allocs_source = bench/bench_allocs.c

soext ?= $(shell ruby -e 'puts RbConfig::CONFIG["DLEXT"]')
lib_name = $(build_dir)/lib$(exec).$(soext)
static_lib_name = $(build_dir)/lib$(exec).a
ruby_extension = ext/herb/$(lib_name)

build_dir = build
obj_dir = $(build_dir)/obj
$(shell mkdir -p $(build_dir))

os := $(shell uname -s)

prism_path = $(shell bundle show prism)
prism_include = $(prism_path)/include
prism_build = $(prism_path)/build

prism_flags = -I$(prism_include)
prism_static_lib = $(prism_build)/libprism.a
prism_vendor_stamp = vendor/prism/.vendored-from
prism_vendor_key = $(prism_path) $(shell cksum < lib/herb/bootstrap.rb)
prism_ldflags = $(prism_static_lib)

# Enable strict warnings
warning_flags = -Wall -Wextra -Werror -pedantic -Wmissing-prototypes

# Debug build (no optimizations, debug symbols)
debug_flags = -g -O0 -Wno-unused-parameter

# Production build (optimized)
production_flags = $(warning_flags) -O3 -march=native -flto

# Shared library flags (only for `.so`/`.dylib`/`.bundle`)
shared_library_flags = -fPIC

# Default build mode (change this as needed)
flags = $(warning_flags) $(debug_flags) $(prism_flags) -std=gnu99

# Separate test compilation flags
test_flags = $(debug_flags) $(prism_flags) -std=gnu99

# Shared library build (if needed)
shared_flags = $(production_flags) $(shared_library_flags) $(prism_flags)

ifeq ($(os),Linux)
  test_cflags = $(test_flags) -I/usr/include/check
  test_ldflags = -L/usr/lib/x86_64-linux-gnu -lcheck -lm -lsubunit $(prism_ldflags)
  cc = clang-23
  clang_format = clang-format-23
  clang_tidy = clang-tidy-23
endif

ifeq ($(os),Darwin)
  llvm_version := 23
  llvm_prefix ?= $(shell brew --prefix llvm@$(llvm_version))
  check_prefix ?= $(shell brew --prefix check)

  cc ?= $(llvm_prefix)/bin/clang
  clang_format ?= $(llvm_prefix)/bin/clang-format
  clang_tidy ?= $(llvm_prefix)/bin/clang-tidy

  test_cflags = $(test_flags) -I$(check_prefix)/include
  test_ldflags = -L$(check_prefix)/lib -lcheck -lm $(prism_ldflags)
endif

.PHONY: all
all: native wasm

.PHONY: native
native: templates prism $(exec) $(lib_name) $(static_lib_name) test clangd_config

$(exec): $(objects)
	$(cc) $(objects) $(flags) $(ldflags) $(prism_ldflags) -o $(exec)

$(lib_name): $(objects)
	$(cc) -shared $(objects) $(shared_flags) $(ldflags) $(prism_ldflags) -o $(lib_name)
	# cp $(lib_name) $(ruby_extension)

$(static_lib_name): $(objects)
	ar rcs $(static_lib_name) $(objects)

# Objects live outside src/ and test/ so they cannot shadow the flat object names
# ext/herb/extconf.rb resolves through $VPATH; the find clears ones older builds left
$(obj_dir):
	@mkdir -p $(obj_dir)
	@find src test -name '*.o' -delete

$(obj_dir)/src/%.o: src/%.c templates | $(obj_dir)
	@mkdir -p $(dir $@)
	$(cc) -c $(flags) -fPIC $< -o $@

$(obj_dir)/test/%.o: test/%.c templates prism | $(obj_dir)
	@mkdir -p $(dir $@)
	$(cc) -c $(test_cflags) $(test_flags) $(prism_flags) $< -o $@

.PHONY: test
test: $(test_objects) $(non_main_objects)
	$(cc) $(test_objects) $(non_main_objects) $(test_cflags) $(test_ldflags) -o $(test_exec)

$(sanitize_obj_dir)/%.o: %.c templates prism
	@mkdir -p $(dir $@)
	$(cc) -c $(test_cflags) $(sanitize_flags) $< -o $@

.PHONY: test_sanitize
test_sanitize: $(sanitize_objects)
	$(cc) $(sanitize_objects) $(test_cflags) $(sanitize_flags) $(test_ldflags) -o $(sanitize_exec)
	CK_FORK=no ASAN_OPTIONS=detect_leaks=1 ./$(sanitize_exec)

.PHONY: bench_allocs
bench_allocs: $(non_main_objects)
	$(cc) $(bench_allocs_source) $(non_main_objects) $(flags) $(prism_ldflags) -o $(bench_allocs_exec)
	./$(bench_allocs_exec)

.PHONY: clean
clean:
	rm -f $(exec) $(test_exec) $(sanitize_exec) $(bench_allocs_exec) $(lib_name) $(shared_lib_name) $(ruby_extension)
	rm -rf $(obj_dir) $(sanitize_obj_dir) $(extension_objects) lib/herb/*.bundle tmp
	find src test -name '*.o' -delete
	rm -rf $(prism_path)
	rake prism:clean

.PHONY: bundle_install
bundle_install:
	bundle install

.PHONY: templates
templates: bundle_install
	bundle exec rake templates

.PHONY: prism
prism: bundle_install
	$(MAKE) $(prism_static_lib)
	@if [ "$$(cat $(prism_vendor_stamp) 2>/dev/null)" != "$(prism_vendor_key)" ]; then \
		rake prism:vendor && echo "$(prism_vendor_key)" > $(prism_vendor_stamp); \
	fi

$(prism_static_lib):
	cd $(prism_path) && ruby templates/template.rb && make static && cd -

.PHONY: format
format:
	$(clang_format) -i $(project_and_extension_files)

.PHONY: lint
lint:
	$(clang_format) --dry-run --Werror $(project_and_extension_files)

.PHONY: tidy
tidy:
	$(clang_tidy) $(project_files) -- $(flags)

.PHONY: clangd_config
clangd_config:
	@echo "$(flags) $(test_cflags)" | tr ' ' '\n' | sort -u > compile_flags.txt

.PHONY: wasm
wasm:
	cd wasm && make

-include fuzz/fuzz.mk
