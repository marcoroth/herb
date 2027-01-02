#ifndef HERB_JNI_EXTENSION_HELPERS_H
#define HERB_JNI_EXTENSION_HELPERS_H

#include <jni.h>

#include "../../src/include/ast/ast_nodes.h"
#include "../../src/include/location/location.h"
#include "../../src/include/location/position.h"
#include "../../src/include/location/range.h"
#include "../../src/include/lexer/token.h"
#include "../../src/include/lib/hb_array.h"
#include "../../src/include/lib/hb_string.h"
#include "../../src/include/parser/parser.h"

#ifdef __cplusplus
extern "C" {
#endif

jstring CreateStringFromHbString(JNIEnv* env, hb_string_T string);
char* CreateUTF8FromJavaString(JNIEnv* env, jstring string, size_t* length);
void ThrowIllegalArgument(JNIEnv* env, const char* message);
bool ReadERBOpeners(JNIEnv* env, jobject options, hb_string_T** items, size_t* count);
void FreeERBOpeners(hb_string_T* items, size_t count);
jobject CreatePosition(JNIEnv* env, position_T position);
jobject CreateLocation(JNIEnv* env, location_T location);
jobject CreateRange(JNIEnv* env, range_T range);
jobject CreateToken(JNIEnv* env, token_T* token, const parser_options_T* options);
jobject CreateLexResult(JNIEnv* env, hb_array_T* tokens, jstring source);
jobject CreateParseResult(JNIEnv* env, AST_DOCUMENT_NODE_T* root, jstring source, const parser_options_T* options);

#ifdef __cplusplus
}
#endif

#endif
