#include "../../include/analyze/action_view/tag_helpers.h"
#include "../../include/analyze/action_view/attribute_extraction_helpers.h"
#include "../../include/analyze/action_view/helper_registry.h"
#include "../../include/analyze/action_view/tag_helper_handler.h"
#include "../../include/analyze/action_view/tag_helper_node_builders.h"
#include "../../include/analyze/analyze.h"
#include "../../include/ast/ast_nodes.h"
#include "../../include/herb.h"
#include "../../include/lexer/token.h"
#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_array.h"
#include "../../include/lib/hb_buffer.h"
#include "../../include/lib/hb_string.h"
#include "../../include/lib/string.h"
#include "../../include/location/position.h"
#include "../../include/parser/parser_helpers.h"
#include "../../include/util/html_util.h"
#include "../../include/util/utf8.h"
#include "../../include/util/util.h"
#include "../../include/visitor.h"

#include "../../include/prism/prism_helpers.h"

#include <prism.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

extern bool detect_link_to(pm_call_node_t*, pm_parser_t*);
extern bool is_route_helper_node(pm_node_t*, pm_parser_t*);
extern char* wrap_in_url_for(const char*, size_t, hb_allocator_T*);
extern char* extract_link_to_href(pm_call_node_t*, pm_parser_t*, hb_allocator_T*);
extern bool detect_turbo_frame_tag(pm_call_node_t*, pm_parser_t*);
extern char* extract_turbo_frame_tag_id(pm_call_node_t*, pm_parser_t*, hb_allocator_T*);
extern bool detect_javascript_include_tag(pm_call_node_t*, pm_parser_t*);
extern char* extract_javascript_include_tag_src(pm_call_node_t*, pm_parser_t*, hb_allocator_T*);
extern char* wrap_in_javascript_path(const char*, size_t, const char*, hb_allocator_T*);
extern bool javascript_include_tag_source_is_url(const char*, size_t);
extern bool detect_image_tag(pm_call_node_t*, pm_parser_t*);
extern char* extract_image_tag_src(pm_call_node_t*, pm_parser_t*, hb_allocator_T*);
extern char* wrap_in_image_path(const char*, size_t, const char*, hb_allocator_T*);
extern bool image_tag_source_is_url(const char*, size_t);
extern bool detect_stylesheet_link_tag(pm_call_node_t*, pm_parser_t*);
extern char* wrap_in_stylesheet_path(const char*, size_t, const char*, hb_allocator_T*);
extern bool stylesheet_link_tag_source_is_url(const char*, size_t);

typedef struct {
  pm_arena_t* arena;
  pm_parser_t* parser;
  pm_options_t* options;
  pm_node_t* root;
  const uint8_t* prism_source;
  char* content_string;
  tag_helper_info_T* info;
  const tag_helper_handler_T* matched_handler;
  const source_offsets_T* source_offsets;
  size_t erb_content_offset;
} tag_helper_parse_context_T;

typedef struct {
  extracted_ruby_T* scope;
  hb_array_T constants;
  size_t from;
  size_t to;
} local_read_search_T;

static void append_local_read_constant(local_read_search_T* search, pm_constant_id_t constant_id) {
  const pm_constant_t* constant = pm_parser_constant(search->scope->parser, constant_id);

  if (!constant || pm_constant_length(constant) == 0) { return; }

  size_t length = pm_constant_length(constant);

  for (size_t index = 0; index < hb_array_size(&search->constants); index++) {
    const pm_constant_t* existing = hb_array_pointer_get(&search->constants, index);

    if (pm_constant_length(existing) == length
        && memcmp(pm_constant_start(existing), pm_constant_start(constant), length) == 0) {
      return;
    }
  }

  hb_array_pointer_append(&search->constants, (void*) constant);
}

static pm_visit_result_t search_local_variable_reads(const pm_node_t* node, void* data) {
  local_read_search_T* search = (local_read_search_T*) data;

  size_t start = node->location.start;
  size_t end = herb_prism_location_end(node->location);

  if (end <= search->from || start >= search->to) { return PM_VISIT_SKIP; }

  if (PM_NODE_TYPE(node) == PM_LOCAL_VARIABLE_READ_NODE && start >= search->from && end <= search->to) {
    append_local_read_constant(search, ((pm_local_variable_read_node_t*) node)->name);
  }

  return PM_VISIT_DESCEND;
}

static pm_options_t* build_scope_options_from_context(analyze_ruby_context_T* context, size_t from, size_t to) {
  if (!context || !context->extracted_ruby || !context->extracted_ruby->root) { return NULL; }
  if (to <= from) { return NULL; }

  local_read_search_T search = { .scope = context->extracted_ruby, .from = from, .to = to };
  hb_array_pointer_init(&search.constants, 4, context->allocator);

  pm_visit_node(context->extracted_ruby->root, search_local_variable_reads, &search);

  size_t locals_count = hb_array_size(&search.constants);
  pm_options_t* options = NULL;

  if (locals_count > 0) {
    options = pm_options_new();
    herb_prism_options_set_ruby_version(options, context->options);

    if (pm_options_scopes_init(options, 1)) {
      pm_options_scope_t* scope = pm_options_scope_mut(options, 0);
      pm_options_scope_init(scope, locals_count);

      for (size_t index = 0; index < locals_count; index++) {
        const pm_constant_t* constant = hb_array_pointer_get(&search.constants, index);

        pm_string_init(
          pm_options_scope_local_mut(scope, index),
          pm_constant_start(constant),
          pm_constant_length(constant)
        );
      }
    } else {
      pm_options_free(options);
      options = NULL;
    }
  }

  hb_array_deinit(&search.constants);

  return options;
}

static bool symbol_node_equals(pm_node_t* node, const char* name) {
  if (!node || node->type != PM_SYMBOL_NODE) { return false; }

  pm_symbol_node_t* symbol = (pm_symbol_node_t*) node;
  size_t length = pm_string_length(&symbol->unescaped);

  return length == strlen(name) && strncmp((const char*) pm_string_source(&symbol->unescaped), name, length) == 0;
}

static bool asset_tag_resolves_at_render_time(pm_call_node_t* call_node, const char* helper_name) {
  bool is_stylesheet_link_tag = string_equals(helper_name, "stylesheet_link_tag");

  if (!is_stylesheet_link_tag && !string_equals(helper_name, "javascript_include_tag")) { return false; }
  if (!call_node || !call_node->arguments) { return false; }

  pm_node_list_t* arguments = &call_node->arguments->arguments;

  for (size_t i = 0; i < arguments->size; i++) {
    pm_node_t* argument = arguments->nodes[i];

    if (argument->type == PM_SPLAT_NODE || argument->type == PM_ARRAY_NODE) { return true; }

    if (is_stylesheet_link_tag && i == 0
        && (symbol_node_equals(argument, "all") || symbol_node_equals(argument, "app"))) {
      return true;
    }

    if (argument->type != PM_KEYWORD_HASH_NODE) { continue; }

    pm_keyword_hash_node_t* hash = (pm_keyword_hash_node_t*) argument;

    for (size_t j = 0; j < hash->elements.size; j++) {
      pm_node_t* element = hash->elements.nodes[j];
      if (element->type != PM_ASSOC_NODE) { continue; }

      pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;

      if (symbol_node_equals(assoc->key, "integrity") && assoc->value->type != PM_STRING_NODE) { return true; }
    }
  }

  return false;
}

static const pm_node_t* sole_top_level_expression(const pm_node_t* root) {
  if (!root || root->type != PM_PROGRAM_NODE) { return NULL; }

  const pm_statements_node_t* statements = ((const pm_program_node_t*) root)->statements;
  if (!statements || statements->body.size != 1) { return NULL; }

  return statements->body.nodes[0];
}

static bool may_call_tag_helper(hb_string_T content) {
  const tag_helper_handler_T* const* handlers = get_tag_helper_handlers();
  size_t handlers_count = get_tag_helper_handlers_count();

  for (size_t index = 0; index < handlers_count; index++) {
    if (hb_string_contains(content, hb_string(handlers[index]->name))) { return true; }
  }

  return false;
}

static bool link_to_has_variable_options(pm_call_node_t* call_node, const tag_helper_handler_T* handler) {
  if (strcmp(handler->name, "link_to") != 0 || !call_node->arguments || call_node->arguments->arguments.size < 2) {
    return false;
  }

  pm_node_type_t type = call_node->arguments->arguments.nodes[1]->type;

  return type != PM_KEYWORD_HASH_NODE && type != PM_HASH_NODE && type != PM_STRING_NODE && type != PM_SYMBOL_NODE;
}

static bool splat_call_can_merge(
  pm_call_node_t* call_node,
  const tag_helper_handler_T* handler,
  hb_allocator_T* allocator
) {
  if (!call_node) { return true; }

  if (!call_has_attribute_splat(call_node, allocator)) {
    return !(link_to_has_variable_options(call_node, handler) && call_arguments_have_heredoc(call_node));
  }

  const helper_registry_entry_T* entry = helper_registry_find_by_source(handler->source.data);

  return entry && entry->splat_merge && call_attribute_entries_supported(call_node);
}

static tag_helper_parse_context_T* parse_tag_helper_content(
  const char* content_string,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  analyze_ruby_context_T* context,
  hb_allocator_T* allocator
) {
  if (!content_string) { return NULL; }

  tag_helper_parse_context_T* parse_context = hb_allocator_alloc(allocator, sizeof(tag_helper_parse_context_T));
  if (!parse_context) { return NULL; }

  parse_context->content_string = hb_allocator_strdup(allocator, content_string);
  parse_context->prism_source = (const uint8_t*) parse_context->content_string;
  parse_context->source_offsets = source_offsets;
  parse_context->erb_content_offset = erb_content_offset;

  size_t content_length = strlen(parse_context->content_string);

  parse_context->options =
    build_scope_options_from_context(context, erb_content_offset, erb_content_offset + content_length);

  parse_context->arena = pm_arena_new();
  if (parse_context->options) {
    parse_context->parser =
      pm_parser_new(parse_context->arena, parse_context->prism_source, content_length, parse_context->options);
  } else {
    parse_context->parser = herb_prism_parser_new(
      parse_context->arena,
      parse_context->prism_source,
      content_length,
      context ? context->options : NULL
    );
  }
  parse_context->root = pm_parse(parse_context->parser);

  if (!parse_context->root) {
    pm_parser_free(parse_context->parser);
    pm_arena_free(parse_context->arena);
    if (parse_context->options) { pm_options_free(parse_context->options); }
    hb_allocator_dealloc(allocator, parse_context->content_string);
    hb_allocator_dealloc(allocator, parse_context);
    return NULL;
  }

  parse_context->info = tag_helper_info_init(allocator);

  tag_helper_search_data_T search = { .tag_helper_node = NULL,
                                      .source = parse_context->prism_source,
                                      .parser = parse_context->parser,
                                      .info = parse_context->info,
                                      .found = false };

  const pm_node_t* expression = sole_top_level_expression(parse_context->root);

  if (expression) { search_tag_helper_node(expression, &search); }

  if (!search.found || asset_tag_resolves_at_render_time(parse_context->info->call_node, search.matched_handler->name)
      || !splat_call_can_merge(parse_context->info->call_node, search.matched_handler, allocator)) {
    tag_helper_info_free(&parse_context->info);
    pm_parser_free(parse_context->parser);
    pm_arena_free(parse_context->arena);
    if (parse_context->options) { pm_options_free(parse_context->options); }
    hb_allocator_dealloc(allocator, parse_context->content_string);
    hb_allocator_dealloc(allocator, parse_context);
    return NULL;
  }

  parse_context->matched_handler = search.matched_handler;
  return parse_context;
}

