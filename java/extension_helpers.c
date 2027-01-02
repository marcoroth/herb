#include "extension_helpers.h"
#include "error_helpers.h"
#include "nodes.h"
#include "warning_helpers.h"

#include "../../src/include/ast/ast_nodes.h"
#include "../../src/include/herb.h"
#include "../../src/include/location/location.h"
#include "../../src/include/location/position.h"
#include "../../src/include/location/range.h"
#include "../../src/include/lexer/token.h"
#include "../../src/include/lib/hb_array.h"
#include "../../src/include/lib/hb_string.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define HERB_MAX_ERB_OPENERS 64

static jobject utf8_charset(JNIEnv* env) {
  jclass charsets_class = (*env)->FindClass(env, "java/nio/charset/StandardCharsets");
  if (!charsets_class) { return NULL; }

  jfieldID field = (*env)->GetStaticFieldID(env, charsets_class, "UTF_8", "Ljava/nio/charset/Charset;");
  jobject charset = field ? (*env)->GetStaticObjectField(env, charsets_class, field) : NULL;

  (*env)->DeleteLocalRef(env, charsets_class);

  return charset;
}

static void throw_out_of_memory(JNIEnv* env) {
  jclass error_class = (*env)->FindClass(env, "java/lang/OutOfMemoryError");
  if (error_class) { (*env)->ThrowNew(env, error_class, "Herb could not allocate memory for a string."); }
}

static bool is_ascii_without_nul(hb_string_T string) {
  for (uint32_t index = 0; index < string.length; index++) {
    unsigned char byte = (unsigned char) string.data[index];
    if (byte == 0 || byte >= 0x80) { return false; }
  }

  return true;
}

static jstring create_string_from_ascii(JNIEnv* env, hb_string_T string) {
  char* c_string = hb_string_to_c_string_using_malloc(string);
  if (!c_string) { return NULL; }

  jstring result = (*env)->NewStringUTF(env, c_string);
  free(c_string);

  return result;
}

static jstring create_string_from_utf8(JNIEnv* env, hb_string_T string) {
  jclass string_class = (*env)->FindClass(env, "java/lang/String");
  if (!string_class) { return NULL; }

  jmethodID constructor = (*env)->GetMethodID(env, string_class, "<init>", "([BLjava/nio/charset/Charset;)V");
  jobject charset = constructor ? utf8_charset(env) : NULL;
  jbyteArray bytes = charset ? (*env)->NewByteArray(env, (jsize) string.length) : NULL;
  jstring result = NULL;

  if (bytes) {
    (*env)->SetByteArrayRegion(env, bytes, 0, (jsize) string.length, (const jbyte*) string.data);
    result = (jstring) (*env)->NewObject(env, string_class, constructor, bytes, charset);
  }

  (*env)->DeleteLocalRef(env, bytes);
  (*env)->DeleteLocalRef(env, charset);
  (*env)->DeleteLocalRef(env, string_class);

  return result;
}

jstring CreateStringFromHbString(JNIEnv* env, hb_string_T string) {
  if (hb_string_is_null(string)) { return NULL; }
  if (is_ascii_without_nul(string)) { return create_string_from_ascii(env, string); }

  return create_string_from_utf8(env, string);
}

char* CreateUTF8FromJavaString(JNIEnv* env, jstring string, size_t* length) {
  jclass string_class = (*env)->FindClass(env, "java/lang/String");
  if (!string_class) { return NULL; }

  jmethodID get_bytes = (*env)->GetMethodID(env, string_class, "getBytes", "(Ljava/nio/charset/Charset;)[B");
  jobject charset = get_bytes ? utf8_charset(env) : NULL;
  jbyteArray bytes = charset ? (jbyteArray) (*env)->CallObjectMethod(env, string, get_bytes, charset) : NULL;
  char* result = NULL;

  if (!(*env)->ExceptionCheck(env) && bytes) {
    size_t byte_length = (size_t) (*env)->GetArrayLength(env, bytes);
    result = malloc(byte_length + 1);

    if (result) {
      (*env)->GetByteArrayRegion(env, bytes, 0, (jsize) byte_length, (jbyte*) result);
      result[byte_length] = '\0';
      if (length) { *length = byte_length; }
    } else {
      throw_out_of_memory(env);
    }
  }

  (*env)->DeleteLocalRef(env, bytes);
  (*env)->DeleteLocalRef(env, charset);
  (*env)->DeleteLocalRef(env, string_class);

  return result;
}

