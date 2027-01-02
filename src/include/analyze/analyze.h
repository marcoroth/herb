#ifndef HERB_ANALYZE_H
#define HERB_ANALYZE_H

#include "../ast/ast_nodes.h"
#include "../lib/hb_allocator.h"
#include "../lib/hb_array.h"
#include "../lib/hb_buffer.h"
#include "../location/source_offsets.h"
#include "../parser/parser.h"
#include "analyzed_ruby.h"

typedef struct EXTRACTED_RUBY_LOCAL_READ_STRUCT {
  uint32_t start;
  uint32_t end;
  pm_constant_id_t name;
} extracted_ruby_local_read_T;

typedef struct EXTRACTED_RUBY_STRUCT {
  hb_buffer_T buffer;
  pm_arena_t* arena;
  pm_options_t* options;
  pm_parser_t* parser;
  pm_node_t* root;
  extracted_ruby_local_read_T* local_reads;
  size_t local_read_count;
  bool local_reads_collected;
} extracted_ruby_T;

typedef struct ANALYZE_RUBY_CONTEXT_STRUCT {
  AST_DOCUMENT_NODE_T* document;
  AST_NODE_T* parent;
  extracted_ruby_T* extracted_ruby;
  hb_allocator_T* allocator;
  const char* source;
  const source_offsets_T* source_offsets;
  bool found_strict_locals;
  const parser_options_T* options;
} analyze_ruby_context_T;

typedef struct {
  int loop_depth;
  int rescue_depth;
  hb_allocator_T* allocator;
  const parser_options_T* options;
} invalid_erb_context_T;

void herb_analyze_parse_errors(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const extracted_ruby_T* extracted_ruby,
  const source_offsets_T* source_offsets,
  const parser_options_T* options,
  hb_allocator_T* allocator
);
void herb_analyze_parse_tree(
  AST_DOCUMENT_NODE_T* document,
  const char* source,
  const lexer_erb_tokens_T* erb_tokens,
  const parser_options_T* options,
  hb_allocator_T* allocator
);

hb_array_T* get_node_children_array(const AST_NODE_T* node);
hb_array_T* rewrite_node_array(AST_NODE_T* node, hb_array_T* array, analyze_ruby_context_T* context);
bool transform_erb_nodes(const AST_NODE_T* node, void* data);

#endif
