#include <ruby.h>
#include <ruby/encoding.h>

#include <stdbool.h>

#include <prism.h>
#include <prism/internal/parser.h>

#include "extension.h"
#include "extension_helpers.h"
#include "nodes.h"
#include "parser_options_helpers.h"

#include "../../src/include/herb.h"
#include "../../src/include/lexer/token.h"
#include "../../src/include/lib/hb_allocator.h"
#include "../../src/include/lib/hb_string.h"
#include "../../src/include/location/location.h"
#include "../../src/include/location/position.h"

const char* check_string(VALUE value) {
  if (NIL_P(value)) { return NULL; }

  if (!RB_TYPE_P(value, T_STRING)) {
    rb_raise(rb_eTypeError, "wrong argument type %" PRIsVALUE " (expected String)", rb_obj_class(value));
  }

  return RSTRING_PTR(value);
}

static ID id_line, id_column, id_start, id_end, id_from, id_to, id_value, id_range, id_location, id_type;
static bool ast_value_ivar_ids_initialized = false;

static void init_ast_value_ivar_ids(void) {
  if (ast_value_ivar_ids_initialized) { return; }

  id_line = rb_intern("@line");
  id_column = rb_intern("@column");
  id_start = rb_intern("@start");
  id_end = rb_intern("@end");
  id_from = rb_intern("@from");
  id_to = rb_intern("@to");
  id_value = rb_intern("@value");
  id_range = rb_intern("@range");
  id_location = rb_intern("@location");
  id_type = rb_intern("@type");

  ast_value_ivar_ids_initialized = true;
}

VALUE rb_position_from_c_struct(position_T position) {
  init_ast_value_ivar_ids();

  VALUE object = rb_obj_alloc(cPosition);
  rb_ivar_set(object, id_line, UINT2NUM(position.line));
  rb_ivar_set(object, id_column, UINT2NUM(position.column));

  return object;
}

VALUE rb_location_from_c_struct(location_T location) {
  init_ast_value_ivar_ids();

  VALUE object = rb_obj_alloc(cLocation);
  rb_ivar_set(object, id_start, rb_position_from_c_struct(location.start));
  rb_ivar_set(object, id_end, rb_position_from_c_struct(location.end));

  return object;
}

VALUE rb_range_from_c_struct(range_T range) {
  init_ast_value_ivar_ids();

  VALUE object = rb_obj_alloc(cRange);
  rb_ivar_set(object, id_from, UINT2NUM(range.from));
  rb_ivar_set(object, id_to, UINT2NUM(range.to));

  return object;
}

VALUE rb_string_from_hb_string(hb_string_T string) {
  if (hb_string_is_null(string)) { return Qnil; }

  return rb_utf8_str_new(string.data, string.length);
}

VALUE rb_interned_string_from_hb_string(hb_string_T string) {
  if (hb_string_is_null(string)) { return Qnil; }

  return rb_enc_interned_str(string.data, string.length, rb_utf8_encoding());
}

static VALUE token_type_value_cache[TOKEN_EOF + 1] = { 0 };

static VALUE rb_token_type_value(token_type_T type) {
  if ((unsigned int) type > (unsigned int) TOKEN_EOF) {
    return rb_interned_string_from_hb_string(token_type_to_string(type));
  }

  VALUE cached = token_type_value_cache[type];

  if (cached == 0) {
    cached = rb_interned_string_from_hb_string(token_type_to_string(type));
    rb_gc_register_mark_object(cached);
    token_type_value_cache[type] = cached;
  }

  return cached;
}

VALUE rb_token_from_c_struct(token_T* token, const parser_options_T* options) {
  if (!token) { return Qnil; }

  init_ast_value_ivar_ids();

  VALUE object = rb_obj_alloc(cToken);
  rb_ivar_set(object, id_value, rb_string_from_hb_string(token->value));
  rb_ivar_set(object, id_range, options->track_locations ? rb_range_from_c_struct(token->range) : Qnil);
  rb_ivar_set(object, id_location, options->track_locations ? rb_location_from_c_struct(token->location) : Qnil);
  rb_ivar_set(object, id_type, rb_token_type_value(token->type));

  return object;
}

VALUE create_lex_result(hb_array_T* tokens, VALUE source) {
  VALUE value = rb_ary_new();
  VALUE warnings = rb_ary_new();
  VALUE errors = rb_ary_new();

  for (size_t i = 0; i < hb_array_size(tokens); i++) {
    token_T* token = hb_array_pointer_get(tokens, i);
    if (token != NULL) { rb_ary_push(value, rb_token_from_c_struct(token, &HERB_DEFAULT_PARSER_OPTIONS)); }
  }

  VALUE args[4] = { value, source, warnings, errors };

  return rb_class_new_instance(4, args, cLexResult);
}