void ThrowIllegalArgument(JNIEnv* env, const char* message) {
  jclass exception_class = (*env)->FindClass(env, "java/lang/IllegalArgumentException");
  if (!exception_class) { return; }

  jmethodID constructor = (*env)->GetMethodID(env, exception_class, "<init>", "(Ljava/lang/String;)V");
  if (!constructor) { return; }

  jstring java_message = CreateStringFromHbString(env, hb_string_from_c_string(message));
  if (!java_message) { return; }

  jthrowable exception = (jthrowable) (*env)->NewObject(env, exception_class, constructor, java_message);
  if (exception) { (*env)->Throw(env, exception); }
}

bool ReadERBOpeners(JNIEnv* env, jobject options, hb_string_T** items, size_t* count) {
  *items = NULL;
  *count = 0;

  if ((*env)->ExceptionCheck(env)) { return false; }
  if (options == NULL) { return true; }

  jclass options_class = (*env)->GetObjectClass(env, options);
  jmethodID getter = (*env)->GetMethodID(env, options_class, "getErbOpeners", "()[Ljava/lang/String;");

  (*env)->DeleteLocalRef(env, options_class);

  if (getter == NULL) { return false; }

  jobjectArray openers = (jobjectArray) (*env)->CallObjectMethod(env, options, getter);

  if ((*env)->ExceptionCheck(env)) { return false; }
  if (openers == NULL) { return true; }

  jsize length = (*env)->GetArrayLength(env, openers);

  if (length == 0 || length > HERB_MAX_ERB_OPENERS) {
    (*env)->DeleteLocalRef(env, openers);

    if (length == 0) { return true; }

    ThrowIllegalArgument(env, "erb_openers accepts at most 64 entries");
    return false;
  }

  hb_string_T* buffer = malloc((size_t) length * sizeof(hb_string_T));

  if (buffer == NULL) {
    (*env)->DeleteLocalRef(env, openers);
    throw_out_of_memory(env);
    return false;
  }

  size_t initialized = 0;

  for (jsize index = 0; index < length; index++) {
    jstring opener = (jstring) (*env)->GetObjectArrayElement(env, openers, index);

    if ((*env)->ExceptionCheck(env)) { break; }

    if (opener == NULL) {
      ThrowIllegalArgument(env, "erb_openers entries must not be null");
      break;
    }

    size_t byte_length = 0;
    char* string = CreateUTF8FromJavaString(env, opener, &byte_length);

    (*env)->DeleteLocalRef(env, opener);

    if (string == NULL || (*env)->ExceptionCheck(env)) {
      free(string);
      break;
    }

    if (byte_length == 0) {
      free(string);
      ThrowIllegalArgument(env, "erb_openers entries must not be empty");
      break;
    }

    buffer[index] = hb_string_from_data(string, byte_length);
    initialized++;
  }

  (*env)->DeleteLocalRef(env, openers);

  if (initialized < (size_t) length) {
    FreeERBOpeners(buffer, initialized);
    return false;
  }

  *items = buffer;
  *count = initialized;

  return true;
}

void FreeERBOpeners(hb_string_T* items, size_t count) {
  for (size_t index = 0; index < count; index++) {
    free(items[index].data);
  }

  free(items);
}

jobject CreatePosition(JNIEnv* env, position_T position) {
  jclass positionClass = (*env)->FindClass(env, "org/herb/Position");
  jmethodID constructor = (*env)->GetMethodID(env, positionClass, "<init>", "(II)V");

  return (*env)->NewObject(env, positionClass, constructor, (jint) position.line, (jint) position.column);
}

