#include "../../include/analyze/action_view/tag_helper_node_builders.h"
#include "../../include/ast/ast_nodes.h"
#include "../../include/lib/hb_allocator.h"
#include "../../include/lib/hb_array.h"
#include "../../include/lib/hb_string.h"
#include "../../include/visitor.h"

#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

static const hb_string_T CDATA_END = HB_STRING_LITERAL("]]>");
static const hb_string_T ESCAPED_CDATA_END = HB_STRING_LITERAL("]]]]><![CDATA[>");

static bool cdata_end_at(hb_string_T content, uint32_t index) {
  return index + CDATA_END.length <= content.length
      && memcmp(content.data + index, CDATA_END.data, CDATA_END.length) == 0;
}

static void escape_cdata_end(hb_string_T* content, hb_allocator_T* allocator) {
  size_t count = 0;

  for (uint32_t index = 0; index < content->length; index++) {
    if (cdata_end_at(*content, index)) {
      count++;
      index += CDATA_END.length - 1;
    }
  }

  if (count == 0) { return; }

  size_t length = content->length + count * (ESCAPED_CDATA_END.length - CDATA_END.length);
  char* escaped = hb_allocator_alloc(allocator, length + 1);
  size_t position = 0;

  for (uint32_t index = 0; index < content->length; index++) {
    if (cdata_end_at(*content, index)) {
      memcpy(escaped + position, ESCAPED_CDATA_END.data, ESCAPED_CDATA_END.length);
      position += ESCAPED_CDATA_END.length;
      index += CDATA_END.length - 1;
    } else {
      escaped[position++] = content->data[index];
    }
  }

  escaped[length] = '\0';

  hb_allocator_dealloc(allocator, content->data);
  *content = hb_string_from_data(escaped, length);
}

static bool escape_cdata_end_visitor(const AST_NODE_T* node, void* data) {
  hb_allocator_T* allocator = (hb_allocator_T*) data;

  if (node->type == AST_HTML_TEXT_NODE) {
    escape_cdata_end(&((AST_HTML_TEXT_NODE_T*) node)->content, allocator);
    return false;
  }

  if (node->type == AST_LITERAL_NODE) {
    escape_cdata_end(&((AST_LITERAL_NODE_T*) node)->content, allocator);
    return false;
  }

  return true;
}

bool wrap_javascript_tag_body_visitor(const AST_NODE_T* node, void* data) {
  hb_allocator_T* allocator = (hb_allocator_T*) data;

  if (node == NULL || node->type != AST_HTML_ELEMENT_NODE) { return true; }

  AST_HTML_ELEMENT_NODE_T* element = (AST_HTML_ELEMENT_NODE_T*) node;

  if (!hb_string_equals(element->element_source, hb_string("ActionView::Helpers::JavaScriptHelper#javascript_tag"))) {
    return true;
  }

  if (element->body == NULL) { element->body = hb_array_init(1, allocator); }

  for (size_t i = 0; i < hb_array_size(element->body); i++) {
    AST_NODE_T* child = (AST_NODE_T*) hb_array_get(element->body, i);
    if (child && child->type == AST_CDATA_NODE) { return false; }
  }

  hb_array_T* cdata_children = hb_array_init(hb_array_size(element->body), allocator);

  for (size_t i = 0; i < hb_array_size(element->body); i++) {
    hb_array_append(cdata_children, hb_array_get(element->body, i));
  }

  for (size_t i = 0; i < hb_array_size(cdata_children); i++) {
    herb_visit_node((AST_NODE_T*) hb_array_get(cdata_children, i), escape_cdata_end_visitor, allocator);
  }

  AST_CDATA_NODE_T* cdata_node =
    create_javascript_cdata_node(cdata_children, element->base.location.start, element->base.location.end, allocator);

  element->body->size = 0;
  hb_array_append(element->body, (AST_NODE_T*) cdata_node);

  return false;
}