static void free_tag_helper_parse_context(tag_helper_parse_context_T* parse_context) {
  if (!parse_context) { return; }

  hb_allocator_T* allocator = parse_context->info ? parse_context->info->allocator : NULL;

  tag_helper_info_free(&parse_context->info);
  pm_parser_free(parse_context->parser);
  pm_arena_free(parse_context->arena);
  if (parse_context->options) { pm_options_free(parse_context->options); }

  if (allocator) {
    hb_allocator_dealloc(allocator, parse_context->content_string);
    hb_allocator_dealloc(allocator, parse_context);
  }
}

pm_visit_result_t search_tag_helper_node(const pm_node_t* node, void* data) {
  tag_helper_search_data_T* search_data = (tag_helper_search_data_T*) data;

  if (node->type == PM_CALL_NODE) {
    pm_call_node_t* call_node = (pm_call_node_t*) node;
    const tag_helper_handler_T* const* handlers = get_tag_helper_handlers();
    size_t handlers_count = get_tag_helper_handlers_count();

    for (size_t i = 0; i < handlers_count; i++) {
      if (handlers[i]->detect(call_node, search_data->parser)) {
        search_data->tag_helper_node = node;
        search_data->matched_handler = handlers[i];
        search_data->found = true;

        if (search_data->info) {
          hb_allocator_T* info_allocator = search_data->info->allocator;

          hb_allocator_dealloc(info_allocator, search_data->info->tag_name);
          hb_allocator_dealloc(info_allocator, search_data->info->content);

          search_data->info->call_node = call_node;
          search_data->info->tag_name = handlers[i]->extract_tag_name(call_node, search_data->parser, info_allocator);
          search_data->info->content = handlers[i]->extract_content(call_node, search_data->parser, info_allocator);
          search_data->info->has_block = handlers[i]->supports_block();
        }

        return PM_VISIT_SKIP;
      }
    }
  }

  return PM_VISIT_SKIP;
}

position_T prism_location_to_position_with_offset(
  const pm_location_t* pm_location,
  const source_offsets_T* source_offsets,
  size_t erb_content_offset,
  const uint8_t* erb_content_source
) {
  position_T default_position = { .line = 1, .column = 1 };

  if (!pm_location || !herb_prism_location_assigned(*pm_location) || !source_offsets || !erb_content_source) {
    return default_position;
  }

  size_t offset_in_erb = pm_location->start;
  size_t total_offset = erb_content_offset + offset_in_erb;

  if (total_offset > source_offsets->length) { return source_offsets_position_at(source_offsets, erb_content_offset); }

  return source_offsets_position_at(source_offsets, total_offset);
}

static void prism_node_location_to_positions(
  const pm_location_t* location,
  tag_helper_parse_context_T* parse_context,
  position_T* out_start,
  position_T* out_end
) {
  *out_start = prism_location_to_position_with_offset(
    location,
    parse_context->source_offsets,
    parse_context->erb_content_offset,
    parse_context->prism_source
  );

  pm_location_t end_location = { .start = herb_prism_location_end(*location), .length = 0 };
  *out_end = prism_location_to_position_with_offset(
    &end_location,
    parse_context->source_offsets,
    parse_context->erb_content_offset,
    parse_context->prism_source
  );
}

static void calculate_tag_name_positions(
  tag_helper_parse_context_T* parse_context,
  position_T default_start,
  position_T default_end,
  position_T* out_start,
  position_T* out_end
) {
  *out_start = default_start;
  *out_end = default_end;

  if (parse_context->info->call_node && herb_prism_location_assigned(parse_context->info->call_node->message_loc)) {
    prism_node_location_to_positions(&parse_context->info->call_node->message_loc, parse_context, out_start, out_end);
  }
}

static const char* JAVASCRIPT_INCLUDE_TAG_PATH_OPTIONS[] = { "protocol", "extname", "host", "skip_pipeline", NULL };
static const char* STYLESHEET_LINK_TAG_PATH_OPTIONS[] = { "protocol", "extname", "host", "skip_pipeline", NULL };
static const char* IMAGE_TAG_PATH_OPTIONS[] = { "skip_pipeline", NULL };

static char* extract_path_options_from_keyword_hash(
  pm_call_node_t* call_node,
  const uint8_t* source,
  const char** option_names,
  hb_allocator_T* allocator
) {
  if (!call_node || !call_node->arguments) { return NULL; }

  pm_arguments_node_t* arguments = call_node->arguments;
  if (arguments->arguments.size == 0) { return NULL; }

  pm_node_t* last_argument = arguments->arguments.nodes[arguments->arguments.size - 1];

  if (last_argument->type != PM_KEYWORD_HASH_NODE) { return NULL; }

  pm_keyword_hash_node_t* hash = (pm_keyword_hash_node_t*) last_argument;
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, 64, allocator);
  bool first = true;

  for (size_t i = 0; i < hash->elements.size; i++) {
    pm_node_t* element = hash->elements.nodes[i];

    if (element->type != PM_ASSOC_NODE) { continue; }

    pm_assoc_node_t* assoc = (pm_assoc_node_t*) element;

    if (assoc->key->type != PM_SYMBOL_NODE) { continue; }

    pm_symbol_node_t* key_node = (pm_symbol_node_t*) assoc->key;
    size_t key_length = pm_string_length(&key_node->unescaped);
    const char* key_source = (const char*) pm_string_source(&key_node->unescaped);

    bool is_path_option = false;

    for (const char** option = option_names; *option != NULL; option++) {
      if (key_length == strlen(*option) && strncmp(key_source, *option, key_length) == 0) {
        is_path_option = true;
        break;
      }
    }

    if (!is_path_option) { continue; }

    if (!first) { hb_buffer_append(&buffer, ", "); }
    first = false;

    hb_buffer_append_with_length(
      &buffer,
      (const char*) (source + assoc->key->location.start),
      assoc->key->location.length
    );
    hb_buffer_append(&buffer, " ");

    hb_buffer_append_with_length(
      &buffer,
      (const char*) (source + assoc->value->location.start),
      assoc->value->location.length
    );
  }

  if (first) {
    hb_buffer_free(&buffer);
    return NULL;
  }

  char* result = hb_allocator_strdup(allocator, hb_buffer_value(&buffer));
  hb_buffer_free(&buffer);

  return result;
}

static AST_NODE_T* remove_attribute_by_name(hb_array_T* attributes, const char* name) {
  if (!attributes) { return NULL; }

  for (size_t index = 0; index < hb_array_size(attributes); index++) {
    AST_NODE_T* attribute = hb_array_pointer_get(attributes, index);

    if (attribute->type != AST_HTML_ATTRIBUTE_NODE) { continue; }

    AST_HTML_ATTRIBUTE_NODE_T* html_attribute = (AST_HTML_ATTRIBUTE_NODE_T*) attribute;

    if (!html_attribute->name || !html_attribute->name->children || !hb_array_size(html_attribute->name->children)) {
      continue;
    }

    AST_LITERAL_NODE_T* literal = (AST_LITERAL_NODE_T*) hb_array_pointer_get(html_attribute->name->children, 0);

    if (hb_string_equals(literal->content, hb_string((char*) name))) {
      hb_array_remove(attributes, index);
      return attribute;
    }
  }

  return NULL;
}

static void discard_attribute_by_name(hb_array_T* attributes, const char* name, hb_allocator_T* allocator) {
  ast_node_free(remove_attribute_by_name(attributes, name), allocator);
}

static hb_array_T* prepend_stylesheet_link_tag_attributes(
  hb_array_T* attributes,
  tag_helper_parse_context_T* parse_context,
  pm_node_t* source_argument,
  const char* path_options,
  hb_allocator_T* allocator
) {
  bool source_is_string = (source_argument->type == PM_STRING_NODE);
  char* source_value = NULL;

  if (source_is_string) {
    pm_string_node_t* string_node = (pm_string_node_t*) source_argument;
    size_t length = pm_string_length(&string_node->unescaped);
    source_value = hb_allocator_strndup(allocator, (const char*) pm_string_source(&string_node->unescaped), length);
  } else {
    source_value = hb_allocator_strndup(
      allocator,
      (const char*) (parse_context->prism_source + source_argument->location.start),
      source_argument->location.length
    );
  }

  if (!source_value) { return attributes; }

  position_T source_start, source_end;
  prism_node_location_to_positions(&source_argument->location, parse_context, &source_start, &source_end);

  size_t source_length = strlen(source_value);
  bool is_url = stylesheet_link_tag_source_is_url(source_value, source_length);
  bool source_is_path_helper = is_route_helper_node(source_argument, parse_context->parser);

  char* href_value = source_value;

  if (source_is_string && !is_url) {
    size_t quoted_length = source_length + 2;
    char* quoted_source = hb_allocator_alloc(allocator, quoted_length + 1);
    quoted_source[0] = '"';
    memcpy(quoted_source + 1, source_value, source_length);
    quoted_source[quoted_length - 1] = '"';
    quoted_source[quoted_length] = '\0';

    href_value = wrap_in_stylesheet_path(quoted_source, quoted_length, path_options, allocator);
    hb_allocator_dealloc(allocator, quoted_source);
  } else if (!source_is_string && !is_url && !source_is_path_helper) {
    href_value = wrap_in_stylesheet_path(source_value, source_length, path_options, allocator);
  }

  AST_HTML_ATTRIBUTE_NODE_T* href_attribute =
    is_url ? create_html_attribute_node("href", href_value, source_start, source_end, allocator)
           : create_html_attribute_with_ruby_literal("href", href_value, source_start, source_end, allocator);

  if (href_value != source_value) { hb_allocator_dealloc(allocator, href_value); }
  hb_allocator_dealloc(allocator, source_value);

  if (href_attribute) { attributes = prepend_attribute(attributes, (AST_NODE_T*) href_attribute, allocator); }

  AST_NODE_T* rel_attribute = remove_attribute_by_name(attributes, "rel");

  if (!rel_attribute) {
    rel_attribute = (AST_NODE_T*) create_html_attribute_node("rel", "stylesheet", source_start, source_end, allocator);
  }

  if (rel_attribute) { attributes = prepend_attribute(attributes, rel_attribute, allocator); }

  return attributes;
}

static void prepend_implicit_entry(
  hb_array_T* attributes,
  const char* key,
  const char* key_type,
  const char* value,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  if (!attributes || !value) { return; }

  AST_NODE_T* entry = create_helper_option_node("implicit", key, key_type, value, start, end, allocator);

  if (entry && hb_array_pointer_append(attributes, entry)) {
    for (size_t index = hb_array_size(attributes) - 1; index > 0; index--) {
      hb_array_pointer_set(attributes, index, hb_array_pointer_get(attributes, index - 1));
    }

    hb_array_pointer_set(attributes, 0, entry);
  }
}