static VALUE rb_prism_source_for_parser(
  const pm_parser_t* parser,
  const parser_options_T* options,
  VALUE prism_sources
) {
  VALUE key = ULL2NUM((uintptr_t) parser);

  if (!NIL_P(prism_sources)) {
    VALUE cached = rb_hash_lookup(prism_sources, key);
    if (!NIL_P(cached)) { return cached; }
  }

  const uint8_t* start = pm_parser_start(parser);
  const uint8_t* end = pm_parser_end(parser);

  VALUE buffer = rb_utf8_str_new((const char*) start, (long) (end - start));
  OBJ_FREEZE(buffer);

  VALUE line_offsets = rb_ary_new_capa((long) parser->line_offsets.size);

  for (size_t index = 0; index < parser->line_offsets.size; index++) {
    rb_ary_push(line_offsets, UINT2NUM(parser->line_offsets.offsets[index]));
  }

  OBJ_FREEZE(line_offsets);

  VALUE version = options->ruby_version[0] != '\0' ? rb_utf8_str_new_cstr(options->ruby_version) : Qnil;

  VALUE source = rb_hash_new();
  rb_hash_aset(source, ID2SYM(rb_intern("buffer")), buffer);
  rb_hash_aset(source, ID2SYM(rb_intern("line_offsets")), line_offsets);
  rb_hash_aset(source, ID2SYM(rb_intern("start_line")), INT2NUM(parser->start_line));
  rb_hash_aset(source, ID2SYM(rb_intern("partial_script")), parser->partial_script ? Qtrue : Qfalse);
  rb_hash_aset(source, ID2SYM(rb_intern("version")), version);

  rb_hash_aset(
    source,
    ID2SYM(rb_intern("locals")),
    NIL_P(prism_sources) ? Qnil : rb_hash_lookup(prism_sources, ID2SYM(rb_intern("locals")))
  );

  if (!NIL_P(prism_sources)) { rb_hash_aset(prism_sources, key, source); }

  return source;
}

void rb_prism_node_attach_reference(
  VALUE blob,
  herb_prism_node_T prism_node,
  const parser_options_T* options,
  VALUE prism_sources
) {
  if (prism_node.node == NULL || prism_node.parser == NULL) { return; }

  const pm_node_t* node = prism_node.node;

  rb_ivar_set(blob, rb_intern("@prism_node_id"), UINT2NUM(node->node_id));
  rb_ivar_set(blob, rb_intern("@prism_node_type"), rb_utf8_str_new_cstr(pm_node_type(node->type)));
  rb_ivar_set(blob, rb_intern("@prism_start_offset"), UINT2NUM(node->location.start));
  rb_ivar_set(blob, rb_intern("@prism_length"), UINT2NUM(node->location.length));
  rb_ivar_set(blob, rb_intern("@prism_source"), rb_prism_source_for_parser(prism_node.parser, options, prism_sources));
}

static void rb_prism_source_add_conditionals_without_bodies(
  const herb_prism_context_T* context,
  const parser_options_T* options,
  VALUE prism_sources
) {
  if (!context || hb_array_size(context->conditionals_without_bodies) == 0) { return; }

  VALUE ranges = rb_ary_new_capa((long) hb_array_size(context->conditionals_without_bodies));

  for (size_t index = 0; index < hb_array_size(context->conditionals_without_bodies); index++) {
    const pm_node_t* node = hb_array_pointer_get(context->conditionals_without_bodies, index);

    rb_ary_push(ranges, rb_assoc_new(UINT2NUM(node->location.start), UINT2NUM(node->location.length)));
  }

  VALUE source = rb_prism_source_for_parser(context->structural_parser, options, prism_sources);
  rb_hash_aset(source, ID2SYM(rb_intern("conditionals_without_bodies")), ranges);
}

static VALUE rb_declared_locals(const herb_prism_context_T* context) {
  VALUE locals = rb_ary_new();

  if (!context || !context->pm_opts || context->pm_opts->scopes_count == 0) { return locals; }

  const pm_options_scope_t* scope = pm_options_scope(context->pm_opts, 0);

  for (size_t index = 0; index < scope->locals_count; index++) {
    const pm_string_t* local = pm_options_scope_local(scope, index);

    rb_ary_push(
      locals,
      ID2SYM(rb_intern3((const char*) pm_string_source(local), (long) pm_string_length(local), rb_utf8_encoding()))
    );
  }

  return locals;
}

VALUE create_parse_result(AST_DOCUMENT_NODE_T* root, VALUE source, const parser_options_T* options) {
  VALUE prism_sources = rb_hash_new();
  rb_hash_aset(prism_sources, ID2SYM(rb_intern("locals")), rb_declared_locals(root->prism_context));
  rb_prism_source_add_conditionals_without_bodies(root->prism_context, options, prism_sources);

  VALUE value = rb_node_from_c_struct((AST_NODE_T*) root, options, prism_sources);
  RB_GC_GUARD(prism_sources);

  VALUE warnings = rb_ary_new();
  VALUE errors = rb_ary_new();
  VALUE kwargs = herb_build_parser_options_hash(options);

  VALUE parser_options_args[1] = { kwargs };
  VALUE parser_options = rb_class_new_instance_kw(1, parser_options_args, cParserOptions, RB_PASS_KEYWORDS);

  VALUE error_count = options->error_count != NULL ? UINT2NUM(*options->error_count) : Qnil;

  VALUE args[6] = { value, source, warnings, errors, parser_options, error_count };

  return rb_class_new_instance(6, args, cParseResult);
}
