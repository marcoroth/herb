#include "../include/validate/attributes.h"
#include "../include/ast/ast_node.h"
#include "../include/ast/ast_nodes.h"
#include "../include/lexer/token_struct.h"
#include "../include/lib/hb_allocator.h"
#include "../include/lib/hb_array.h"
#include "../include/lib/hb_buffer.h"
#include "../include/lib/hb_string.h"
#include "../include/location/location.h"
#include "../include/util/html_attributes.h"
#include "../include/util/html_element_info.h"
#include "../include/util/string_distance.h"
#include "../include/util/utf8.h"
#include "../include/visitor.h"
#include "../include/warnings.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define MAX_ELEMENT_NAMES 64
#define MAX_LISTED_NAMES 8
#define MAX_VALUE_LENGTH 60
#define MESSAGE_CAPACITY 128

typedef struct {
  hb_array_T* warnings;
  hb_allocator_T* allocator;
  hb_string_T tag_name;
} validation_context_T;

static bool is_digit(char character) {
  return character >= '0' && character <= '9';
}

static bool is_letter(char character) {
  return (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z');
}

static bool has_only_letters(hb_string_T string) {
  for (uint32_t i = 0; i < string.length; i++) {
    if (!is_letter(string.data[i])) { return false; }
  }

  return true;
}

static bool is_event_handler(hb_string_T name) {
  return name.length > 2 && hb_string_equals_case_insensitive(hb_string_truncate(name, 2), hb_string("on"));
}

static uint32_t skip_digits(hb_string_T string, uint32_t index) {
  while (index < string.length && is_digit(string.data[index])) {
    index++;
  }

  return index;
}

static bool is_sign(hb_string_T string, uint32_t index) {
  return index < string.length && (string.data[index] == '-' || string.data[index] == '+');
}

static bool is_integer(hb_string_T value) {
  uint32_t start = is_sign(value, 0) ? 1 : 0;

  return start < value.length && skip_digits(value, start) == value.length;
}

static bool is_number(hb_string_T value) {
  uint32_t start = is_sign(value, 0) ? 1 : 0;
  uint32_t index = skip_digits(value, start);
  bool has_digits = index > start;

  if (index < value.length && value.data[index] == '.') {
    uint32_t fraction = index + 1;

    index = skip_digits(value, fraction);
    if (index == fraction) { return false; }

    has_digits = true;
  }

  if (!has_digits) { return false; }

  if (index < value.length && (value.data[index] == 'e' || value.data[index] == 'E')) {
    uint32_t exponent = index + 1;

    if (is_sign(value, exponent)) { exponent++; }

    index = skip_digits(value, exponent);
    if (index == exponent) { return false; }
  }

  return index == value.length;
}

static bool takes_integer(const html_attribute_T* attribute) {
  return hb_string_equals(attribute->value_type, hb_string("integer"));
}

static bool is_valid_value(const html_attribute_T* attribute, hb_string_T value) {
  if (attribute->type == HTML_ATTRIBUTE_TYPE_NUMBER) {
    hb_string_T trimmed = hb_string_trim(value);

    return takes_integer(attribute) ? is_integer(trimmed) : is_number(trimmed);
  }

  if (attribute->type == HTML_ATTRIBUTE_TYPE_ENUM) {
    for (size_t i = 0; i < attribute->values_count; i++) {
      if (hb_string_equals_case_insensitive(attribute->values[i], value)) { return true; }
    }

    return false;
  }

  return true;
}

static bool is_email_quote(hb_string_T tag_name, hb_string_T attribute_name) {
  return hb_string_equals_case_insensitive(tag_name, hb_string("blockquote"))
      && hb_string_equals_case_insensitive(attribute_name, hb_string("type"));
}

static bool is_foreign_root(hb_string_T tag_name) {
  return hb_string_equals_case_insensitive(tag_name, hb_string("svg"))
      || hb_string_equals_case_insensitive(tag_name, hb_string("math"));
}

static bool has_own_rule(hb_string_T attribute_name) {
  return hb_string_equals_case_insensitive(attribute_name, hb_string("aria-level"));
}

herb_attribute_verdict_T herb_check_attribute(
  hb_string_T tag_name,
  hb_string_T attribute_name,
  herb_attribute_value_kind_T value_kind,
  hb_string_T value
) {
  if (hb_string_is_empty(attribute_name) || !html_element_info_find(tag_name)) { return HERB_ATTRIBUTE_UNDETERMINED; }
  if (is_foreign_root(tag_name) || is_event_handler(attribute_name)) { return HERB_ATTRIBUTE_UNDETERMINED; }

  const html_attribute_T* attribute = html_attribute_find(tag_name, attribute_name);

  if (!attribute) {
    if (is_email_quote(tag_name, attribute_name)) { return HERB_ATTRIBUTE_UNDETERMINED; }
    if (html_attribute_element_names(attribute_name, NULL, 0) > 0) { return HERB_ATTRIBUTE_MISPLACED; }

    return has_only_letters(attribute_name) ? HERB_ATTRIBUTE_UNKNOWN : HERB_ATTRIBUTE_UNDETERMINED;
  }

  if (value_kind == HERB_ATTRIBUTE_VALUE_DYNAMIC || has_own_rule(attribute_name)) {
    return HERB_ATTRIBUTE_UNDETERMINED;
  }

  if (value_kind == HERB_ATTRIBUTE_VALUE_NONE) { value = HB_STRING_EMPTY; }
  if (hb_string_contains_character(value, '&')) { return HERB_ATTRIBUTE_UNDETERMINED; }

  return is_valid_value(attribute, value) ? HERB_ATTRIBUTE_VALID : HERB_ATTRIBUTE_INVALID_VALUE;
}

static void consider_attributes(closest_match_T* closest, const html_attribute_T* attributes, size_t count) {
  for (size_t i = 0; i < count; i++) {
    if (!attributes[i].deprecated) { closest_match_consider(closest, attributes[i].name); }
  }
}

static hb_string_T suggest_attribute_name(hb_string_T tag_name, hb_string_T attribute_name) {
  closest_match_T closest = closest_match_init(attribute_name);
  size_t count = 0;
  const html_attribute_T* attributes = html_element_attributes(tag_name, &count);

  consider_attributes(&closest, attributes, count);

  attributes = html_global_attributes(&count);
  consider_attributes(&closest, attributes, count);

  return closest.match;
}

static hb_string_T suggest_value(const html_attribute_T* attribute, hb_string_T value) {
  closest_match_T closest = closest_match_init(value);

  for (size_t i = 0; i < attribute->values_count; i++) {
    closest_match_consider(&closest, attribute->values[i]);
  }

  return closest.match;
}

static void append_code(hb_buffer_T* message, const char* before, hb_string_T code, const char* after) {
  hb_buffer_append(message, before);
  hb_buffer_append_string(message, code);
  hb_buffer_append(message, after);
}

static void append_list(
  hb_buffer_T* message,
  const hb_string_T* names,
  size_t count,
  const char* before,
  const char* after,
  const char* conjunction
) {
  for (size_t i = 0; i < count; i++) {
    if (i > 0) { hb_buffer_append(message, i == count - 1 ? conjunction : ", "); }

    append_code(message, before, names[i], after);
  }
}

static hb_string_T buffer_string(const hb_buffer_T* buffer) {
  return (hb_string_T) { .data = hb_buffer_value(buffer), .length = (uint32_t) hb_buffer_length(buffer) };
}

static void append_suggestion(hb_buffer_T* message, hb_string_T suggestion) {
  append_code(message, " Did you mean `", suggestion, "`?");
}

static void report_unknown(const validation_context_T* context, hb_string_T name, location_T location) {
  hb_buffer_T message;
  if (!hb_buffer_init(&message, MESSAGE_CAPACITY, context->allocator)) { return; }

  hb_string_T suggestion = suggest_attribute_name(context->tag_name, name);

  append_code(&message, "Unknown attribute `", name, "`");
  append_code(&message, " on `<", context->tag_name, ">`.");

  if (hb_string_is_empty(suggestion)) {
    hb_buffer_append(&message, " Use a `data-` attribute for custom data.");
  } else {
    append_suggestion(&message, suggestion);
  }

  append_unknown_attribute_warning(
    buffer_string(&message),
    context->tag_name,
    name,
    suggestion,
    location,
    context->warnings,
    context->allocator
  );

  hb_buffer_free(&message);
}

static size_t list_current_elements(hb_string_T attribute_name, hb_string_T* names, size_t capacity) {
  size_t total = html_attribute_element_names(attribute_name, names, capacity);
  size_t count = 0;

  for (size_t i = 0; i < total && i < capacity; i++) {
    const html_element_info_T* element = html_element_info_find(names[i]);

    if (!element || element->deprecated) { continue; }
    if (html_attribute_find(names[i], attribute_name)->experimental) { continue; }

    names[count++] = names[i];
  }

  return count;
}

static void report_misplaced(const validation_context_T* context, hb_string_T name, location_T location) {
  hb_buffer_T message;
  if (!hb_buffer_init(&message, MESSAGE_CAPACITY, context->allocator)) { return; }

  hb_string_T element_names[MAX_ELEMENT_NAMES];
  size_t count = list_current_elements(name, element_names, MAX_ELEMENT_NAMES);

  append_code(&message, "The `", name, "` attribute has no effect");
  append_code(&message, " on `<", context->tag_name, ">`.");

  if (count > 0 && count <= MAX_LISTED_NAMES) {
    hb_buffer_append(&message, " It only works on ");
    append_list(&message, element_names, count, "`<", ">`", " and ");
    hb_buffer_append(&message, ".");
  }

  append_misplaced_attribute_warning(
    buffer_string(&message),
    context->tag_name,
    name,
    location,
    context->warnings,
    context->allocator
  );

  hb_buffer_free(&message);
}

static size_t list_values(const html_attribute_T* attribute, hb_string_T* values) {
  size_t count = 0;

  for (size_t i = 0; i < attribute->values_count; i++) {
    if (hb_string_is_empty(attribute->values[i])) { continue; }
    if (hb_string_equals(attribute->values[i], hb_string("undefined"))) { continue; }
    if (count < MAX_LISTED_NAMES) { values[count] = attribute->values[i]; }

    count++;
  }

  return count;
}

static void append_value_advice(hb_buffer_T* message, const html_attribute_T* attribute, hb_string_T suggestion) {
  if (!hb_string_is_empty(suggestion)) {
    append_suggestion(message, suggestion);
    return;
  }

  if (attribute->type == HTML_ATTRIBUTE_TYPE_NUMBER) {
    hb_buffer_append(message, takes_integer(attribute) ? " Use a whole number." : " Use a number.");
    return;
  }

  hb_string_T values[MAX_LISTED_NAMES];
  size_t count = list_values(attribute, values);

  if (count > MAX_LISTED_NAMES) { return; }

  hb_buffer_append(message, " Use ");
  append_list(message, values, count, "`", "`", " or ");
  hb_buffer_append(message, ".");
}

static void report_invalid_value(
  const validation_context_T* context,
  hb_string_T name,
  hb_string_T value,
  location_T location
) {
  const html_attribute_T* attribute = html_attribute_find(context->tag_name, name);
  hb_buffer_T message;

  if (!hb_buffer_init(&message, MESSAGE_CAPACITY, context->allocator)) { return; }

  hb_string_T suggestion = suggest_value(attribute, value);

  if (hb_string_is_empty(hb_string_trim(value))) {
    append_code(&message, "The `", name, "` attribute");
    append_code(&message, " on `<", context->tag_name, ">` needs a value.");
  } else {
    hb_string_T shown = utf8_truncate(value, MAX_VALUE_LENGTH);

    append_code(&message, "`", shown, shown.length < value.length ? "...`" : "`");
    append_code(&message, " isn't a valid value for `", name, "`");
    append_code(&message, " on `<", context->tag_name, ">`.");
  }

  append_value_advice(&message, attribute, suggestion);

  append_invalid_attribute_value_warning(
    buffer_string(&message),
    context->tag_name,
    name,
    value,
    suggestion,
    location,
    context->warnings,
    context->allocator
  );

  hb_buffer_free(&message);
}

static bool static_content(const hb_array_T* children, hb_string_T* content) {
  size_t count = children ? hb_array_size(children) : 0;

  *content = HB_STRING_EMPTY;

  if (count == 0) { return true; }
  if (count > 1) { return false; }

  const AST_NODE_T* child = hb_array_pointer_get(children, 0);

  if (child->type != AST_LITERAL_NODE) { return false; }

  *content = ((const AST_LITERAL_NODE_T*) child)->content;

  return true;
}

static bool is_ruby_hash(hb_string_T name, const AST_HTML_ATTRIBUTE_VALUE_NODE_T* value) {
  if (!hb_string_equals(name, hb_string("data")) && !hb_string_equals(name, hb_string("aria"))) { return false; }
  if (!value || !value->children || hb_array_size(value->children) != 1) { return false; }

  return ((const AST_NODE_T*) hb_array_pointer_get(value->children, 0))->type == AST_RUBY_LITERAL_NODE;
}

static void report_attribute(
  const validation_context_T* context,
  hb_string_T name,
  herb_attribute_value_kind_T value_kind,
  hb_string_T value,
  location_T name_location,
  location_T value_location
) {
  switch (herb_check_attribute(context->tag_name, name, value_kind, value)) {
    case HERB_ATTRIBUTE_VALID:
    case HERB_ATTRIBUTE_UNDETERMINED: break;
    case HERB_ATTRIBUTE_UNKNOWN: report_unknown(context, name, name_location); break;
    case HERB_ATTRIBUTE_MISPLACED: report_misplaced(context, name, name_location); break;
    case HERB_ATTRIBUTE_INVALID_VALUE: report_invalid_value(context, name, value, value_location); break;
  }
}

static bool validate_attribute(const AST_NODE_T* node, void* data) {
  const validation_context_T* context = data;

  if (!node) { return false; }
  if (node->type != AST_HTML_ATTRIBUTE_NODE) { return true; }

  const AST_HTML_ATTRIBUTE_NODE_T* attribute = (const AST_HTML_ATTRIBUTE_NODE_T*) node;
  hb_string_T name;
  hb_string_T value = HB_STRING_EMPTY;

  if (!attribute->name || !static_content(attribute->name->children, &name)) { return false; }

  herb_attribute_value_kind_T value_kind = HERB_ATTRIBUTE_VALUE_NONE;

  if (attribute->value) {
    bool is_static = static_content(attribute->value->children, &value);

    value_kind = is_static ? HERB_ATTRIBUTE_VALUE_STATIC : HERB_ATTRIBUTE_VALUE_DYNAMIC;
  }

  if (is_ruby_hash(name, attribute->value)) { return false; }

  location_T name_location = attribute->name->base.location;
  location_T value_location = attribute->value ? attribute->value->base.location : name_location;

  report_attribute(context, name, value_kind, value, name_location, value_location);

  return false;
}

static void validate_tag(const validation_context_T* parent, const token_T* tag_name, const hb_array_T* children) {
  if (!tag_name || !children) { return; }

  validation_context_T context = *parent;
  context.tag_name = tag_name->value;

  for (size_t i = 0; i < hb_array_size(children); i++) {
    herb_visit_node(hb_array_pointer_get(children, i), validate_attribute, &context);
  }
}

static bool is_tag_helper(hb_string_T element_source) {
  return hb_string_equals(element_source, hb_string("ActionView::Helpers::TagHelper#tag"))
      || hb_string_equals(element_source, hb_string("ActionView::Helpers::TagHelper#content_tag"));
}

static bool validate_node(const AST_NODE_T* node, void* data) {
  const validation_context_T* context = data;

  if (!node) { return false; }

  if (node->type == AST_HTML_CONDITIONAL_ELEMENT_NODE) {
    const token_T* tag_name = ((const AST_HTML_CONDITIONAL_ELEMENT_NODE_T*) node)->tag_name;

    return !tag_name || !is_foreign_root(tag_name->value);
  }

  if (node->type == AST_HTML_ELEMENT_NODE) {
    const AST_HTML_ELEMENT_NODE_T* element = (const AST_HTML_ELEMENT_NODE_T*) node;

    if (element->tag_name && is_foreign_root(element->tag_name->value)) { return false; }

    if (element->open_tag && element->open_tag->type == AST_ERB_OPEN_TAG_NODE
        && is_tag_helper(element->element_source)) {
      const AST_ERB_OPEN_TAG_NODE_T* open_tag = (const AST_ERB_OPEN_TAG_NODE_T*) element->open_tag;

      validate_tag(context, open_tag->tag_name, open_tag->children);
    }

    return true;
  }

  if (node->type == AST_HTML_OPEN_TAG_NODE) {
    const AST_HTML_OPEN_TAG_NODE_T* open_tag = (const AST_HTML_OPEN_TAG_NODE_T*) node;

    validate_tag(context, open_tag->tag_name, open_tag->children);

    return false;
  }

  return true;
}

void herb_validate_attributes(const AST_DOCUMENT_NODE_T* document, hb_array_T* warnings, hb_allocator_T* allocator) {
  if (!document || !warnings) { return; }

  validation_context_T context = { .warnings = warnings, .allocator = allocator, .tag_name = HB_STRING_EMPTY };

  herb_visit_node((const AST_NODE_T*) document, validate_node, &context);
}

void herb_validate_attribute(
  hb_string_T tag_name,
  hb_string_T attribute_name,
  herb_attribute_value_kind_T value_kind,
  hb_string_T value,
  hb_array_T* warnings,
  hb_allocator_T* allocator
) {
  if (!warnings) { return; }

  validation_context_T context = { .warnings = warnings, .allocator = allocator, .tag_name = tag_name };
  location_T no_location = { 0 };

  report_attribute(&context, attribute_name, value_kind, value, no_location, no_location);
}