static void append_implicit_href_entry(
  hb_array_T* attributes,
  pm_node_t* href_argument,
  tag_helper_parse_context_T* parse_context,
  position_T start,
  position_T end,
  hb_allocator_T* allocator
) {
  if (!attributes || !href_argument) { return; }

  char* value = hb_allocator_strndup(
    allocator,
    (const char*) (parse_context->prism_source + href_argument->location.start),
    href_argument->location.length
  );

  prepend_implicit_entry(attributes, "href", "string", value, start, end, allocator);
  hb_allocator_dealloc(allocator, value);
}

static void append_variable_options_entry(
  hb_array_T* attributes,
  pm_node_t* options,
  tag_helper_parse_context_T* parse_context,
  hb_allocator_T* allocator
) {
  size_t source_length = options->location.length;
  char* options_source = hb_allocator_strndup(
    allocator,
    (const char*) (parse_context->prism_source + options->location.start),
    source_length
  );

  hb_buffer_T wrapped;
  hb_buffer_init(&wrapped, source_length + 16, allocator);
  hb_buffer_append(&wrapped, "(");
  hb_buffer_append(&wrapped, options_source);
  hb_buffer_append(&wrapped, ") || {}");

  position_T start, end;
  prism_node_location_to_positions(&options->location, parse_context, &start, &end);

  AST_NODE_T* entry = create_helper_option_node("splat", "", "", hb_buffer_value(&wrapped), start, end, allocator);

  if (entry) { hb_array_pointer_append(attributes, entry); }

  hb_buffer_free(&wrapped);
  hb_allocator_dealloc(allocator, options_source);
}

static pm_node_t* helper_options_argument(pm_call_node_t* call_node) {
  if (!has_html_attributes_in_call(call_node)) { return NULL; }

  return call_node->arguments->arguments.nodes[call_node->arguments->arguments.size - 1];
}

