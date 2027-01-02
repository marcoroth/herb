#include <ruby.h>
#include <ruby/thread.h>

#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_arena_debug.h"
#include "../../src/include/lib/hb_array.h"
#include "../../src/include/util/source_length.h"
#include "../../src/include/validate/attributes.h"

#include "error_helpers.h"
#include "extension.h"
#include "extension_helpers.h"
#include "nodes.h"
#include "parser_options_helpers.h"
#include "warning_helpers.h"

VALUE mHerb;
VALUE cPosition;
VALUE cLocation;
VALUE cRange;
VALUE cToken;
VALUE cResult;
VALUE cLexResult;
VALUE cParseResult;
VALUE cParserOptions;

typedef struct {
  AST_DOCUMENT_NODE_T* root;
  const char* input;
  VALUE source;
  const parser_options_T* parser_options;
  bool print_arena_stats;
  hb_allocator_T allocator;
} parse_arguments_T;

typedef struct {
  hb_array_T* tokens;
  VALUE source;
  hb_allocator_T allocator;
} lex_arguments_T;

typedef struct {
  char* buffer_value;
  hb_allocator_T allocator;
} buffer_arguments_T;

static void* parse_without_gvl(void* argument) {
  parse_arguments_T* arguments = (parse_arguments_T*) argument;

  arguments->root = herb_parse(arguments->input, arguments->parser_options, &arguments->allocator);

  return NULL;
}

static VALUE parse_body(VALUE argument) {
  parse_arguments_T* arguments = (parse_arguments_T*) argument;

  rb_thread_call_without_gvl(parse_without_gvl, (void*) argument, NULL, NULL);

  if (arguments->print_arena_stats) { hb_arena_print_stats((hb_arena_T*) arguments->allocator.context); }

  return create_parse_result(arguments->root, arguments->source, arguments->parser_options);
}

static VALUE parse_cleanup(VALUE argument) {
  parse_arguments_T* arguments = (parse_arguments_T*) argument;

  if (arguments->root != NULL) { ast_node_free((AST_NODE_T*) arguments->root, &arguments->allocator); }

  hb_allocator_destroy(&arguments->allocator);

  return Qnil;
}

static VALUE lex_convert_body(VALUE argument) {
  lex_arguments_T* arguments = (lex_arguments_T*) argument;

  return create_lex_result(arguments->tokens, arguments->source);
}

static VALUE lex_cleanup(VALUE argument) {
  lex_arguments_T* arguments = (lex_arguments_T*) argument;

  if (arguments->tokens != NULL) { herb_free_tokens(&arguments->tokens, &arguments->allocator); }

  hb_allocator_destroy(&arguments->allocator);

  return Qnil;
}

static VALUE buffer_to_string_body(VALUE argument) {
  buffer_arguments_T* arguments = (buffer_arguments_T*) argument;

  return rb_utf8_str_new_cstr(arguments->buffer_value);
}

NORETURN(static void raise_source_too_large(size_t length));

static void raise_source_too_large(size_t length) {
  rb_raise(
    rb_eArgError,
    "Source is %zu bytes, but Herb can extract at most %zu bytes.",
    length,
    HERB_MAX_SOURCE_LENGTH
  );
}

static VALUE buffer_cleanup(VALUE argument) {
  buffer_arguments_T* arguments = (buffer_arguments_T*) argument;

  hb_allocator_dealloc(&arguments->allocator, arguments->buffer_value);
  hb_allocator_destroy(&arguments->allocator);

  return Qnil;
}

#define HERB_MAX_ERB_OPENERS 64

static size_t read_erb_openers(VALUE options, hb_string_T* buffer) {
  VALUE erb_openers = rb_hash_lookup(options, rb_utf8_str_new_cstr("erb_openers"));
  if (NIL_P(erb_openers)) { erb_openers = rb_hash_lookup(options, ID2SYM(rb_intern("erb_openers"))); }
  if (NIL_P(erb_openers)) { return SIZE_MAX; }

  Check_Type(erb_openers, T_ARRAY);

  long length = RARRAY_LEN(erb_openers);

  if (length > HERB_MAX_ERB_OPENERS) {
    rb_raise(rb_eArgError, "erb_openers accepts at most %d entries", HERB_MAX_ERB_OPENERS);
  }

  for (long index = 0; index < length; index++) {
    VALUE opener = rb_ary_entry(erb_openers, index);

    Check_Type(opener, T_STRING);

    if (RSTRING_LEN(opener) == 0) { rb_raise(rb_eArgError, "erb_openers entries must not be empty"); }

    buffer[index] = hb_string_from_data(RSTRING_PTR(opener), (size_t) RSTRING_LEN(opener));
  }

  return (size_t) length;
}

