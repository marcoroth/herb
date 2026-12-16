fuzz_output_dir = $(CURDIR)/fuzz/output
fuzz_cc ?= afl-clang-lto
fuzz_herb_sources = $(filter-out src/main.c, $(sources))
fuzz_prism_sources = $(shell find $(prism_path)/src -name '*.c')
fuzz_prism_headers = $(shell find $(prism_path)/include -name '*.h')
fuzz_cflags = -O1 -ggdb3 -std=gnu99 -fno-omit-frame-pointer -fsanitize=fuzzer,address,undefined -fno-sanitize-recover=undefined -fsanitize-ignorelist=fuzz/asan.ignore $(prism_flags) $(FUZZ_FLAGS)
fuzz_prerequisites = $(fuzz_herb_sources) $(fuzz_prism_sources) $(fuzz_prism_headers) $(headers) fuzz/fuzz.c fuzz/asan.ignore
fuzz_targets = lex parse parse_options extract diff
fuzz_uid = $(if $(filter 0,$(shell id -u)),1000,$(shell id -u))
fuzz_templates = src/include/ast/ast_nodes.h

$(fuzz_templates):
	bundle exec rake templates

build/fuzz.%.cmplog: fuzz/%.c $(fuzz_prerequisites) | $(fuzz_templates)
	AFL_LLVM_CMPLOG=1 $(fuzz_cc) $(fuzz_cflags) -o $@ fuzz/$*.c fuzz/fuzz.c $(fuzz_herb_sources) $(fuzz_prism_sources) -lm

build/fuzz.%: fuzz/%.c $(fuzz_prerequisites) | $(fuzz_templates)
	$(fuzz_cc) $(fuzz_cflags) -o $@ fuzz/$*.c fuzz/fuzz.c $(fuzz_herb_sources) $(fuzz_prism_sources) -lm

build/libfuzzer/fuzz.%: fuzz/%.c $(fuzz_prerequisites) | $(fuzz_templates)
	@mkdir -p $(@D)
	$(cc) $(fuzz_cflags) -o $@ fuzz/$*.c fuzz/fuzz.c $(fuzz_herb_sources) $(fuzz_prism_sources) -lm

.PHONY: fuzz-docker-build
fuzz-docker-build: fuzz/docker/Dockerfile
	docker build -t herb/fuzz --build-arg USER_UID=$(fuzz_uid) fuzz/docker/

.PHONY: fuzz-debug
fuzz-debug: fuzz-docker-build
	@mkdir -p $(fuzz_output_dir)
	docker run -it --rm -e HISTFILE=/herb/fuzz/output/.bash_history -v $(CURDIR):/herb -v $(prism_path):/prism:ro -v $(fuzz_output_dir):/fuzz_output herb/fuzz

fuzz-run-%: templates prism fuzz-docker-build
	docker run --rm -v $(CURDIR):/herb -v $(prism_path):/prism:ro herb/fuzz /bin/bash -c "make prism_path=/prism FUZZ_FLAGS=\"$(FUZZ_FLAGS)\" build/fuzz.$* build/fuzz.$*.cmplog"
	@mkdir -p $(fuzz_output_dir)/$*
	docker run -it --rm -v $(CURDIR):/herb -v $(prism_path):/prism:ro -v $(fuzz_output_dir):/fuzz_output herb/fuzz /bin/bash -c "./fuzz/run.sh $* /fuzz_output/$*"

fuzz-local-%: templates
	$(MAKE) build/libfuzzer/fuzz.$*
	@mkdir -p $(fuzz_output_dir)/local/$*/corpus
	./build/libfuzzer/fuzz.$* -dict=fuzz/dict -artifact_prefix=$(fuzz_output_dir)/local/$*/ $(FUZZ_ARGS) $(fuzz_output_dir)/local/$*/corpus examples $(wildcard $(fuzz_output_dir)/seed/$*)

fuzz-check-%: templates
	@test -d "$(HERB_CORPUS)/erb" || { echo "HERB_CORPUS must point to a herb-corpus checkout" >&2; exit 1; }
	$(MAKE) build/libfuzzer/fuzz.$*
	@mkdir -p $(fuzz_output_dir)/check/$*
	./build/libfuzzer/fuzz.$* -runs=0 -artifact_prefix=$(fuzz_output_dir)/check/$*/ $(FUZZ_ARGS) examples $(HERB_CORPUS)/erb

fuzz-seed-%: templates
	@test -d "$(HERB_CORPUS)/erb" || { echo "HERB_CORPUS must point to a herb-corpus checkout" >&2; exit 1; }
	$(MAKE) build/libfuzzer/fuzz.$*
	@mkdir -p $(fuzz_output_dir)/seed/$*
	./build/libfuzzer/fuzz.$* -merge=1 -max_len=8192 $(fuzz_output_dir)/seed/$* examples $(HERB_CORPUS)/erb

.PHONY: fuzz-build
fuzz-build: templates
	$(MAKE) $(addprefix build/libfuzzer/fuzz., $(fuzz_targets))

.PHONY: fuzz-clean
fuzz-clean:
	rm -rf $(fuzz_output_dir) build/fuzz.* build/libfuzzer