static hb_array_T* wrap_helper_options(
  hb_array_T* attributes,
  pm_node_t* options_argument,
  const char* positional_content,
  tag_helper_parse_context_T* parse_context,
  position_T fallback,
  hb_allocator_T* allocator
) {
  if (!attributes) { return attributes; }

  hb_array_T* options = hb_array_pointer_new(hb_array_size(attributes), allocator);
  hb_array_T* children = hb_array_pointer_new(hb_array_size(attributes), allocator);

  for (size_t index = 0; index < hb_array_size(attributes); index++) {
    AST_NODE_T* child = hb_array_pointer_get(attributes, index);

    hb_array_pointer_append(child->type == AST_RUBY_HELPER_OPTION_NODE ? options : children, child);
  }

  if (hb_array_size(options) > 0 && positional_content) {
    AST_NODE_T* content_option =
      create_helper_option_node("content", "", "", positional_content, fallback, fallback, allocator);

    if (content_option) { hb_array_pointer_append(options, content_option); }
  }

  if (hb_array_size(options) == 0) {
    hb_array_free(&options);
    hb_array_free(&children);

    return attributes;
  }

  position_T start = fallback;
  position_T end = fallback;
  char* content = NULL;

  if (options_argument) {
    prism_node_location_to_positions(&options_argument->location, parse_context, &start, &end);
    content = hb_allocator_strndup(
      allocator,
      (const char*) (parse_context->prism_source + options_argument->location.start),
      options_argument->location.length
    );
  }

  AST_RUBY_HELPER_OPTIONS_NODE_T* wrapper = ast_ruby_helper_options_node_init(
    hb_string_from_c_string(content ? content : ""),
    options,
    start,
    end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  if (content) { hb_allocator_dealloc(allocator, content); }

  hb_array_T* wrapped = hb_array_pointer_new(hb_array_size(children) + 1, allocator);

  hb_array_pointer_append(wrapped, wrapper);

  for (size_t index = 0; index < hb_array_size(children); index++) {
    hb_array_pointer_append(wrapped, hb_array_pointer_get(children, index));
  }

  hb_array_free(&children);
  hb_array_free(&attributes);

  return wrapped;
}

static void prepend_positional_ids_entry(
  hb_array_T* attributes,
  tag_helper_parse_context_T* parse_context,
  hb_allocator_T* allocator
) {
  pm_call_node_t* call_node = parse_context->info->call_node;
  if (!attributes || !call_node) { return; }

  pm_node_list_t empty = { 0 };
  pm_node_list_t* arguments = call_node->arguments ? &call_node->arguments->arguments : &empty;
  hb_buffer_T buffer;
  hb_buffer_init(&buffer, 64, allocator);
  hb_buffer_append(&buffer, "[");

  size_t count = 0;

  for (size_t index = 0; index < arguments->size; index++) {
    pm_node_t* argument = arguments->nodes[index];
    if (argument->type == PM_KEYWORD_HASH_NODE) { continue; }

    char* argument_source = hb_allocator_strndup(
      allocator,
      (const char*) (parse_context->prism_source + argument->location.start),
      argument->location.length
    );

    if (count > 0) { hb_buffer_append(&buffer, ", "); }
    hb_buffer_append(&buffer, argument_source);
    hb_allocator_dealloc(allocator, argument_source);
    count++;
  }

  hb_buffer_append(&buffer, "]");

  position_T start, end;
  prism_node_location_to_positions(&call_node->base.location, parse_context, &start, &end);

  if (count > 0) { prism_node_location_to_positions(&arguments->nodes[0]->location, parse_context, &start, &end); }

  prepend_implicit_entry(attributes, "id", "symbol", hb_buffer_value(&buffer), start, end, allocator);

  hb_buffer_free(&buffer);
}

static AST_NODE_T* transform_tag_helper_with_attributes(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context,
  tag_helper_parse_context_T* parse_context
) {
  if (!erb_node || !context || !parse_context) { return NULL; }
  hb_allocator_T* allocator = context->allocator;
  const tag_helper_handler_T* handler = parse_context->matched_handler;

  char* tag_name = parse_context->info->tag_name ? hb_allocator_strdup(allocator, parse_context->info->tag_name) : NULL;

  position_T tag_name_start, tag_name_end;
  calculate_tag_name_positions(
    parse_context,
    erb_node->base.location.start,
    erb_node->base.location.end,
    &tag_name_start,
    &tag_name_end
  );

  hb_array_T* attributes = NULL;
  if (parse_context->info->call_node) {
    attributes = extract_helper_attributes_from_call_node(
      parse_context->info->call_node,
      parse_context->prism_source,
      parse_context->source_offsets,
      parse_context->erb_content_offset,
      allocator
    );
  }

  if (attributes && handler->name
      && (strcmp(handler->name, "javascript_include_tag") == 0 || strcmp(handler->name, "javascript_tag") == 0
          || strcmp(handler->name, "stylesheet_link_tag") == 0)) {
    resolve_nonce_attribute(attributes, allocator);
  }

  char* path_options = NULL;

  if (attributes && handler->name && strcmp(handler->name, "javascript_include_tag") == 0) {
    path_options = extract_path_options_from_keyword_hash(
      parse_context->info->call_node,
      parse_context->prism_source,
      JAVASCRIPT_INCLUDE_TAG_PATH_OPTIONS,
      allocator
    );

    discard_attribute_by_name(attributes, "extname", allocator);
    discard_attribute_by_name(attributes, "host", allocator);
    discard_attribute_by_name(attributes, "protocol", allocator);
    discard_attribute_by_name(attributes, "skip-pipeline", allocator);
  }

  if (attributes && handler->name && strcmp(handler->name, "stylesheet_link_tag") == 0) {
    path_options = extract_path_options_from_keyword_hash(
      parse_context->info->call_node,
      parse_context->prism_source,
      STYLESHEET_LINK_TAG_PATH_OPTIONS,
      allocator
    );

    discard_attribute_by_name(attributes, "extname", allocator);
    discard_attribute_by_name(attributes, "host", allocator);
    discard_attribute_by_name(attributes, "protocol", allocator);
    discard_attribute_by_name(attributes, "skip-pipeline", allocator);
  }

  if (attributes && handler->name && strcmp(handler->name, "image_tag") == 0) {
    path_options = extract_path_options_from_keyword_hash(
      parse_context->info->call_node,
      parse_context->prism_source,
      IMAGE_TAG_PATH_OPTIONS,
      allocator
    );
    discard_attribute_by_name(attributes, "skip-pipeline", allocator);

    AST_NODE_T* size_node = remove_attribute_by_name(attributes, "size");

    if (size_node && size_node->type == AST_HTML_ATTRIBUTE_NODE) {
      AST_HTML_ATTRIBUTE_NODE_T* size_attribute_node = (AST_HTML_ATTRIBUTE_NODE_T*) size_node;

      if (size_attribute_node->value && size_attribute_node->value->children
          && hb_array_size(size_attribute_node->value->children) > 0) {
        AST_NODE_T* value_node = (AST_NODE_T*) hb_array_pointer_get(size_attribute_node->value->children, 0);
        position_T position = size_attribute_node->base.location.start;

        if (value_node->type == AST_LITERAL_NODE) {
          AST_LITERAL_NODE_T* literal = (AST_LITERAL_NODE_T*) value_node;
          char* size_string = hb_allocator_strndup(allocator, literal->content.data, literal->content.length);

          if (size_string) {
            const char* x_position = strchr(size_string, 'x');
            char width_string[32];
            char height_string[32];

            if (x_position) {
              size_t width_length = (size_t) (x_position - size_string);
              strncpy(width_string, size_string, width_length);
              width_string[width_length] = '\0';
              strncpy(height_string, x_position + 1, sizeof(height_string) - 1);
              height_string[sizeof(height_string) - 1] = '\0';
            } else {
              strncpy(width_string, size_string, sizeof(width_string) - 1);
              width_string[sizeof(width_string) - 1] = '\0';
              strncpy(height_string, size_string, sizeof(height_string) - 1);
              height_string[sizeof(height_string) - 1] = '\0';
            }

            AST_HTML_ATTRIBUTE_NODE_T* width_attribute =
              create_html_attribute_node("width", width_string, position, position, allocator);
            AST_HTML_ATTRIBUTE_NODE_T* height_attribute =
              create_html_attribute_node("height", height_string, position, position, allocator);

            if (width_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) width_attribute); }
            if (height_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) height_attribute); }

            hb_allocator_dealloc(allocator, size_string);
          }
        } else if (value_node->type == AST_RUBY_LITERAL_NODE) {
          AST_RUBY_LITERAL_NODE_T* ruby_literal = (AST_RUBY_LITERAL_NODE_T*) value_node;
          char* size_expression =
            hb_allocator_strndup(allocator, ruby_literal->content.data, ruby_literal->content.length);

          if (size_expression) {
            hb_buffer_T width_buffer;
            hb_buffer_init(&width_buffer, ruby_literal->content.length + 32, allocator);
            hb_buffer_append(&width_buffer, size_expression);
            hb_buffer_append(&width_buffer, ".to_s.split(\"x\", 2)[0]");

            hb_buffer_T height_buffer;
            hb_buffer_init(&height_buffer, ruby_literal->content.length + 32, allocator);
            hb_buffer_append(&height_buffer, size_expression);
            hb_buffer_append(&height_buffer, ".to_s.split(\"x\", 2)[-1]");

            AST_HTML_ATTRIBUTE_NODE_T* width_attribute = create_html_attribute_with_ruby_literal(
              "width",
              hb_buffer_value(&width_buffer),
              position,
              position,
              allocator
            );
            AST_HTML_ATTRIBUTE_NODE_T* height_attribute = create_html_attribute_with_ruby_literal(
              "height",
              hb_buffer_value(&height_buffer),
              position,
              position,
              allocator
            );

            if (width_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) width_attribute); }
            if (height_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) height_attribute); }

            hb_buffer_free(&width_buffer);
            hb_buffer_free(&height_buffer);
            hb_allocator_dealloc(allocator, size_expression);
          }
        }
      }

      ast_node_free(size_node, allocator);
    }
  }

  char* helper_content = NULL;
  bool content_is_ruby_expression = false;

  if (parse_context->info->call_node && handler->extract_content) {
    helper_content = handler->extract_content(parse_context->info->call_node, parse_context->parser, allocator);

    if (helper_content) {
      pm_call_node_t* call = parse_context->info->call_node;

      if (call->arguments) {
        if (strcmp(handler->name, "content_tag") == 0 && call->arguments->arguments.size >= 2
            && call->arguments->arguments.nodes[1]->type != PM_KEYWORD_HASH_NODE) {
          content_is_ruby_expression = (call->arguments->arguments.nodes[1]->type != PM_STRING_NODE);
        } else if (strcmp(handler->name, "content_tag") != 0 && call->arguments->arguments.size >= 1
                   && call->arguments->arguments.nodes[0]->type != PM_KEYWORD_HASH_NODE) {
          content_is_ruby_expression = (call->arguments->arguments.nodes[0]->type != PM_STRING_NODE);
        }
      }

      if (!content_is_ruby_expression && call->block && call->block->type == PM_BLOCK_NODE) {
        pm_block_node_t* block_node = (pm_block_node_t*) call->block;

        if (block_node->body && block_node->body->type == PM_STATEMENTS_NODE) {
          pm_statements_node_t* statements = (pm_statements_node_t*) block_node->body;

          if (statements->body.size == 1) {
            content_is_ruby_expression = (statements->body.nodes[0]->type != PM_STRING_NODE);
          }
        }
      }
    }
  }

  bool turbo_entry_mode = detect_turbo_frame_tag(parse_context->info->call_node, parse_context->parser)
                       && call_has_attribute_splat(parse_context->info->call_node, allocator);

  if (turbo_entry_mode) {
    if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

    prepend_positional_ids_entry(attributes, parse_context, allocator);
  } else if (detect_turbo_frame_tag(parse_context->info->call_node, parse_context->parser)) {
    char* id_value = extract_turbo_frame_tag_id(parse_context->info->call_node, parse_context->parser, allocator);

    if (id_value) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];
      position_T id_start, id_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &id_start, &id_end);
      bool id_is_ruby_expression = (first_argument->type != PM_STRING_NODE && first_argument->type != PM_SYMBOL_NODE);

      AST_HTML_ATTRIBUTE_NODE_T* id_attribute =
        id_is_ruby_expression ? create_html_attribute_with_ruby_literal("id", id_value, id_start, id_end, allocator)
                              : create_html_attribute_node("id", id_value, id_start, id_end, allocator);

      if (id_attribute) {
        AST_NODE_T* src_node = remove_attribute_by_name(attributes, "src");
        AST_NODE_T* target_node = remove_attribute_by_name(attributes, "target");

        hb_array_pointer_append(attributes, (AST_NODE_T*) id_attribute);

        if (src_node) { hb_array_pointer_append(attributes, src_node); }
        if (target_node) { hb_array_pointer_append(attributes, target_node); }
      }

      hb_allocator_dealloc(allocator, id_value);
    }
  }

  if (detect_javascript_include_tag(parse_context->info->call_node, parse_context->parser)
      && parse_context->info->call_node->arguments && parse_context->info->call_node->arguments->arguments.size >= 1) {
    char* source_value =
      extract_javascript_include_tag_src(parse_context->info->call_node, parse_context->parser, allocator);

    if (source_value) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];
      position_T source_start, source_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &source_start, &source_end);
      bool source_is_string = (first_argument->type == PM_STRING_NODE);

      size_t source_length = strlen(source_value);
      bool is_url = javascript_include_tag_source_is_url(source_value, source_length);

      char* source_attribute_value = source_value;
      if (source_is_string && !is_url) {
        size_t quoted_length = source_length + 2;
        char* quoted_source = hb_allocator_alloc(allocator, quoted_length + 1);
        quoted_source[0] = '"';
        memcpy(quoted_source + 1, source_value, source_length);
        quoted_source[quoted_length - 1] = '"';
        quoted_source[quoted_length] = '\0';

        source_attribute_value = wrap_in_javascript_path(quoted_source, quoted_length, path_options, allocator);
        hb_allocator_dealloc(allocator, quoted_source);
      }

      AST_HTML_ATTRIBUTE_NODE_T* source_attribute =
        is_url
          ? create_html_attribute_node("src", source_attribute_value, source_start, source_end, allocator)
          : create_html_attribute_with_ruby_literal("src", source_attribute_value, source_start, source_end, allocator);

      if (source_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) source_attribute); }

      if (source_attribute_value != source_value) { hb_allocator_dealloc(allocator, source_attribute_value); }
      hb_allocator_dealloc(allocator, source_value);
    }
  }

  if (detect_image_tag(parse_context->info->call_node, parse_context->parser)
      && parse_context->info->call_node->arguments && parse_context->info->call_node->arguments->arguments.size >= 1) {
    char* source_value = extract_image_tag_src(parse_context->info->call_node, parse_context->parser, allocator);

    if (source_value) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];
      position_T source_start, source_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &source_start, &source_end);
      bool source_is_string = (first_argument->type == PM_STRING_NODE);
      bool source_is_path_helper = is_route_helper_node(first_argument, parse_context->parser);

      size_t source_length = strlen(source_value);
      bool is_url = image_tag_source_is_url(source_value, source_length);

      char* source_attribute_value = source_value;

      if (source_is_string && !is_url) {
        size_t quoted_length = source_length + 2;
        char* quoted_source = hb_allocator_alloc(allocator, quoted_length + 1);
        quoted_source[0] = '"';
        memcpy(quoted_source + 1, source_value, source_length);
        quoted_source[quoted_length - 1] = '"';
        quoted_source[quoted_length] = '\0';

        source_attribute_value = wrap_in_image_path(quoted_source, quoted_length, path_options, allocator);
        hb_allocator_dealloc(allocator, quoted_source);
      } else if (!source_is_string && !is_url && !source_is_path_helper) {
        source_attribute_value = wrap_in_image_path(source_value, source_length, path_options, allocator);
      }

      AST_HTML_ATTRIBUTE_NODE_T* source_attribute =
        is_url
          ? create_html_attribute_node("src", source_attribute_value, source_start, source_end, allocator)
          : create_html_attribute_with_ruby_literal("src", source_attribute_value, source_start, source_end, allocator);

      if (source_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) source_attribute); }
      if (source_attribute_value != source_value) { hb_allocator_dealloc(allocator, source_attribute_value); }

      hb_allocator_dealloc(allocator, source_value);
    }
  }

  if (detect_stylesheet_link_tag(parse_context->info->call_node, parse_context->parser)
      && parse_context->info->call_node->arguments && parse_context->info->call_node->arguments->arguments.size >= 1) {
    pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];

    if (first_argument->type != PM_KEYWORD_HASH_NODE) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      attributes =
        prepend_stylesheet_link_tag_attributes(attributes, parse_context, first_argument, path_options, allocator);
    }
  }

  token_T* tag_name_token =
    tag_name ? create_synthetic_token(allocator, tag_name, TOKEN_IDENTIFIER, tag_name_start, tag_name_end) : NULL;

  hb_allocator_dealloc(allocator, path_options);

  bool content_from_block = parse_context->info->call_node && parse_context->info->call_node->block
                         && parse_context->info->call_node->block->type == PM_BLOCK_NODE;

  attributes = wrap_helper_options(
    attributes,
    helper_options_argument(parse_context->info->call_node),
    content_is_ruby_expression && !content_from_block ? helper_content : NULL,
    parse_context,
    erb_node->base.location.start,
    allocator
  );

  hb_array_T* open_tag_children = attributes ? attributes : hb_array_pointer_new(0, allocator);

  AST_ERB_OPEN_TAG_NODE_T* open_tag_node = ast_erb_open_tag_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    tag_name_token,
    open_tag_children,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_T* body = hb_array_pointer_new(1, allocator);
  hb_array_T* element_errors = hb_array_pointer_new(0, allocator);
  bool is_void = tag_name && is_void_element(hb_string_from_c_string(tag_name))
              && (string_equals(handler->name, "tag") || string_equals(handler->name, "content_tag")
                  || string_equals(handler->name, "image_tag") || string_equals(handler->name, "stylesheet_link_tag"));

  if (helper_content) {
    if (is_void && tag_name) {
      hb_buffer_T helper_name_buffer;
      hb_buffer_init(&helper_name_buffer, 64, allocator);

      if (string_equals(handler->name, "tag")) {
        hb_buffer_append(&helper_name_buffer, "tag.");
        hb_buffer_append(&helper_name_buffer, tag_name);
      } else {
        hb_buffer_append(&helper_name_buffer, handler->name);
        hb_buffer_append(&helper_name_buffer, " :");
        hb_buffer_append(&helper_name_buffer, tag_name);
      }

      hb_string_T helper_name = hb_string_from_c_string(hb_buffer_value(&helper_name_buffer));

      position_T content_start = erb_node->base.location.start;
      position_T content_end = erb_node->base.location.end;

      pm_call_node_t* call = parse_context->info->call_node;

      if (call && call->arguments) {
        size_t content_arg_index = string_equals(handler->name, "content_tag") ? 1 : 0;

        if (call->arguments->arguments.size > content_arg_index) {
          pm_node_t* content_node = call->arguments->arguments.nodes[content_arg_index];
          prism_node_location_to_positions(&content_node->location, parse_context, &content_start, &content_end);
        }
      }

      pm_call_node_t* void_call = parse_context->info->call_node;
      bool content_from_block = void_call && void_call->block && void_call->block->type == PM_BLOCK_NODE;
      hb_string_T content_type = content_from_block ? hb_string("a block") : hb_string("a positional argument");

      append_void_element_content_error(
        tag_name_token,
        helper_name,
        content_type,
        content_start,
        content_end,
        allocator,
        &element_errors,
        context->options
      );

      hb_buffer_free(&helper_name_buffer);
    }

    if (string_equals(handler->name, "javascript_tag")) {
      hb_array_T* cdata_children = hb_array_pointer_new(1, allocator);

      append_body_content_node(
        cdata_children,
        helper_content,
        content_is_ruby_expression,
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator
      );

      AST_CDATA_NODE_T* cdata_node = create_javascript_cdata_node(
        cdata_children,
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator
      );

      if (cdata_node) { hb_array_pointer_append(body, (AST_NODE_T*) cdata_node); }
    } else {
      append_body_content_node(
        body,
        helper_content,
        content_is_ruby_expression,
        erb_node->base.location.start,
        erb_node->base.location.end,
        allocator
      );
    }

    hb_allocator_dealloc(allocator, helper_content);
  }

  AST_NODE_T* close_tag = NULL;

  if (!is_void) {
    AST_HTML_VIRTUAL_CLOSE_TAG_NODE_T* virtual_close = ast_html_virtual_close_tag_node_init(
      token_copy(tag_name_token, allocator),
      erb_node->base.location.end,
      erb_node->base.location.end,
      hb_array_pointer_new(0, allocator),
      allocator
    );
    close_tag = (AST_NODE_T*) virtual_close;
  }

  AST_HTML_ELEMENT_NODE_T* element = ast_html_element_node_init(
    (AST_NODE_T*) open_tag_node,
    token_copy(tag_name_token, allocator),
    body,
    close_tag,
    is_void,
    handler->source,
    erb_node->base.location.start,
    erb_node->base.location.end,
    element_errors,
    allocator
  );

  hb_allocator_dealloc(allocator, tag_name);
  return (AST_NODE_T*) element;
}