static VALUE Herb_lex(int argc, VALUE* argv, VALUE self) {
  VALUE source, options;
  rb_scan_args(argc, argv, "1:", &source, &options);

  char* string = (char*) check_string(source);
  bool print_arena_stats = false;

  parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_string_T opener_buffer[HERB_MAX_ERB_OPENERS];

  if (!NIL_P(options)) {
    VALUE arena_stats = rb_hash_lookup(options, rb_utf8_str_new_cstr("arena_stats"));
    if (NIL_P(arena_stats)) { arena_stats = rb_hash_lookup(options, ID2SYM(rb_intern("arena_stats"))); }
    if (!NIL_P(arena_stats) && RTEST(arena_stats)) { print_arena_stats = true; }

    size_t opener_count = read_erb_openers(options, opener_buffer);

    if (opener_count != SIZE_MAX) {
      parser_options.erb_openers = opener_buffer;
      parser_options.erb_opener_count = opener_count;
    }
  }

  lex_arguments_T arguments = { 0 };
  arguments.source = source;

  if (!hb_allocator_init(&arguments.allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  arguments.tokens = herb_lex_with_options(string, &parser_options, &arguments.allocator);

  if (print_arena_stats) { hb_arena_print_stats((hb_arena_T*) arguments.allocator.context); }

  return rb_ensure(lex_convert_body, (VALUE) &arguments, lex_cleanup, (VALUE) &arguments);
}

static VALUE Herb_parse(int argc, VALUE* argv, VALUE self) {
  VALUE source, options;
  rb_scan_args(argc, argv, "1:", &source, &options);

  char* string = (char*) check_string(source);
  bool print_arena_stats = false;

  parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;
  hb_string_T opener_buffer[HERB_MAX_ERB_OPENERS];

  herb_extract_parser_options(options, &parser_options);

  if (!NIL_P(options)) {
    size_t opener_count = read_erb_openers(options, opener_buffer);

    if (opener_count != SIZE_MAX) {
      parser_options.erb_openers = opener_buffer;
      parser_options.erb_opener_count = opener_count;
    }

    VALUE arena_stats = rb_hash_lookup(options, rb_utf8_str_new_cstr("arena_stats"));
    if (NIL_P(arena_stats)) { arena_stats = rb_hash_lookup(options, ID2SYM(rb_intern("arena_stats"))); }
    if (!NIL_P(arena_stats) && RTEST(arena_stats)) { print_arena_stats = true; }
  }

  uint32_t error_count = 0;
  parser_options.error_count = &error_count;

  parse_arguments_T arguments = { 0 };
  arguments.source = source;
  arguments.parser_options = &parser_options;
  arguments.print_arena_stats = print_arena_stats;

  if (!hb_allocator_init(&arguments.allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  if (parser_options.validate_attributes) {
    parser_options.warnings = hb_array_pointer_new(INITIAL_WARNINGS_CAPACITY, &arguments.allocator);
  }

  if (string != NULL) {
    arguments.input = hb_allocator_strndup(&arguments.allocator, string, (size_t) RSTRING_LEN(source));

    if (arguments.input == NULL) {
      hb_allocator_destroy(&arguments.allocator);
      rb_raise(rb_eNoMemError, "failed to allocate a parser input buffer");
    }
  }

  return rb_ensure(parse_body, (VALUE) &arguments, parse_cleanup, (VALUE) &arguments);
}

static VALUE Herb_extract_ruby(int argc, VALUE* argv, VALUE self) {
  VALUE source, options;
  rb_scan_args(argc, argv, "1:", &source, &options);

  char* string = (char*) check_string(source);
  size_t length = string ? strlen(string) : 0;

  if (!herb_source_length_supported(length)) { raise_source_too_large(length); }

  herb_extract_ruby_options_T extract_options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
  hb_string_T opener_buffer[HERB_MAX_ERB_OPENERS];

  if (!NIL_P(options)) {
    size_t opener_count = read_erb_openers(options, opener_buffer);

    if (opener_count != SIZE_MAX) {
      extract_options.erb_openers = opener_buffer;
      extract_options.erb_opener_count = opener_count;
    }

    VALUE custom_tags_value = rb_hash_lookup(options, rb_utf8_str_new_cstr("custom_tags"));
    if (NIL_P(custom_tags_value)) { custom_tags_value = rb_hash_lookup(options, ID2SYM(rb_intern("custom_tags"))); }
    if (!NIL_P(custom_tags_value)) { extract_options.custom_tags = RTEST(custom_tags_value); }

    VALUE semicolons_value = rb_hash_lookup(options, rb_utf8_str_new_cstr("semicolons"));
    if (NIL_P(semicolons_value)) { semicolons_value = rb_hash_lookup(options, ID2SYM(rb_intern("semicolons"))); }
    if (!NIL_P(semicolons_value)) { extract_options.semicolons = RTEST(semicolons_value); }

    VALUE comments_value = rb_hash_lookup(options, rb_utf8_str_new_cstr("comments"));
    if (NIL_P(comments_value)) { comments_value = rb_hash_lookup(options, ID2SYM(rb_intern("comments"))); }
    if (!NIL_P(comments_value)) { extract_options.comments = RTEST(comments_value); }

    VALUE preserve_positions_value = rb_hash_lookup(options, rb_utf8_str_new_cstr("preserve_positions"));
    if (NIL_P(preserve_positions_value)) {
      preserve_positions_value = rb_hash_lookup(options, ID2SYM(rb_intern("preserve_positions")));
    }
    if (!NIL_P(preserve_positions_value)) { extract_options.preserve_positions = RTEST(preserve_positions_value); }
  }

  hb_allocator_T allocator;
  if (!hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  hb_buffer_T output;
  if (!hb_buffer_init(&output, length, &allocator)) {
    hb_allocator_destroy(&allocator);
    return Qnil;
  }

  if (!herb_extract_ruby_to_buffer_with_options(string, &output, &extract_options, &allocator)) {
    hb_allocator_destroy(&allocator);
    raise_source_too_large(length);
  }

  buffer_arguments_T arguments = { .buffer_value = output.value, .allocator = allocator };

  return rb_ensure(buffer_to_string_body, (VALUE) &arguments, buffer_cleanup, (VALUE) &arguments);
}

static VALUE Herb_extract_html(VALUE self, VALUE source) {
  char* string = (char*) check_string(source);
  size_t length = string ? strlen(string) : 0;

  if (!herb_source_length_supported(length)) { raise_source_too_large(length); }

  hb_allocator_T allocator;
  if (!hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  hb_buffer_T output;
  if (!hb_buffer_init(&output, length, &allocator)) {
    hb_allocator_destroy(&allocator);
    return Qnil;
  }

  if (!herb_extract_html_to_buffer(string, &output, &allocator)) {
    hb_allocator_destroy(&allocator);
    raise_source_too_large(length);
  }

  buffer_arguments_T arguments = { .buffer_value = output.value, .allocator = allocator };

  return rb_ensure(buffer_to_string_body, (VALUE) &arguments, buffer_cleanup, (VALUE) &arguments);
}

static VALUE Herb_arena_stats(int argc, VALUE* argv, VALUE self) {
  VALUE source, options;
  rb_scan_args(argc, argv, "1:", &source, &options);

  char* string = (char*) check_string(source);

  parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;

  if (!NIL_P(options)) {
    VALUE track_whitespace = rb_hash_lookup(options, rb_utf8_str_new_cstr("track_whitespace"));
    if (NIL_P(track_whitespace)) { track_whitespace = rb_hash_lookup(options, ID2SYM(rb_intern("track_whitespace"))); }
    if (!NIL_P(track_whitespace) && RTEST(track_whitespace)) { parser_options.track_whitespace = true; }

    VALUE analyze = rb_hash_lookup(options, rb_utf8_str_new_cstr("analyze"));
    if (NIL_P(analyze)) { analyze = rb_hash_lookup(options, ID2SYM(rb_intern("analyze"))); }
    if (!NIL_P(analyze) && !RTEST(analyze)) { parser_options.analyze = false; }

    VALUE strict = rb_hash_lookup(options, rb_utf8_str_new_cstr("strict"));
    if (NIL_P(strict)) { strict = rb_hash_lookup(options, ID2SYM(rb_intern("strict"))); }
    if (!NIL_P(strict)) { parser_options.strict = RTEST(strict); }
  }

  hb_allocator_T allocator;
  if (!hb_allocator_init(&allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  AST_DOCUMENT_NODE_T* root = herb_parse(string, &parser_options, &allocator);

  hb_arena_stats_T stats = hb_arena_get_stats((hb_arena_T*) allocator.context);

  if (root != NULL) { ast_node_free((AST_NODE_T*) root, &allocator); }
  hb_allocator_destroy(&allocator);

  VALUE hash = rb_hash_new();
  rb_hash_aset(hash, ID2SYM(rb_intern("pages")), SIZET2NUM(stats.pages));
  rb_hash_aset(hash, ID2SYM(rb_intern("total_capacity")), SIZET2NUM(stats.total_capacity));
  rb_hash_aset(hash, ID2SYM(rb_intern("total_used")), SIZET2NUM(stats.total_used));
  rb_hash_aset(hash, ID2SYM(rb_intern("total_available")), SIZET2NUM(stats.total_available));
  rb_hash_aset(hash, ID2SYM(rb_intern("allocations")), SIZET2NUM(stats.allocations));
  rb_hash_aset(hash, ID2SYM(rb_intern("fragmentation")), SIZET2NUM(stats.fragmentation));
  rb_hash_aset(hash, ID2SYM(rb_intern("default_page_size")), SIZET2NUM(stats.default_page_size));

  return hash;
}

static VALUE make_tracking_hash(hb_allocator_tracking_stats_T* stats) {
  VALUE hash = rb_hash_new();
  rb_hash_aset(hash, ID2SYM(rb_intern("allocations")), SIZET2NUM(stats->allocation_count));
  rb_hash_aset(hash, ID2SYM(rb_intern("deallocations")), SIZET2NUM(stats->deallocation_count));
  rb_hash_aset(hash, ID2SYM(rb_intern("bytes_allocated")), SIZET2NUM(stats->bytes_allocated));
  rb_hash_aset(hash, ID2SYM(rb_intern("bytes_deallocated")), SIZET2NUM(stats->bytes_deallocated));
  rb_hash_aset(hash, ID2SYM(rb_intern("untracked_deallocations")), SIZET2NUM(stats->untracked_deallocation_count));

  VALUE leaks = rb_ary_new();
  for (size_t i = 0; i < stats->buckets_capacity; i++) {
    if (stats->buckets[i].pointer != NULL && stats->buckets[i].pointer != (void*) 1) {
      rb_ary_push(leaks, SIZET2NUM(stats->buckets[i].size));
    }
  }
  rb_hash_aset(hash, ID2SYM(rb_intern("leaks")), leaks);

  VALUE untracked = rb_ary_new_capa((long) stats->untracked_pointers_size);
  for (size_t i = 0; i < stats->untracked_pointers_size; i++) {
    rb_ary_push(untracked, rb_sprintf("%p", stats->untracked_pointers[i]));
  }
  rb_hash_aset(hash, ID2SYM(rb_intern("untracked_pointers")), untracked);

  return hash;
}

static VALUE Herb_leak_check(VALUE self, VALUE source) {
  char* string = (char*) check_string(source);
  VALUE result = rb_hash_new();

  {
    hb_allocator_T allocator;
    if (!hb_allocator_init(&allocator, HB_ALLOCATOR_TRACKING)) { return Qnil; }

    hb_array_T* tokens = herb_lex(string, &allocator);
    if (tokens != NULL) { herb_free_tokens(&tokens, &allocator); }

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
    rb_hash_aset(result, ID2SYM(rb_intern("lex")), make_tracking_hash(stats));

    hb_allocator_destroy(&allocator);
  }

  {
    hb_allocator_T allocator;
    if (!hb_allocator_init(&allocator, HB_ALLOCATOR_TRACKING)) { return Qnil; }

    parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;
    AST_DOCUMENT_NODE_T* root = herb_parse(string, &parser_options, &allocator);
    if (root != NULL) { ast_node_free((AST_NODE_T*) root, &allocator); }

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
    rb_hash_aset(result, ID2SYM(rb_intern("parse")), make_tracking_hash(stats));

    hb_allocator_destroy(&allocator);
  }

  {
    hb_allocator_T allocator;
    if (!hb_allocator_init(&allocator, HB_ALLOCATOR_TRACKING)) { return Qnil; }

    hb_buffer_T output;
    if (!hb_buffer_init(&output, string ? strlen(string) : 0, &allocator)) { return Qnil; }

    herb_extract_ruby_options_T extract_options = HERB_EXTRACT_RUBY_DEFAULT_OPTIONS;
    herb_extract_ruby_to_buffer_with_options(string, &output, &extract_options, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
    rb_hash_aset(result, ID2SYM(rb_intern("extract_ruby")), make_tracking_hash(stats));

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
  }

  {
    hb_allocator_T allocator;
    if (!hb_allocator_init(&allocator, HB_ALLOCATOR_TRACKING)) { return Qnil; }

    hb_buffer_T output;
    if (!hb_buffer_init(&output, string ? strlen(string) : 0, &allocator)) { return Qnil; }

    herb_extract_html_to_buffer(string, &output, &allocator);

    hb_allocator_tracking_stats_T* stats = hb_allocator_tracking_stats(&allocator);
    rb_hash_aset(result, ID2SYM(rb_intern("extract_html")), make_tracking_hash(stats));

    hb_buffer_free(&output);
    hb_allocator_destroy(&allocator);
  }

  return result;
}

typedef struct {
  VALUE tag_name;
  VALUE attribute_name;
  VALUE value;
  hb_allocator_T allocator;
} check_attribute_arguments_T;

static hb_string_T hb_string_from_rb_string(VALUE string) {
  const char* data = check_string(string);
  size_t length = data ? (size_t) RSTRING_LEN(string) : 0;

  if (!herb_source_length_supported(length)) { raise_source_too_large(length); }

  return (hb_string_T) { .data = (char*) data, .length = (uint32_t) length };
}

static VALUE check_attribute_body(VALUE argument) {
  check_attribute_arguments_T* arguments = (check_attribute_arguments_T*) argument;
  hb_array_T* warnings = hb_array_pointer_new(1, &arguments->allocator);

  herb_validate_attribute(
    hb_string_from_rb_string(arguments->tag_name),
    hb_string_from_rb_string(arguments->attribute_name),
    NIL_P(arguments->value) ? HERB_ATTRIBUTE_VALUE_DYNAMIC : HERB_ATTRIBUTE_VALUE_STATIC,
    hb_string_from_rb_string(arguments->value),
    warnings,
    &arguments->allocator
  );

  return rb_ary_entry(rb_warnings_array_from_c_array(warnings), 0);
}

static VALUE check_attribute_cleanup(VALUE argument) {
  hb_allocator_destroy(&((check_attribute_arguments_T*) argument)->allocator);

  return Qnil;
}

static VALUE Herb_check_attribute(VALUE self, VALUE tag_name, VALUE attribute_name, VALUE value) {
  (void) self;

  check_attribute_arguments_T arguments = { .tag_name = tag_name, .attribute_name = attribute_name, .value = value };

  if (!hb_allocator_init(&arguments.allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  VALUE warning = rb_ensure(check_attribute_body, (VALUE) &arguments, check_attribute_cleanup, (VALUE) &arguments);

  RB_GC_GUARD(tag_name);
  RB_GC_GUARD(attribute_name);
  RB_GC_GUARD(value);

  return warning;
}

static VALUE Herb_default_erb_openings(VALUE self) {
  VALUE openings = rb_ary_new_capa((long) HERB_DEFAULT_ERB_OPENINGS_COUNT);

  for (size_t index = 0; index < HERB_DEFAULT_ERB_OPENINGS_COUNT; index++) {
    hb_string_T opening = HERB_DEFAULT_ERB_OPENINGS[index];

    rb_ary_push(openings, rb_str_freeze(rb_utf8_str_new(opening.data, (long) opening.length)));
  }

  return openings;
}

static VALUE Herb_prism_version(VALUE self) {
  (void) self;

  return rb_utf8_str_new_cstr(herb_prism_version());
}

static VALUE Herb_prism_ast_version(VALUE self) {
  (void) self;

  return UINT2NUM(pm_ast_version());
}

static VALUE Herb_version(VALUE self) {
  (void) self;

  VALUE gem_version = rb_const_get(mHerb, rb_intern("VERSION"));
  VALUE libherb_version = rb_utf8_str_new_cstr(herb_version());
  VALUE libprism_version = rb_utf8_str_new_cstr(herb_prism_version());

#ifdef HERB_GIT_BUILD
#  ifdef HERB_GIT_SHA
  VALUE format_string = rb_utf8_str_new_cstr(
    "herb gem " HERB_GIT_SHA ", libprism v%s, libherb " HERB_GIT_SHA " (Ruby C native extension, built from source)"
  );

  return rb_funcall(rb_mKernel, rb_intern("sprintf"), 2, format_string, libprism_version);
#  else
  VALUE format_string =
    rb_utf8_str_new_cstr("herb gem v%s, libprism v%s, libherb v%s (Ruby C native extension, built from source)");

  return rb_funcall(rb_mKernel, rb_intern("sprintf"), 4, format_string, gem_version, libprism_version, libherb_version);
#  endif
#else
  return rb_funcall(
    rb_mKernel,
    rb_intern("sprintf"),
    4,
    rb_utf8_str_new_cstr("herb gem v%s, libprism v%s, libherb v%s (Ruby C native extension)"),
    gem_version,
    libprism_version,
    libherb_version
  );
#endif
}

typedef struct {
  AST_DOCUMENT_NODE_T* old_root;
  AST_DOCUMENT_NODE_T* new_root;
  herb_diff_result_T* diff_result;
  hb_allocator_T old_allocator;
  hb_allocator_T new_allocator;
  hb_allocator_T diff_allocator;
} diff_arguments_T;

static VALUE rb_create_diff_operation(const herb_diff_operation_T* operation) {
  VALUE mDiff = rb_const_get(mHerb, rb_intern("Diff"));
  VALUE cDiffOperation = rb_const_get(mDiff, rb_intern("Operation"));

  VALUE type = ID2SYM(rb_intern(herb_diff_operation_type_to_string(operation->type)));

  VALUE path_array = rb_ary_new_capa(operation->path.depth);
  for (uint16_t index = 0; index < operation->path.depth; index++) {
    rb_ary_push(path_array, UINT2NUM(operation->path.indices[index]));
  }

  VALUE old_node = operation->old_node != NULL
                   ? rb_node_from_c_struct((AST_NODE_T*) operation->old_node, &HERB_DEFAULT_PARSER_OPTIONS, Qnil)
                   : Qnil;
  VALUE new_node = operation->new_node != NULL
                   ? rb_node_from_c_struct((AST_NODE_T*) operation->new_node, &HERB_DEFAULT_PARSER_OPTIONS, Qnil)
                   : Qnil;

  return rb_funcall(
    cDiffOperation,
    rb_intern("new"),
    6,
    type,
    path_array,
    old_node,
    new_node,
    UINT2NUM(operation->old_index),
    UINT2NUM(operation->new_index)
  );
}

static VALUE diff_convert_body(VALUE argument) {
  diff_arguments_T* arguments = (diff_arguments_T*) argument;
  herb_diff_result_T* diff_result = arguments->diff_result;

  VALUE mDiff = rb_const_get(mHerb, rb_intern("Diff"));
  VALUE cDiffResult = rb_const_get(mDiff, rb_intern("Result"));

  size_t operation_count = herb_diff_operation_count(diff_result);
  VALUE operations_array = rb_ary_new_capa((long) operation_count);

  for (size_t index = 0; index < operation_count; index++) {
    const herb_diff_operation_T* operation = herb_diff_operation_at(diff_result, index);
    rb_ary_push(operations_array, rb_create_diff_operation(operation));
  }

  VALUE result_arguments[] = { diff_result->trees_identical ? Qtrue : Qfalse, operations_array };

  return rb_class_new_instance(2, result_arguments, cDiffResult);
}

static VALUE diff_cleanup(VALUE argument) {
  diff_arguments_T* arguments = (diff_arguments_T*) argument;

  if (arguments->old_root != NULL) { ast_node_free((AST_NODE_T*) arguments->old_root, &arguments->old_allocator); }
  if (arguments->new_root != NULL) { ast_node_free((AST_NODE_T*) arguments->new_root, &arguments->new_allocator); }

  hb_allocator_destroy(&arguments->diff_allocator);
  hb_allocator_destroy(&arguments->old_allocator);
  hb_allocator_destroy(&arguments->new_allocator);

  return Qnil;
}

static VALUE Herb_diff(int argc, VALUE* argv, VALUE self) {
  VALUE old_source, new_source, options;
  rb_scan_args(argc, argv, "2:", &old_source, &new_source, &options);

  char* old_string = (char*) check_string(old_source);
  char* new_string = (char*) check_string(new_source);

  diff_arguments_T arguments = { 0 };

  parser_options_T parser_options = HERB_DEFAULT_PARSER_OPTIONS;
  herb_diff_options_T diff_options = HERB_DEFAULT_DIFF_OPTIONS;

  if (!NIL_P(options)) {
    VALUE track_whitespace_changes = rb_hash_lookup(options, rb_utf8_str_new_cstr("track_whitespace_changes"));
    if (NIL_P(track_whitespace_changes)) {
      track_whitespace_changes = rb_hash_lookup(options, ID2SYM(rb_intern("track_whitespace_changes")));
    }
    if (!NIL_P(track_whitespace_changes) && RTEST(track_whitespace_changes)) {
      diff_options.track_whitespace_changes = true;
    }
  }

  if (!hb_allocator_init(&arguments.old_allocator, HB_ALLOCATOR_ARENA)) { return Qnil; }

  if (!hb_allocator_init(&arguments.new_allocator, HB_ALLOCATOR_ARENA)) {
    hb_allocator_destroy(&arguments.old_allocator);

    return Qnil;
  }

  if (!hb_allocator_init(&arguments.diff_allocator, HB_ALLOCATOR_ARENA)) {
    hb_allocator_destroy(&arguments.old_allocator);
    hb_allocator_destroy(&arguments.new_allocator);

    return Qnil;
  }

  arguments.old_root = herb_parse(old_string, &parser_options, &arguments.old_allocator);
  arguments.new_root = herb_parse(new_string, &parser_options, &arguments.new_allocator);

  if (arguments.old_root == NULL || arguments.new_root == NULL) {
    diff_cleanup((VALUE) &arguments);

    return Qnil;
  }

  arguments.diff_result = herb_diff(arguments.old_root, arguments.new_root, &diff_options, &arguments.diff_allocator);

  return rb_ensure(diff_convert_body, (VALUE) &arguments, diff_cleanup, (VALUE) &arguments);
}

__attribute__((__visibility__("default"))) void Init_herb(void) {
  mHerb = rb_define_module("Herb");
  cPosition = rb_define_class_under(mHerb, "Position", rb_cObject);
  cLocation = rb_define_class_under(mHerb, "Location", rb_cObject);
  cRange = rb_define_class_under(mHerb, "Range", rb_cObject);
  cToken = rb_define_class_under(mHerb, "Token", rb_cObject);
  cResult = rb_define_class_under(mHerb, "Result", rb_cObject);
  cLexResult = rb_define_class_under(mHerb, "LexResult", cResult);
  cParseResult = rb_define_class_under(mHerb, "ParseResult", cResult);
  cParserOptions = rb_define_class_under(mHerb, "ParserOptions", rb_cObject);

  rb_init_node_classes();
  rb_init_error_classes();
  rb_init_warning_classes();

  VALUE mBackend = rb_define_module_under(mHerb, "Backend");

  rb_define_singleton_method(mBackend, "parse", Herb_parse, -1);
  rb_define_singleton_method(mBackend, "lex", Herb_lex, -1);
  rb_define_singleton_method(mBackend, "extract_ruby", Herb_extract_ruby, -1);
  rb_define_singleton_method(mBackend, "extract_html", Herb_extract_html, 1);
  rb_define_singleton_method(mBackend, "arena_stats", Herb_arena_stats, -1);
  rb_define_singleton_method(mBackend, "leak_check", Herb_leak_check, 1);
  rb_define_singleton_method(mBackend, "check_attribute", Herb_check_attribute, 3);
  rb_define_singleton_method(mBackend, "default_erb_openings", Herb_default_erb_openings, 0);
  rb_define_singleton_method(mBackend, "version", Herb_version, 0);
  rb_define_singleton_method(mBackend, "prism_version", Herb_prism_version, 0);
  rb_define_singleton_method(mBackend, "prism_ast_version", Herb_prism_ast_version, 0);
  rb_define_singleton_method(mBackend, "diff", Herb_diff, -1);
}