jobject CreateLocation(JNIEnv* env, location_T location) {
  jclass locationClass = (*env)->FindClass(env, "org/herb/Location");
  jmethodID constructor =
      (*env)->GetMethodID(env, locationClass, "<init>", "(Lorg/herb/Position;Lorg/herb/Position;)V");

  jobject start = CreatePosition(env, location.start);
  jobject end = CreatePosition(env, location.end);

  return (*env)->NewObject(env, locationClass, constructor, start, end);
}

jobject CreateRange(JNIEnv* env, range_T range) {
  jclass rangeClass = (*env)->FindClass(env, "org/herb/Range");
  jmethodID constructor = (*env)->GetMethodID(env, rangeClass, "<init>", "(II)V");

  return (*env)->NewObject(env, rangeClass, constructor, (jint) range.from, (jint) range.to);
}

jobject CreateToken(JNIEnv* env, token_T* token, const parser_options_T* options) {
  if (!token) { return NULL; }

  jclass tokenClass = (*env)->FindClass(env, "org/herb/Token");
  jmethodID constructor = (*env)->GetMethodID(
      env, tokenClass, "<init>", "(Ljava/lang/String;Ljava/lang/String;Lorg/herb/Location;Lorg/herb/Range;)V");

  jstring type = CreateStringFromHbString(env, token_type_to_string(token->type));
  jstring value = CreateStringFromHbString(env, token->value);
  jobject location = options->track_locations ? CreateLocation(env, token->location) : NULL;
  jobject range = options->track_locations ? CreateRange(env, token->range) : NULL;

  return (*env)->NewObject(env, tokenClass, constructor, type, value, location, range);
}

jobject CreateLexResult(JNIEnv* env, hb_array_T* tokens, jstring source) {
  jclass arrayListClass = (*env)->FindClass(env, "java/util/ArrayList");
  jmethodID arrayListConstructor = (*env)->GetMethodID(env, arrayListClass, "<init>", "(I)V");
  jmethodID addMethod = (*env)->GetMethodID(env, arrayListClass, "add", "(Ljava/lang/Object;)Z");

  jobject tokensList = (*env)->NewObject(env, arrayListClass, arrayListConstructor, (jint) hb_array_size(tokens));

  for (size_t i = 0; i < hb_array_size(tokens); i++) {
    token_T* token = hb_array_pointer_get(tokens, i);
    jobject tokenObject = CreateToken(env, token, &HERB_DEFAULT_PARSER_OPTIONS);
    (*env)->CallBooleanMethod(env, tokensList, addMethod, tokenObject);
  }

  jclass lexResultClass = (*env)->FindClass(env, "org/herb/LexResult");
  jmethodID constructor =
      (*env)->GetMethodID(env, lexResultClass, "<init>", "(Ljava/util/List;Ljava/lang/String;)V");

  return (*env)->NewObject(env, lexResultClass, constructor, tokensList, source);
}

jobject CreateParseResult(JNIEnv* env, AST_DOCUMENT_NODE_T* root, jstring source, const parser_options_T* options) {
  jobject value = CreateDocumentNode(env, root, options);

  jclass arrayListClass = (*env)->FindClass(env, "java/util/ArrayList");
  jmethodID arrayListConstructor = (*env)->GetMethodID(env, arrayListClass, "<init>", "()V");

  jobject errorsList = (*env)->NewObject(env, arrayListClass, arrayListConstructor);

  jobject warningsList = WarningsArrayFromCArray(env, options->warnings);

  jobject errorCount = NULL;

  if (options->error_count != NULL) {
    jclass integerClass = (*env)->FindClass(env, "java/lang/Integer");
    jmethodID valueOf = (*env)->GetStaticMethodID(env, integerClass, "valueOf", "(I)Ljava/lang/Integer;");
    errorCount = (*env)->CallStaticObjectMethod(env, integerClass, valueOf, (jint) *options->error_count);
  }

  jclass parseResultClass = (*env)->FindClass(env, "org/herb/ParseResult");
  jmethodID constructor = (*env)->GetMethodID(
      env,
      parseResultClass,
      "<init>",
      "(Lorg/herb/ast/Node;Ljava/util/List;Ljava/lang/String;Ljava/lang/Integer;Ljava/util/List;)V"
  );

  return (*env)->NewObject(env, parseResultClass, constructor, value, errorsList, source, errorCount, warningsList);
}