static size_t count_asset_tag_sources(pm_call_node_t* call_node) {
  if (!call_node || !call_node->arguments) { return 0; }

  size_t count = 0;
  pm_arguments_node_t* arguments = call_node->arguments;

  for (size_t i = 0; i < arguments->arguments.size; i++) {
    pm_node_t* arg = arguments->arguments.nodes[i];
    if (arg->type == PM_KEYWORD_HASH_NODE) { break; }
    count++;
  }

  return count;
}

static AST_NODE_T* create_javascript_include_tag_element(
  AST_ERB_CONTENT_NODE_T* erb_node,
  tag_helper_parse_context_T* parse_context,
  pm_node_t* source_argument,
  hb_array_T* shared_attributes,
  const char* path_options,
  hb_allocator_T* allocator
) {
  position_T tag_name_start, tag_name_end;
  calculate_tag_name_positions(
    parse_context,
    erb_node->base.location.start,
    erb_node->base.location.end,
    &tag_name_start,
    &tag_name_end
  );

  token_T* tag_name_token = create_synthetic_token(allocator, "script", TOKEN_IDENTIFIER, tag_name_start, tag_name_end);

  char* source_value = NULL;
  bool source_is_string = (source_argument->type == PM_STRING_NODE);

  if (source_is_string) {
    pm_string_node_t* string_node = (pm_string_node_t*) source_argument;
    size_t length = pm_string_length(&string_node->unescaped);
    source_value = hb_allocator_strndup(allocator, (const char*) pm_string_source(&string_node->unescaped), length);
  } else {
    source_value = hb_allocator_strndup(
      allocator,
      (const char*) (parse_context->prism_source + source_argument->location.start),
      source_argument->location.length
    );
  }

  position_T source_start, source_end;
  prism_node_location_to_positions(&source_argument->location, parse_context, &source_start, &source_end);

  size_t source_length = strlen(source_value);
  bool is_url = javascript_include_tag_source_is_url(source_value, source_length);

  char* source_attribute_value = source_value;
  if (source_is_string && !is_url) {
    size_t quoted_length = source_length + 2;
    char* quoted_source = hb_allocator_alloc(allocator, quoted_length + 1);
    quoted_source[0] = '"';
    memcpy(quoted_source + 1, source_value, source_length);
    quoted_source[quoted_length - 1] = '"';
    quoted_source[quoted_length] = '\0';

    source_attribute_value = wrap_in_javascript_path(quoted_source, quoted_length, path_options, allocator);
    hb_allocator_dealloc(allocator, quoted_source);
  }

  hb_array_T* attributes = hb_array_pointer_new(hb_array_size(shared_attributes) + 1, allocator);

  AST_HTML_ATTRIBUTE_NODE_T* source_attribute =
    is_url
      ? create_html_attribute_node("src", source_attribute_value, source_start, source_end, allocator)
      : create_html_attribute_with_ruby_literal("src", source_attribute_value, source_start, source_end, allocator);
  if (source_attribute) { hb_array_pointer_append(attributes, source_attribute); }

  for (size_t i = 0; i < hb_array_size(shared_attributes); i++) {
    hb_array_pointer_append(attributes, hb_array_pointer_get(shared_attributes, i));
  }

  if (source_attribute_value != source_value) { hb_allocator_dealloc(allocator, source_attribute_value); }
  hb_allocator_dealloc(allocator, source_value);

  AST_ERB_OPEN_TAG_NODE_T* open_tag_node = ast_erb_open_tag_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    tag_name_token,
    attributes,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  AST_HTML_VIRTUAL_CLOSE_TAG_NODE_T* virtual_close = ast_html_virtual_close_tag_node_init(
    token_copy(tag_name_token, allocator),
    erb_node->base.location.end,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  return (AST_NODE_T*) ast_html_element_node_init(
    (AST_NODE_T*) open_tag_node,
    token_copy(tag_name_token, allocator),
    hb_array_pointer_new(0, allocator),
    (AST_NODE_T*) virtual_close,
    false,
    parse_context->matched_handler->source,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

static hb_array_T* build_asset_tag_attributes(
  pm_call_node_t* call_node,
  tag_helper_parse_context_T* parse_context,
  hb_allocator_T* allocator
) {
  hb_array_T* attributes = extract_html_attributes_from_call_node(
    call_node,
    parse_context->prism_source,
    parse_context->source_offsets,
    parse_context->erb_content_offset,
    allocator
  );

  if (!attributes) { attributes = hb_array_pointer_new(0, allocator); }

  resolve_nonce_attribute(attributes, allocator);

  discard_attribute_by_name(attributes, "extname", allocator);
  discard_attribute_by_name(attributes, "host", allocator);
  discard_attribute_by_name(attributes, "protocol", allocator);
  discard_attribute_by_name(attributes, "skip-pipeline", allocator);

  return attributes;
}

static hb_array_T* transform_javascript_include_tag_multi_source(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context,
  tag_helper_parse_context_T* parse_context
) {
  hb_allocator_T* allocator = context->allocator;
  pm_call_node_t* call_node = parse_context->info->call_node;
  size_t source_count = count_asset_tag_sources(call_node);

  if (source_count == 0) { return NULL; }

  char* path_options = extract_path_options_from_keyword_hash(
    call_node,
    parse_context->prism_source,
    JAVASCRIPT_INCLUDE_TAG_PATH_OPTIONS,
    allocator
  );
  hb_array_T* elements = hb_array_pointer_new(source_count * 2, allocator);

  for (size_t i = 0; i < source_count; i++) {
    pm_node_t* source_arg = call_node->arguments->arguments.nodes[i];
    hb_array_T* attributes = build_asset_tag_attributes(call_node, parse_context, allocator);

    AST_NODE_T* element =
      create_javascript_include_tag_element(erb_node, parse_context, source_arg, attributes, path_options, allocator);

    hb_array_free(&attributes);

    if (element) {
      if (hb_array_size(elements) > 0) {
        position_T position = erb_node->base.location.start;
        AST_HTML_TEXT_NODE_T* newline = ast_html_text_node_init(
          hb_string_from_c_string("\n"),
          position,
          position,
          hb_array_pointer_new(0, allocator),
          allocator
        );
        if (newline) { hb_array_pointer_append(elements, (AST_NODE_T*) newline); }
      }

      hb_array_pointer_append(elements, element);
    }
  }

  hb_allocator_dealloc(allocator, path_options);

  return elements;
}

static AST_NODE_T* create_stylesheet_link_tag_element(
  AST_ERB_CONTENT_NODE_T* erb_node,
  tag_helper_parse_context_T* parse_context,
  pm_node_t* source_argument,
  hb_array_T* shared_attributes,
  const char* path_options,
  hb_allocator_T* allocator
) {
  position_T tag_name_start, tag_name_end;
  calculate_tag_name_positions(
    parse_context,
    erb_node->base.location.start,
    erb_node->base.location.end,
    &tag_name_start,
    &tag_name_end
  );

  token_T* tag_name_token = create_synthetic_token(allocator, "link", TOKEN_IDENTIFIER, tag_name_start, tag_name_end);

  hb_array_T* attributes = hb_array_pointer_new(hb_array_size(shared_attributes) + 2, allocator);

  for (size_t i = 0; i < hb_array_size(shared_attributes); i++) {
    hb_array_pointer_append(attributes, hb_array_pointer_get(shared_attributes, i));
  }

  attributes =
    prepend_stylesheet_link_tag_attributes(attributes, parse_context, source_argument, path_options, allocator);

  AST_ERB_OPEN_TAG_NODE_T* open_tag_node = ast_erb_open_tag_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    tag_name_token,
    attributes,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  return (AST_NODE_T*) ast_html_element_node_init(
    (AST_NODE_T*) open_tag_node,
    token_copy(tag_name_token, allocator),
    hb_array_pointer_new(0, allocator),
    NULL,
    true,
    parse_context->matched_handler->source,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

static hb_array_T* transform_stylesheet_link_tag_multi_source(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context,
  tag_helper_parse_context_T* parse_context
) {
  hb_allocator_T* allocator = context->allocator;
  pm_call_node_t* call_node = parse_context->info->call_node;
  size_t source_count = count_asset_tag_sources(call_node);

  if (source_count == 0) { return NULL; }

  char* path_options = extract_path_options_from_keyword_hash(
    call_node,
    parse_context->prism_source,
    STYLESHEET_LINK_TAG_PATH_OPTIONS,
    allocator
  );
  hb_array_T* elements = hb_array_pointer_new(source_count * 2, allocator);

  for (size_t i = 0; i < source_count; i++) {
    pm_node_t* source_arg = call_node->arguments->arguments.nodes[i];
    hb_array_T* attributes = build_asset_tag_attributes(call_node, parse_context, allocator);

    AST_NODE_T* element =
      create_stylesheet_link_tag_element(erb_node, parse_context, source_arg, attributes, path_options, allocator);

    hb_array_free(&attributes);

    if (element) {
      if (hb_array_size(elements) > 0) {
        position_T position = erb_node->base.location.start;
        AST_HTML_TEXT_NODE_T* newline = ast_html_text_node_init(
          hb_string_from_c_string("\n"),
          position,
          position,
          hb_array_pointer_new(0, allocator),
          allocator
        );
        if (newline) { hb_array_pointer_append(elements, (AST_NODE_T*) newline); }
      }

      hb_array_pointer_append(elements, element);
    }
  }

  hb_allocator_dealloc(allocator, path_options);

  return elements;
}

static bool erb_content_is_end_keyword(hb_string_T content) {
  const char* start = content.data;
  const char* end = content.data + content.length;

  while (start < end && is_whitespace(*start)) {
    start++;
  }

  while (end > start && is_whitespace(*(end - 1))) {
    end--;
  }

  return (size_t) (end - start) == 3 && start[0] == 'e' && start[1] == 'n' && start[2] == 'd';
}

static AST_ERB_CONTENT_NODE_T* find_swallowed_erb_end_node(hb_array_T* nodes) {
  if (!nodes) { return NULL; }

  for (size_t i = 0; i < hb_array_size(nodes); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(nodes, i);
    if (!node) { continue; }

    if (node->type == AST_ERB_CONTENT_NODE) {
      AST_ERB_CONTENT_NODE_T* erb = (AST_ERB_CONTENT_NODE_T*) node;
      if (erb->content && erb_content_is_end_keyword(erb->content->value)) { return erb; }
    }

    if (node->type == AST_HTML_OPEN_TAG_NODE) {
      AST_ERB_CONTENT_NODE_T* found = find_swallowed_erb_end_node(((AST_HTML_OPEN_TAG_NODE_T*) node)->children);
      if (found) { return found; }
    }
  }

  return NULL;
}

static AST_NODE_T* transform_erb_block_to_tag_helper(
  AST_ERB_BLOCK_NODE_T* block_node,
  analyze_ruby_context_T* context,
  tag_helper_parse_context_T* parse_context
) {
  if (!block_node || !context || !parse_context) { return NULL; }
  if (!block_node->tag_opening || !block_node->tag_closing) { return NULL; }
  hb_allocator_T* allocator = context->allocator;

  char* tag_name = parse_context->info->tag_name ? hb_allocator_strdup(allocator, parse_context->info->tag_name) : NULL;

  position_T tag_name_start, tag_name_end;
  calculate_tag_name_positions(
    parse_context,
    block_node->base.location.start,
    block_node->base.location.end,
    &tag_name_start,
    &tag_name_end
  );

  hb_array_T* attributes = NULL;
  pm_node_t* link_to_variable_options = NULL;

  if (detect_link_to(parse_context->info->call_node, parse_context->parser) && parse_context->info->call_node->arguments
      && parse_context->info->call_node->arguments->arguments.size == 2) {
    pm_node_t* second_argument = parse_context->info->call_node->arguments->arguments.nodes[1];

    if (second_argument->type != PM_KEYWORD_HASH_NODE && second_argument->type != PM_HASH_NODE
        && second_argument->type != PM_STRING_NODE && second_argument->type != PM_SYMBOL_NODE
        && !is_route_helper_node(second_argument, parse_context->parser)) {
      link_to_variable_options = second_argument;
    }
  }

  bool entry_mode =
    link_to_variable_options
    || (parse_context->info->call_node && call_has_attribute_splat(parse_context->info->call_node, allocator));

  if (parse_context->info->call_node) {
    attributes = extract_helper_attributes_from_call_node(
      parse_context->info->call_node,
      parse_context->prism_source,
      parse_context->source_offsets,
      parse_context->erb_content_offset,
      allocator
    );
  }

  if (attributes && parse_context->matched_handler && parse_context->matched_handler->name
      && (strcmp(parse_context->matched_handler->name, "javascript_include_tag") == 0
          || strcmp(parse_context->matched_handler->name, "javascript_tag") == 0)) {
    resolve_nonce_attribute(attributes, allocator);
  }

  if (detect_link_to(parse_context->info->call_node, parse_context->parser) && parse_context->info->call_node->arguments
      && parse_context->info->call_node->arguments->arguments.size >= 1) {
    pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];
    size_t source_length = first_argument->location.length;
    const char* first_argument_source = (const char*) (parse_context->prism_source + first_argument->location.start);
    char* href = NULL;

    if (first_argument->type != PM_STRING_NODE && !is_route_helper_node(first_argument, parse_context->parser)) {
      href = wrap_in_url_for(first_argument_source, source_length, allocator);
    } else {
      href = hb_allocator_strndup(allocator, first_argument_source, source_length);
    }

    if (href && entry_mode) {
      position_T href_start, href_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &href_start, &href_end);

      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      if (link_to_variable_options) {
        append_variable_options_entry(attributes, link_to_variable_options, parse_context, allocator);
      }

      append_implicit_href_entry(attributes, first_argument, parse_context, href_start, href_end, allocator);
      hb_allocator_dealloc(allocator, href);
      href = NULL;
    }

    if (href) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      position_T href_start, href_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &href_start, &href_end);
      bool href_is_ruby_expression = (first_argument->type != PM_STRING_NODE);

      if (first_argument->type == PM_STRING_NODE) {
        hb_allocator_dealloc(allocator, href);
        pm_string_node_t* string_node = (pm_string_node_t*) first_argument;
        size_t length = pm_string_length(&string_node->unescaped);
        href = hb_allocator_strndup(allocator, (const char*) pm_string_source(&string_node->unescaped), length);
      }

      AST_HTML_ATTRIBUTE_NODE_T* href_attribute =
        create_href_attribute(href, href_is_ruby_expression, href_start, href_end, allocator);

      if (href_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) href_attribute); }

      hb_allocator_dealloc(allocator, href);
    }
  }

  bool turbo_entry_mode = detect_turbo_frame_tag(parse_context->info->call_node, parse_context->parser)
                       && call_has_attribute_splat(parse_context->info->call_node, allocator);

  if (turbo_entry_mode) {
    if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

    prepend_positional_ids_entry(attributes, parse_context, allocator);
  } else if (detect_turbo_frame_tag(parse_context->info->call_node, parse_context->parser)) {
    char* id_value = extract_turbo_frame_tag_id(parse_context->info->call_node, parse_context->parser, allocator);

    if (id_value) {
      if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

      pm_node_t* first_argument = parse_context->info->call_node->arguments->arguments.nodes[0];
      position_T id_start, id_end;
      prism_node_location_to_positions(&first_argument->location, parse_context, &id_start, &id_end);
      bool id_is_ruby_expression = (first_argument->type != PM_STRING_NODE && first_argument->type != PM_SYMBOL_NODE);

      AST_HTML_ATTRIBUTE_NODE_T* id_attribute =
        id_is_ruby_expression ? create_html_attribute_with_ruby_literal("id", id_value, id_start, id_end, allocator)
                              : create_html_attribute_node("id", id_value, id_start, id_end, allocator);

      if (id_attribute) {
        AST_NODE_T* src_node = remove_attribute_by_name(attributes, "src");
        AST_NODE_T* target_node = remove_attribute_by_name(attributes, "target");

        hb_array_pointer_append(attributes, (AST_NODE_T*) id_attribute);

        if (src_node) { hb_array_pointer_append(attributes, src_node); }
        if (target_node) { hb_array_pointer_append(attributes, target_node); }
      }

      hb_allocator_dealloc(allocator, id_value);
    }
  }

  token_T* tag_name_token =
    tag_name ? create_synthetic_token(allocator, tag_name, TOKEN_IDENTIFIER, tag_name_start, tag_name_end) : NULL;

  attributes = wrap_helper_options(
    attributes,
    link_to_variable_options ? link_to_variable_options : helper_options_argument(parse_context->info->call_node),
    NULL,
    parse_context,
    block_node->base.location.start,
    allocator
  );

  hb_array_T* open_tag_children = attributes ? attributes : hb_array_pointer_new(0, allocator);

  AST_ERB_OPEN_TAG_NODE_T* open_tag_node = ast_erb_open_tag_node_init(
    token_copy(block_node->tag_opening, allocator),
    token_copy(block_node->content, allocator),
    token_copy(block_node->tag_closing, allocator),
    tag_name_token,
    open_tag_children,
    block_node->tag_opening->location.start,
    block_node->tag_closing->location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_T* body = block_node->body ? block_node->body : hb_array_pointer_new(0, allocator);
  hb_array_T* element_errors = hb_array_pointer_new(0, allocator);
  AST_NODE_T* close_tag = (AST_NODE_T*) block_node->end_node;
  position_T element_end = block_node->base.location.end;

  bool is_void = tag_name && is_void_element(hb_string_from_c_string(tag_name)) && parse_context->matched_handler
              && parse_context->matched_handler->name
              && (string_equals(parse_context->matched_handler->name, "tag")
                  || string_equals(parse_context->matched_handler->name, "content_tag")
                  || string_equals(parse_context->matched_handler->name, "image_tag"));

  if (is_void) {
    hb_buffer_T helper_name_buffer;
    hb_buffer_init(&helper_name_buffer, 64, allocator);

    if (string_equals(parse_context->matched_handler->name, "tag")) {
      hb_buffer_append(&helper_name_buffer, "tag.");
      hb_buffer_append(&helper_name_buffer, tag_name);
    } else {
      hb_buffer_append(&helper_name_buffer, parse_context->matched_handler->name);
      hb_buffer_append(&helper_name_buffer, " :");
      hb_buffer_append(&helper_name_buffer, tag_name);
    }

    hb_string_T helper_name = hb_string_from_c_string(hb_buffer_value(&helper_name_buffer));

    append_void_element_content_error(
      tag_name_token,
      helper_name,
      hb_string("a block"),
      block_node->base.location.start,
      block_node->base.location.end,
      allocator,
      &element_errors,
      context->options
    );

    hb_buffer_free(&helper_name_buffer);
  }

  if (tag_name && parser_is_foreign_content_tag(hb_string_from_c_string(tag_name)) && context->source
      && block_node->body && hb_array_size(block_node->body) > 0) {
    size_t start_offset = block_node->tag_closing->range.to;
    size_t end_offset = 0;

    if (block_node->end_node && block_node->end_node->tag_opening) {
      end_offset = block_node->end_node->tag_opening->range.from;
    } else {
      AST_ERB_CONTENT_NODE_T* swallowed_end = find_swallowed_erb_end_node(block_node->body);

      if (swallowed_end && swallowed_end->tag_opening) {
        end_offset = swallowed_end->tag_opening->range.from;

        AST_ERB_END_NODE_T* end_node = ast_erb_end_node_init(
          token_copy(swallowed_end->tag_opening, allocator),
          token_copy(swallowed_end->content, allocator),
          token_copy(swallowed_end->tag_closing, allocator),
          swallowed_end->base.location.start,
          swallowed_end->base.location.end,
          hb_array_pointer_new(0, allocator),
          allocator
        );

        close_tag = (AST_NODE_T*) end_node;
        element_end = close_tag->location.end;
      }
    }

    if (end_offset > start_offset) {
      position_T body_start = block_node->tag_closing->location.end;

      size_t content_length = end_offset - start_offset;
      char* raw_copy = hb_allocator_strndup(allocator, context->source + start_offset, content_length);

      parser_options_T body_options = HERB_DEFAULT_PARSER_OPTIONS;
      body_options.html = false;
      body_options.analyze = false;
      body_options.strict = false;
      body_options.start_line = body_start.line;
      body_options.start_column = body_start.column;

      AST_DOCUMENT_NODE_T* body_document = herb_parse(raw_copy, &body_options, allocator);

      body = body_document->children;
      body_document->children = NULL;

      ast_node_free((AST_NODE_T*) body_document, allocator);

      for (size_t index = 0; index < hb_array_size(body); index++) {
        ast_node_rebase_tokens(
          hb_array_pointer_get(body, index),
          raw_copy,
          context->source + start_offset,
          content_length
        );
      }

      hb_allocator_dealloc(allocator, raw_copy);
    }
  }

  if (body == block_node->body) { block_node->body = NULL; }
  if (!is_void && close_tag == (AST_NODE_T*) block_node->end_node) { block_node->end_node = NULL; }

  AST_HTML_ELEMENT_NODE_T* element = ast_html_element_node_init(
    (AST_NODE_T*) open_tag_node,
    token_copy(tag_name_token, allocator),
    body,
    is_void ? NULL : close_tag,
    is_void,
    parse_context->matched_handler->source,
    block_node->base.location.start,
    element_end,
    element_errors,
    allocator
  );

  hb_allocator_dealloc(allocator, tag_name);
  return (AST_NODE_T*) element;
}

