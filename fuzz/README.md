# Fuzzing

Herb fuzzes the entry points of its C library with [AFL++](https://aflplus.plus) and libFuzzer. The setup follows the one in [Prism](https://github.com/ruby/prism/blob/main/docs/fuzzing.md), and everything related to it lives in this directory.

```
fuzz
├── asan.ignore           functions AddressSanitizer skips
├── dict                  AFL++ and libFuzzer dictionary of ERB and HTML tokens
├── docker
│   └── Dockerfile        container with the AFL++ toolchain and debug utilities
├── fuzz.c                shared libFuzzer entry point
├── fuzz.mk               make targets, included from the top-level Makefile
├── lex.c                 herb_lex, then prints the tokens
├── parse.c               herb_parse with the default options
├── parse_options.c       herb_parse with options taken from the first two input bytes, then pretty prints the AST
├── extract.c             Ruby and HTML extraction
├── diff.c                herb_diff between the two halves of the input
├── run.sh                starts an AFL++ run inside the container
└── tools
    ├── backtrace.sh      generates backtrace files for a crash directory
    ├── minimize.sh       generates minimized crash or hang files
    ├── oss_fuzz.sh       opens or closes a GitHub issue for the OSS-Fuzz build
    └── report.sh         opens or updates a GitHub issue for a failed CI run
```

## Targets

`fuzz.c` copies the input into a NUL-terminated buffer and passes it to the `harness()` function of the target it is linked with. Every harness parses with the malloc allocator. The arena turns every free into a no-op, so AddressSanitizer could not see use-after-free or invalid free bugs in tokens and AST nodes behind it. The parser timeout is disabled so that the same input always takes the same path. Every target uses the templates in `examples/` as its seed corpus. The fuzzers are built with AddressSanitizer and UndefinedBehaviorSanitizer, and undefined behavior stops the run like a crash does.

`parse_options` reads the first two bytes of the input as a bit set of parser options and parses the rest. Each bit toggles one of `action_view_helpers`, `analyze`, `dot_notation_tags`, `herb_directives`, `html`, `iteration_nodes`, `prism_nodes`, `prism_nodes_deep`, `prism_program`, `render_nodes`, `strict`, `strict_locals`, `track_locations`, `track_whitespace` and `transform_conditionals`. The last bit enables the custom ERB openers `graphql` and `sql`. Several code paths only run when options are combined, which is why this target exists next to `parse`. It also pretty prints the parsed document, so the printer sees every node and error type the options can produce. The OSS-Fuzz build compiles a fixed list of targets, so new code paths go into an existing target and not a new one.

A template that starts with `<` leaves `analyze` and `action_view_helpers` off in `parse_options`, so the Action View helpers, `herb:` directives, render calls and iteration nodes are only reached once a mutation flips those bits. The `examples/fuzz_*.erb` seeds start with `{{`, which turns on `action_view_helpers`, `analyze`, `herb_directives`, `html`, `iteration_nodes`, `prism_nodes`, `prism_program`, `render_nodes`, `strict_locals`, `track_locations`, `track_whitespace` and `transform_conditionals`. The other targets read the two characters as text. A new seed for `parse_options` needs a prefix like this one, or it only adds coverage with the options its first two characters happen to set.

`diff` parses the first and second half of the input and diffs the two documents. An odd input length also turns on `track_whitespace_changes`.

The fuzzers compile Prism's sources together with Herb's, so Prism is instrumented too and bugs at the boundary where Herb hands Ruby code to Prism are caught.

## Usage

A run with AFL++ inside Docker uses the cmplog build and the dictionary.

```bash
make fuzz-run-parse
```

The other targets are `fuzz-run-lex`, `fuzz-run-parse_options`, `fuzz-run-extract` and `fuzz-run-diff`. To end a fuzzing job, interrupt it with CTRL+C. Findings are written to `fuzz/output/<target>/main`, and running the same target again resumes that session. The AFL++ run does not check for leaks. AFL++ turns LeakSanitizer off by default, and its persistent mode would only check at exit and not after each input.

To enter a container with the fuzzing toolchain, run the following.

```bash
make fuzz-debug
```

A run with libFuzzer needs no container and works on macOS with the Homebrew LLVM that the rest of the build uses. Extra libFuzzer flags go in `FUZZ_ARGS`.

```bash
make fuzz-local-parse_options FUZZ_ARGS="-max_total_time=300"
```

It builds the binary into `build/libfuzzer/`, writes crashing inputs to `fuzz/output/local/<target>/` and keeps the corpus it grows in `fuzz/output/local/<target>/corpus`. `make fuzz-build` builds all five libFuzzer binaries without running them. On Linux, libFuzzer runs LeakSanitizer after an input when its allocations and frees do not balance, so a leak in an input that also frees an earlier allocation can go unnoticed. LeakSanitizer does not run on macOS on Apple silicon, so leaks are not reported there.

## Seeding from herb-corpus

The seed corpus in `examples/` is small. [herb-corpus](https://github.com/marcoroth/herb-corpus) has about 44,000 templates from real applications, which is too many to use as seeds directly. `fuzz-seed-<target>` merges it into the inputs that add coverage for one target, cut to 8 KB, and writes them to `fuzz/output/seed/<target>`. `fuzz-local-<target>` uses that directory as an extra seed when it exists.

```bash
make fuzz-seed-parse HERB_CORPUS=../herb-corpus
```

The merge takes about two minutes and keeps around 4,000 files.

## Continuous fuzzing

The `Fuzz` workflow first runs every herb-corpus template through each target with `fuzz-check-<target>`, then seeds the target from herb-corpus and fuzzes it with libFuzzer for ten minutes. The check runs each file in full and stops at the first crash. It is needed because the merge in `fuzz-seed-<target>` skips inputs that crash and still succeeds. It runs every night, on pushes to `main` and on demand, where the duration can be changed. Because it runs on Linux, it also reports leaks. When the check or the fuzzer finds a crash, leak or timeout, the job fails and uploads the input as an artifact. On `main`, `tools/report.sh` then opens an issue labeled `fuzz` for the target with the sanitizer report, or comments on the open one, so a crash that keeps happening does not open a new issue every night.

Herb is also fuzzed by [OSS-Fuzz](https://github.com/google/oss-fuzz/tree/master/projects/herb), which builds the project once a day from `main`. ClusterFuzz only fuzzes the last build that passed, so while the build fails, changes on `main` are not fuzzed and nothing reports it. The `OSS-Fuzz` workflow runs every morning after those builds and reads the latest one from the [build status](https://oss-fuzz-build-logs.storage.googleapis.com/index.html#herb). When it failed, `tools/oss_fuzz.sh` opens an issue labeled `fuzz` with the end of the build log, or comments on the open one once per build. When a build passes again, it closes the issue.

### OSS-Fuzz links

The pages marked with a login only open for the Google accounts listed in `project.yaml`. Dated reports use the day of the build in the form `YYYYMMDD`.

| Page | Link |
|---|---|
| Project configuration (`project.yaml`, `Dockerfile`, `build.sh`) | [google/oss-fuzz/projects/herb](https://github.com/google/oss-fuzz/tree/master/projects/herb) |
| Daily build status | [Build status](https://oss-fuzz-build-logs.storage.googleapis.com/index.html#herb) |
| Build history as JSON | [Builds](https://oss-fuzz-build-logs.storage.googleapis.com/status.json), [coverage builds](https://oss-fuzz-build-logs.storage.googleapis.com/status-coverage.json), [introspector builds](https://oss-fuzz-build-logs.storage.googleapis.com/status-introspector.json) |
| Build log | `https://oss-fuzz-build-logs.storage.googleapis.com/log-<build_id>.txt`, with the build ID from the JSON |
| Crashes and testcases (login) | [ClusterFuzz testcases](https://oss-fuzz.com/testcases?project=herb) |
| Fuzzer statistics (login) | [ClusterFuzz fuzzer stats](https://oss-fuzz.com/fuzzer-stats) |
| Coverage report | `https://storage.googleapis.com/oss-fuzz-coverage/herb/reports/YYYYMMDD/linux/index.html`, the latest one is linked from [`herb.json`](https://storage.googleapis.com/oss-fuzz-coverage/latest_report_info/herb.json) |
| Fuzz Introspector | [Project profile](https://introspector.oss-fuzz.com/project-profile?project=herb), the full report is at `https://storage.googleapis.com/oss-fuzz-introspector/herb/inspector-report/YYYYMMDD/fuzz_report.html` |
| Bug reports and build failure issues | [OSS-Fuzz issue tracker](https://issues.oss-fuzz.com/issues?q=herb) |
| Documentation | [OSS-Fuzz docs](https://google.github.io/oss-fuzz/), with a guide to [reproducing crashes](https://google.github.io/oss-fuzz/advanced-topics/reproducing/) |

## Out-of-bounds reads

Prism's encoding functions can read outside of their input. Like Prism, `asan.ignore` disables AddressSanitizer for them. Extra compiler flags go in the `FUZZ_FLAGS` environment variable, for example to turn off read instrumentation everywhere.

```bash
FUZZ_FLAGS="-mllvm -asan-instrument-reads=false" make fuzz-run-parse
```

The build does not track `FUZZ_FLAGS`, so delete the binaries with `rm -rf build/fuzz.* build/libfuzzer` after changing it. `make fuzz-clean` also deletes `fuzz/output`, including earlier findings.

## Triaging crashes and hangs

Short inputs make crashes and hangs easier to triage. Inside the container, an entire crash or hang directory can be minimized with `minimize.sh`. It can take a long time, and writes a minimized copy of each input next to it with a `.min` extension.

```bash
./fuzz/tools/minimize.sh /fuzz_output/parse/main/crashes
```

Backtraces for crashes (not hangs) can be generated for a whole directory with `backtrace.sh`. It writes one `.bt` file per input.

```bash
./fuzz/tools/backtrace.sh /fuzz_output/parse/main/crashes
```

With libFuzzer, a single crash is minimized with `-minimize_crash=1`. Point `ASAN_SYMBOLIZER_PATH` at `llvm-symbolizer` to get file and line numbers in the report.

```bash
./build/libfuzzer/fuzz.parse_options -minimize_crash=1 -max_total_time=60 fuzz/output/local/parse_options/crash-<hash>
```

libFuzzer keeps any crash while minimizing, so the minimized input can end up on a different bug than the one it started from. Check the report of the minimized input before filing it.

Once a crash is fixed, add its input as a regression test so it stays fixed.
