#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>

#include "nodes.h"
#include "warning_helpers.h"

extern "C" {
#include "../src/include/lib/hb_array.h"
#include "../src/include/ast/ast_node.h"
#include "../src/include/ast/ast_nodes.h"
#include "../src/include/ast/pretty_print.h"
#include "../src/include/ast/ast_pretty_print.h"
#include "../src/include/lib/hb_buffer.h"
#include "../src/include/herb.h"
#include "../src/include/lexer/token.h"
#include "../src/include/location/position.h"
#include "../src/include/location/location.h"
#include "../src/include/location/range.h"
#include "../src/include/extract.h"
}

using namespace emscripten;

val CreateString(const char* string) {
  return string ? val::u8string(string) : val::null();
}

val CreateStringFromHbString(hb_string_T string) {
  if (hb_string_is_null(string)) {
    return val::null();
  }

  std::string cpp_string(string.data, string.length);

  return val::u8string(cpp_string.c_str());
}

val CreatePosition(position_T position) {
  val Object = val::global("Object");
  val result = Object.new_();

  result.set("line", position.line);
  result.set("column", position.column);

  return result;
}

val CreateLocation(location_T location) {
  val Object = val::global("Object");
  val result = Object.new_();

  result.set("start", CreatePosition(location.start));
  result.set("end", CreatePosition(location.end));

  return result;
}

val CreateRange(range_T range) {
  val Array = val::global("Array");
  val result = Array.new_();

  result.call<void>("push", range.from);
  result.call<void>("push", range.to);

  return result;
}

val CreateToken(token_T* token, const parser_options_T* options) {
  if (!token) {
    return val::null();
  }

  val Object = val::global("Object");
  val result = Object.new_();

  result.set("value", CreateStringFromHbString(token->value));
  result.set("type", CreateStringFromHbString(token_type_to_string(token->type)));
  result.set("range", options->track_locations ? CreateRange(token->range) : val::null());
  result.set("location", options->track_locations ? CreateLocation(token->location) : val::null());

  return result;
}

val CreateLexResult(hb_array_T* tokens, const std::string& source) {
  val Object = val::global("Object");
  val Array = val::global("Array");

  val result = Object.new_();
  val tokensArray = Array.new_();
  val errorsArray = Array.new_();
  val warningsArray = Array.new_();

  if (tokens) {
    for (size_t i = 0; i < hb_array_size(tokens); i++) {
      token_T* token = (token_T*) hb_array_pointer_get(tokens, i);
      if (token) {
        tokensArray.call<void>("push", CreateToken(token, &HERB_DEFAULT_PARSER_OPTIONS));
      }
    }
  }

  result.set("tokens", tokensArray);
  result.set("source", val(source));
  result.set("warnings", warningsArray);
  result.set("errors", errorsArray);

  return result;
}

val CreateParseResult(AST_DOCUMENT_NODE_T *root, const std::string& source, parser_options_T* options){
  val Object = val::global("Object");
  val Array = val::global("Array");

  val result = Object.new_();
  val value = NodeFromCStruct((AST_NODE_T*)root, options);
  val errorsArray = Array.new_();
  val warningsArray = WarningsArrayFromCArray(options->warnings);

  result.set("value", value);
  result.set("source", val(source));
  result.set("warnings", warningsArray);
  result.set("errors", errorsArray);

  val options_object = Object.new_();
  options_object.set("strict", val(options->strict));
  options_object.set("track_whitespace", val(options->track_whitespace));
  options_object.set("track_locations", val(options->track_locations));
  options_object.set("analyze", val(options->analyze));
  options_object.set("action_view_helpers", val(options->action_view_helpers));
  options_object.set("transform_conditionals", val(options->transform_conditionals));
  options_object.set("render_nodes", val(options->render_nodes));
  options_object.set("prism_nodes", val(options->prism_nodes));
  options_object.set("prism_nodes_deep", val(options->prism_nodes_deep));
  options_object.set("prism_program", val(options->prism_program));
  options_object.set("dot_notation_tags", val(options->dot_notation_tags));
  options_object.set("html", val(options->html));
  options_object.set("validate_attributes", val(options->validate_attributes));
  options_object.set("ruby_version", options->ruby_version[0] != '\0' ? val(std::string(options->ruby_version)) : val::null());

  result.set("options", options_object);
  result.set("error_count", options->error_count != nullptr ? val(*options->error_count) : val::null());

  return result;
}