static AST_NODE_T* transform_link_to_helper(
  AST_ERB_CONTENT_NODE_T* erb_node,
  analyze_ruby_context_T* context,
  tag_helper_parse_context_T* parse_context
) {
  if (!erb_node || !context || !parse_context) { return NULL; }
  hb_allocator_T* allocator = context->allocator;
  tag_helper_info_T* info = parse_context->info;

  char* href = extract_link_to_href(info->call_node, parse_context->parser, allocator);

  hb_array_T* attributes = NULL;
  pm_arguments_node_t* link_arguments = info->call_node->arguments;
  bool has_inline_block = info->call_node->block && info->call_node->block->type == PM_BLOCK_NODE;

  bool second_arg_is_hash = link_arguments && link_arguments->arguments.size == 2
                         && (link_arguments->arguments.nodes[1]->type == PM_KEYWORD_HASH_NODE
                             || link_arguments->arguments.nodes[1]->type == PM_HASH_NODE);
  bool keyword_hash_is_url = !has_inline_block && second_arg_is_hash;
  pm_node_t* variable_options = NULL;

  if (has_inline_block && link_arguments && link_arguments->arguments.size >= 2) {
    pm_node_t* second_arg = link_arguments->arguments.nodes[1];

    if (second_arg->type != PM_KEYWORD_HASH_NODE && second_arg->type != PM_HASH_NODE
        && second_arg->type != PM_STRING_NODE && second_arg->type != PM_SYMBOL_NODE) {
      variable_options = second_arg;
    }
  }

  bool entry_mode = variable_options || (!keyword_hash_is_url && call_has_attribute_splat(info->call_node, allocator));

  if (!keyword_hash_is_url) {
    attributes = extract_helper_attributes_from_call_node(
      info->call_node,
      parse_context->prism_source,
      parse_context->source_offsets,
      parse_context->erb_content_offset,
      allocator
    );
  }

  if (!attributes) { attributes = hb_array_pointer_new(4, allocator); }

  if (variable_options) { append_variable_options_entry(attributes, variable_options, parse_context, allocator); }

  if (entry_mode) {
    pm_node_t* href_argument = NULL;

    if (has_inline_block && link_arguments->arguments.size >= 1) {
      href_argument = link_arguments->arguments.nodes[0];
    } else if (link_arguments->arguments.size >= 2) {
      href_argument = link_arguments->arguments.nodes[1];
    }

    if (href_argument) {
      position_T href_start, href_end;
      prism_node_location_to_positions(&href_argument->location, parse_context, &href_start, &href_end);

      append_implicit_href_entry(attributes, href_argument, parse_context, href_start, href_end, allocator);
    }
  }

  // `method:` implies `rel="nofollow"`
  bool has_data_method = false;
  hb_string_T data_method_string = hb_string("data-method");

  for (size_t i = 0; i < hb_array_size(attributes); i++) {
    AST_NODE_T* node = (AST_NODE_T*) hb_array_pointer_get(attributes, i);

    if (node->type != AST_HTML_ATTRIBUTE_NODE) { continue; }

    AST_HTML_ATTRIBUTE_NODE_T* attribute = (AST_HTML_ATTRIBUTE_NODE_T*) node;

    if (!attribute->name || !attribute->name->children || !hb_array_size(attribute->name->children)) { continue; }

    AST_LITERAL_NODE_T* literal = (AST_LITERAL_NODE_T*) hb_array_pointer_get(attribute->name->children, 0);

    if (hb_string_equals(literal->content, data_method_string)) {
      has_data_method = true;
      break;
    }
  }

  if (has_data_method) {
    position_T rel_position = erb_node->base.location.start;

    AST_HTML_ATTRIBUTE_NODE_T* rel_attribute =
      create_html_attribute_node("rel", "nofollow", rel_position, rel_position, allocator);

    if (rel_attribute) { hb_array_pointer_append(attributes, rel_attribute); }
  }

  char* href_for_body = NULL;
  bool href_for_body_is_ruby_expression = false;

  if (href && entry_mode) {
    if (!info->content) {
      pm_node_t* url_argument = NULL;

      if (has_inline_block && link_arguments->arguments.size >= 1) {
        url_argument = link_arguments->arguments.nodes[0];
      } else if (link_arguments->arguments.size >= 1) {
        url_argument = link_arguments->arguments.nodes[link_arguments->arguments.size >= 2 ? 1 : 0];
      }

      href_for_body = hb_allocator_strdup(allocator, href);
      href_for_body_is_ruby_expression = !url_argument || url_argument->type != PM_STRING_NODE;
    }

    hb_allocator_dealloc(allocator, href);
    href = NULL;
  }

  if (href) {
    position_T href_start = erb_node->content->location.start;
    position_T href_end = href_start;
    bool href_is_ruby_expression = true;

    if (info->call_node && info->call_node->arguments) {
      pm_arguments_node_t* arguments = info->call_node->arguments;
      pm_node_t* href_argument = NULL;

      if (has_inline_block) {
        if (arguments->arguments.size >= 1) {
          href_argument = arguments->arguments.nodes[0];
          href_is_ruby_expression = (href_argument->type != PM_STRING_NODE);
        }
      } else if (arguments->arguments.size >= 2) {
        href_argument = arguments->arguments.nodes[1];
        href_is_ruby_expression = (href_argument->type != PM_STRING_NODE);
      } else if (arguments->arguments.size == 1) {
        href_argument = arguments->arguments.nodes[0];
        href_is_ruby_expression = true;
      }

      if (href_argument) {
        prism_node_location_to_positions(&href_argument->location, parse_context, &href_start, &href_end);
      }
    }

    AST_HTML_ATTRIBUTE_NODE_T* href_attribute =
      create_href_attribute(href, href_is_ruby_expression, href_start, href_end, allocator);

    if (href_attribute) { hb_array_pointer_append(attributes, (AST_NODE_T*) href_attribute); }
    if (!info->content) {
      href_for_body = hb_allocator_strdup(allocator, href);
      href_for_body_is_ruby_expression = href_is_ruby_expression;
    }

    hb_allocator_dealloc(allocator, href);
  }

  position_T tag_name_start, tag_name_end;
  calculate_tag_name_positions(
    parse_context,
    erb_node->base.location.start,
    erb_node->base.location.end,
    &tag_name_start,
    &tag_name_end
  );

  token_T* tag_name_token = create_synthetic_token(allocator, "a", TOKEN_IDENTIFIER, tag_name_start, tag_name_end);

  attributes = wrap_helper_options(
    attributes,
    variable_options ? variable_options : helper_options_argument(info->call_node),
    !has_inline_block && info->content && link_arguments && link_arguments->arguments.size >= 1
        && link_arguments->arguments.nodes[0]->type != PM_STRING_NODE
      ? info->content
      : NULL,
    parse_context,
    erb_node->base.location.start,
    allocator
  );

  AST_ERB_OPEN_TAG_NODE_T* open_tag_node = ast_erb_open_tag_node_init(
    token_copy(erb_node->tag_opening, allocator),
    token_copy(erb_node->content, allocator),
    token_copy(erb_node->tag_closing, allocator),
    tag_name_token,
    attributes,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  hb_array_T* body = hb_array_pointer_new(1, allocator);

  if (info->content) {
    bool content_is_ruby_expression = false;

    if (has_inline_block && info->call_node->block && info->call_node->block->type == PM_BLOCK_NODE) {
      pm_block_node_t* block_node = (pm_block_node_t*) info->call_node->block;

      if (block_node->body && block_node->body->type == PM_STATEMENTS_NODE) {
        pm_statements_node_t* statements = (pm_statements_node_t*) block_node->body;

        if (statements->body.size == 1) {
          content_is_ruby_expression = (statements->body.nodes[0]->type != PM_STRING_NODE);
        }
      }
    } else if (info->call_node && info->call_node->arguments && info->call_node->arguments->arguments.size >= 1) {
      pm_node_t* first_argument = info->call_node->arguments->arguments.nodes[0];
      content_is_ruby_expression = (first_argument->type != PM_STRING_NODE);
    }

    append_body_content_node(
      body,
      info->content,
      content_is_ruby_expression,
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator
    );
  } else if (href_for_body) {
    append_body_content_node(
      body,
      href_for_body,
      href_for_body_is_ruby_expression,
      erb_node->base.location.start,
      erb_node->base.location.end,
      allocator
    );

    hb_allocator_dealloc(allocator, href_for_body);
  }

  AST_HTML_VIRTUAL_CLOSE_TAG_NODE_T* virtual_close = ast_html_virtual_close_tag_node_init(
    token_copy(tag_name_token, allocator),
    erb_node->base.location.end,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );

  return (AST_NODE_T*) ast_html_element_node_init(
    (AST_NODE_T*) open_tag_node,
    token_copy(tag_name_token, allocator),
    body,
    (AST_NODE_T*) virtual_close,
    false,
    parse_context->matched_handler->source,
    erb_node->base.location.start,
    erb_node->base.location.end,
    hb_array_pointer_new(0, allocator),
    allocator
  );
}

static bool replace_node_with_nodes(
  hb_array_T* array,
  size_t index,
  const hb_array_T* nodes,
  hb_allocator_T* allocator
) {
  hb_array_T replaced;

  if (!hb_array_pointer_init(&replaced, hb_array_size(array) - 1 + hb_array_size(nodes), allocator)) { return false; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    if (i != index) {
      hb_array_pointer_append(&replaced, hb_array_pointer_get(array, i));
      continue;
    }

    for (size_t j = 0; j < hb_array_size(nodes); j++) {
      hb_array_pointer_append(&replaced, hb_array_pointer_get(nodes, j));
    }
  }

  AST_NODE_T* node = hb_array_pointer_get(array, index);

  hb_array_replace_contents(array, &replaced);
  ast_node_free(node, allocator);

  return true;
}

static size_t expand_node(hb_array_T* array, size_t index, hb_array_T* nodes, hb_allocator_T* allocator) {
  size_t last_index = index;

  if (hb_array_size(nodes) > 0) {
    if (replace_node_with_nodes(array, index, nodes, allocator)) {
      last_index = index + hb_array_size(nodes) - 1;
    } else {
      for (size_t i = 0; i < hb_array_size(nodes); i++) {
        ast_node_free(hb_array_pointer_get(nodes, i), allocator);
      }
    }
  }

  hb_array_free(&nodes);

  return last_index;
}

void transform_tag_helper_array(hb_array_T* array, analyze_ruby_context_T* context) {
  if (!array || !context) { return; }

  for (size_t i = 0; i < hb_array_size(array); i++) {
    AST_NODE_T* child = hb_array_pointer_get(array, i);
    if (!child) { continue; }

    AST_NODE_T* replacement = NULL;

    if (child->type == AST_ERB_BLOCK_NODE) {
      AST_ERB_BLOCK_NODE_T* block_node = (AST_ERB_BLOCK_NODE_T*) child;

      if (token_is_escaped_erb_tag_opening(block_node->tag_opening)) { continue; }

      if (block_node->tag_opening && !hb_string_is_empty(block_node->tag_opening->value)) {
        if (!hb_string_contains_character(block_node->tag_opening->value, '=')) { continue; }
      }

      token_T* block_content = block_node->content;

      if (block_content && !hb_string_is_empty(block_content->value) && may_call_tag_helper(block_content->value)) {
        char* block_string = hb_string_to_c_string_using_malloc(block_content->value);
        size_t erb_content_offset = source_offsets_offset_at(context->source_offsets, block_content->location.start);

        tag_helper_parse_context_T* parse_context = parse_tag_helper_content(
          block_string,
          context->source_offsets,
          erb_content_offset,
          context,
          context->allocator
        );

        if (parse_context) {
          replacement = transform_erb_block_to_tag_helper(block_node, context, parse_context);
          free_tag_helper_parse_context(parse_context);
        }

        free(block_string);
      }
    } else if (child->type == AST_ERB_CONTENT_NODE) {
      AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) child;
      token_T* tag_opening = erb_node->tag_opening;

      if (token_is_escaped_erb_tag_opening(tag_opening)) { continue; }

      if (tag_opening && !hb_string_is_empty(tag_opening->value)) {
        if (hb_string_contains_character(tag_opening->value, '#')) { continue; }
        if (!hb_string_contains_character(tag_opening->value, '=')) { continue; }
      }

      token_T* erb_content = erb_node->content;

      if (erb_content && !hb_string_is_empty(erb_content->value) && may_call_tag_helper(erb_content->value)) {
        char* erb_string = hb_string_to_c_string_using_malloc(erb_content->value);
        size_t erb_content_offset = source_offsets_offset_at(context->source_offsets, erb_content->location.start);

        tag_helper_parse_context_T* parse_context = parse_tag_helper_content(
          erb_string,
          context->source_offsets,
          erb_content_offset,
          context,
          context->allocator
        );

        if (parse_context) {
          bool is_multi_source_asset_tag = (strcmp(parse_context->matched_handler->name, "javascript_include_tag") == 0
                                            || strcmp(parse_context->matched_handler->name, "stylesheet_link_tag") == 0)
                                        && parse_context->info->call_node
                                        && count_asset_tag_sources(parse_context->info->call_node) > 1;

          if (is_multi_source_asset_tag) {
            hb_array_T* multi = strcmp(parse_context->matched_handler->name, "stylesheet_link_tag") == 0
                                ? transform_stylesheet_link_tag_multi_source(erb_node, context, parse_context)
                                : transform_javascript_include_tag_multi_source(erb_node, context, parse_context);

            i = expand_node(array, i, multi, context->allocator);
          } else if (strcmp(parse_context->matched_handler->name, "link_to") == 0) {
            replacement = transform_link_to_helper(erb_node, context, parse_context);
          } else if (string_equals(parse_context->matched_handler->name, "tag") && parse_context->info->tag_name
                     && string_equals(parse_context->info->tag_name, "attributes")) {
            hb_array_T* attributes = NULL;

            if (parse_context->info->call_node) {
              attributes = extract_html_attributes_from_call_node(
                parse_context->info->call_node,
                parse_context->prism_source,
                parse_context->source_offsets,
                parse_context->erb_content_offset,
                context->allocator
              );
            }

            i = expand_node(array, i, attributes, context->allocator);
          } else {
            replacement = transform_tag_helper_with_attributes(erb_node, context, parse_context);
          }

          free_tag_helper_parse_context(parse_context);
        }

        free(erb_string);
      }
    } else if (child->type == AST_HTML_ATTRIBUTE_NODE) {
      AST_HTML_ATTRIBUTE_NODE_T* attribute_node = (AST_HTML_ATTRIBUTE_NODE_T*) child;

      if (attribute_node->name && !attribute_node->equals && !attribute_node->value && attribute_node->name->children
          && hb_array_size(attribute_node->name->children) == 1) {
        AST_NODE_T* name_child = hb_array_pointer_get(attribute_node->name->children, 0);

        if (name_child && name_child->type == AST_ERB_CONTENT_NODE) {
          AST_ERB_CONTENT_NODE_T* erb_node = (AST_ERB_CONTENT_NODE_T*) name_child;
          token_T* erb_content = erb_node->content;

          if (erb_content && !hb_string_is_empty(erb_content->value) && may_call_tag_helper(erb_content->value)) {
            char* erb_string = hb_string_to_c_string_using_malloc(erb_content->value);
            size_t erb_content_offset = source_offsets_offset_at(context->source_offsets, erb_content->location.start);

            tag_helper_parse_context_T* parse_context = parse_tag_helper_content(
              erb_string,
              context->source_offsets,
              erb_content_offset,
              context,
              context->allocator
            );

            if (parse_context && string_equals(parse_context->matched_handler->name, "tag")
                && parse_context->info->tag_name && string_equals(parse_context->info->tag_name, "attributes")) {
              hb_array_T* attributes = NULL;

              if (parse_context->info->call_node) {
                attributes = extract_html_attributes_from_call_node(
                  parse_context->info->call_node,
                  parse_context->prism_source,
                  parse_context->source_offsets,
                  parse_context->erb_content_offset,
                  context->allocator
                );
              }

              i = expand_node(array, i, attributes, context->allocator);

              free_tag_helper_parse_context(parse_context);
            } else if (parse_context) {
              free_tag_helper_parse_context(parse_context);
            }

            free(erb_string);
          }
        }
      }
    }

    if (replacement) {
      position_T replacement_end = replacement->location.end;
      position_T original_end = child->location.end;
      bool has_trailing = replacement_end.line != original_end.line || replacement_end.column != original_end.column;

      if (has_trailing && context->source && child->type == AST_ERB_BLOCK_NODE) {
        AST_HTML_ELEMENT_NODE_T* element = (AST_HTML_ELEMENT_NODE_T*) replacement;

        if (replacement->type == AST_ERB_IF_NODE) {
          AST_ERB_IF_NODE_T* if_node = (AST_ERB_IF_NODE_T*) replacement;

          if (if_node->statements && hb_array_size(if_node->statements) > 0) {
            element = (AST_HTML_ELEMENT_NODE_T*) hb_array_pointer_get(if_node->statements, 0);
          }
        } else if (replacement->type == AST_ERB_UNLESS_NODE) {
          AST_ERB_UNLESS_NODE_T* unless_node = (AST_ERB_UNLESS_NODE_T*) replacement;

          if (unless_node->statements && hb_array_size(unless_node->statements) > 0) {
            element = (AST_HTML_ELEMENT_NODE_T*) hb_array_pointer_get(unless_node->statements, 0);
          }
        }

        if (element->close_tag && element->close_tag->type == AST_ERB_END_NODE
            && ((AST_ERB_END_NODE_T*) element->close_tag)->tag_closing) {
          AST_ERB_END_NODE_T* close_erb = (AST_ERB_END_NODE_T*) element->close_tag;
          size_t trailing_start = close_erb->tag_closing->range.to;
          size_t source_length = strlen(context->source);
          size_t trailing_end = trailing_start;

          while (trailing_end < source_length) {
            position_T position = position_from_source_with_offset(context->source, trailing_end);

            if (position.line > original_end.line
                || (position.line == original_end.line && position.column >= original_end.column)) {
              break;
            }

            trailing_end++;
          }

          if (trailing_end > trailing_start) {
            hb_string_T trailing_content =
              hb_string_from_data(context->source + trailing_start, trailing_end - trailing_start);
            AST_HTML_TEXT_NODE_T* trailing_text = ast_html_text_node_init(
              trailing_content,
              replacement_end,
              original_end,
              hb_array_pointer_new(0, context->allocator),
              context->allocator
            );

            hb_array_T nodes;
            hb_array_pointer_init(&nodes, 2, context->allocator);

            bool replaced = trailing_text && hb_array_pointer_append(&nodes, replacement)
                         && hb_array_pointer_append(&nodes, trailing_text)
                         && replace_node_with_nodes(array, i, &nodes, context->allocator);

            hb_array_deinit(&nodes);

            if (replaced) {
              i++;
              continue;
            }

            ast_node_free((AST_NODE_T*) trailing_text, context->allocator);
          }
        }
      }

      hb_array_pointer_set(array, i, replacement);
      ast_node_free(child, context->allocator);
    }
  }
}

