#ifndef EXTENSION_HELPERS_H
#define EXTENSION_HELPERS_H

#include <emscripten/val.h>
#include <string>

extern "C" {
#include "../src/include/location/position.h"
#include "../src/include/location/location.h"
#include "../src/include/location/range.h"
#include "../src/include/lexer/token.h"
#include "../src/include/ast/ast_node.h"
#include "../src/include/ast/ast_nodes.h"
#include "../src/include/herb.h"
}

emscripten::val CreateString(const char* string);
emscripten::val CreateStringFromHbString(hb_string_T string);
emscripten::val CreatePosition(position_T position);
emscripten::val CreateLocation(location_T location);
emscripten::val CreateRange(range_T range);
emscripten::val CreateToken(token_T* token, const parser_options_T* options);
emscripten::val CreateLexResult(hb_narray_T* tokens, const std::string& source);
emscripten::val CreateParseResult(AST_DOCUMENT_NODE_T *root, const std::string& source, parser_options_T* options);

#endif