void transform_tag_helper_blocks(const AST_NODE_T* node, analyze_ruby_context_T* context) {
  if (!node || !context) { return; }

  switch (node->type) {
    case AST_DOCUMENT_NODE: transform_tag_helper_array(((AST_DOCUMENT_NODE_T*) node)->children, context); break;
    case AST_HTML_ELEMENT_NODE: transform_tag_helper_array(((AST_HTML_ELEMENT_NODE_T*) node)->body, context); break;
    case AST_HTML_CONDITIONAL_ELEMENT_NODE:
      transform_tag_helper_array(((AST_HTML_CONDITIONAL_ELEMENT_NODE_T*) node)->body, context);
      break;
    case AST_HTML_OPEN_TAG_NODE:
      transform_tag_helper_array(((AST_HTML_OPEN_TAG_NODE_T*) node)->children, context);
      break;
    case AST_HTML_ATTRIBUTE_VALUE_NODE:
      transform_tag_helper_array(((AST_HTML_ATTRIBUTE_VALUE_NODE_T*) node)->children, context);
      break;
    case AST_ERB_BLOCK_NODE: transform_tag_helper_array(((AST_ERB_BLOCK_NODE_T*) node)->body, context); break;
    case AST_ERB_ITERATION_BLOCK_NODE:
      transform_tag_helper_array(((AST_ERB_ITERATION_BLOCK_NODE_T*) node)->body, context);
      break;
    case AST_ERB_IF_NODE: transform_tag_helper_array(((AST_ERB_IF_NODE_T*) node)->statements, context); break;
    case AST_ERB_ELSE_NODE: transform_tag_helper_array(((AST_ERB_ELSE_NODE_T*) node)->statements, context); break;
    case AST_ERB_UNLESS_NODE: transform_tag_helper_array(((AST_ERB_UNLESS_NODE_T*) node)->statements, context); break;
    case AST_ERB_CASE_NODE:
      transform_tag_helper_array(((AST_ERB_CASE_NODE_T*) node)->children, context);
      transform_tag_helper_array(((AST_ERB_CASE_NODE_T*) node)->conditions, context);
      break;
    case AST_ERB_CASE_MATCH_NODE:
      transform_tag_helper_array(((AST_ERB_CASE_MATCH_NODE_T*) node)->children, context);
      transform_tag_helper_array(((AST_ERB_CASE_MATCH_NODE_T*) node)->conditions, context);
      break;
    case AST_ERB_WHEN_NODE: transform_tag_helper_array(((AST_ERB_WHEN_NODE_T*) node)->statements, context); break;
    case AST_ERB_WHILE_NODE: transform_tag_helper_array(((AST_ERB_WHILE_NODE_T*) node)->statements, context); break;
    case AST_ERB_UNTIL_NODE: transform_tag_helper_array(((AST_ERB_UNTIL_NODE_T*) node)->statements, context); break;
    case AST_ERB_FOR_NODE: transform_tag_helper_array(((AST_ERB_FOR_NODE_T*) node)->statements, context); break;
    case AST_ERB_BEGIN_NODE: transform_tag_helper_array(((AST_ERB_BEGIN_NODE_T*) node)->statements, context); break;
    case AST_ERB_RESCUE_NODE: transform_tag_helper_array(((AST_ERB_RESCUE_NODE_T*) node)->statements, context); break;
    case AST_ERB_ENSURE_NODE: transform_tag_helper_array(((AST_ERB_ENSURE_NODE_T*) node)->statements, context); break;
    case AST_ERB_IN_NODE: transform_tag_helper_array(((AST_ERB_IN_NODE_T*) node)->statements, context); break;
    default: break;
  }
}

bool transform_tag_helper_nodes(const AST_NODE_T* node, void* data) {
  analyze_ruby_context_T* context = (analyze_ruby_context_T*) data;

  transform_tag_helper_blocks(node, context);

  herb_visit_child_nodes(node, transform_tag_helper_nodes, data);

  return false;
}
