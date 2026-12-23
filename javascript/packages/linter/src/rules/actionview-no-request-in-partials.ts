import { SourceOffsets, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { RUBY_OBJECT_METHODS, requestStateReadsOf } from "../utils/request-state-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { RequestStateRead } from "../utils/request-state-utils.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const NONCE_METHOD = "content_security_policy_nonce"
const HTTP_REQUEST_METHODS = new Set([
  "GET", "POST", "accept", "accept_charset", "accept_encoding", "accept_language", "accepts",
  "add_header", "auth_type", "authority", "authorization", "base_url", "body", "body_stream",
  "cache_control", "cache_control_directives", "client_ip", "content_charset", "content_length",
  "content_mime_type", "content_security_policy", "content_security_policy_nonce",
  "content_security_policy_nonce_directives", "content_security_policy_nonce_generator",
  "content_security_policy_report_only", "content_type", "controller_class",
  "controller_class_for", "controller_instance", "cookie_jar", "cookies", "delete?",
  "delete_header", "delete_param", "domain", "each_header", "engine_script_name", "env",
  "etag_matches?", "fetch_header", "filtered_env", "filtered_parameters", "filtered_path",
  "flash", "form_data?", "form_pairs", "format", "formats", "forwarded_authority",
  "forwarded_for", "forwarded_port", "fresh?", "from", "fullpath", "gateway_interface", "get?",
  "get_header", "has_content_type?", "has_header?", "have_cookie_jar?", "head?", "headers",
  "host", "host_authority", "host_with_port", "hostname", "if_modified_since", "if_none_match",
  "if_none_match_etags", "ip", "key?", "key_generator", "link?", "local?", "logger", "media_type",
  "media_type_params", "method", "method_symbol", "negotiate", "negotiate_mime", "not_modified?",
  "optional_port", "options?", "origin", "original_fullpath", "original_script_name",
  "original_url", "parameters", "params", "parseable_data?", "patch?", "path", "path_info",
  "path_parameters", "path_translated", "permissions_policy", "port", "port_string", "post?",
  "pragma", "protocol", "put?", "query_parameters", "query_string", "raw_host_with_port",
  "raw_post", "raw_request_method", "referer", "referrer", "remote_addr", "remote_host",
  "remote_ident", "remote_ip", "remote_user", "request_id", "request_method",
  "request_method_symbol", "request_parameters", "reset_csrf_token", "reset_session",
  "route_uri_pattern", "routes", "scheme", "script_name", "send_early_hints", "server_authority",
  "server_name", "server_port", "server_protocol", "server_software", "session",
  "session_options", "set_header", "should_apply_vary_header?", "ssl?", "standard_port",
  "standard_port?", "strict_freshness", "subdomain", "subdomains", "tld_length", "trace?",
  "trusted_proxy?", "unlink?", "update_param", "url", "user_agent", "uuid", "variant", "version",
  "x_csrf_token", "x_forwarded_for", "x_forwarded_host", "x_request_id", "xhr?",
  "xml_http_request?",
])

const REASON = "since `request` is not the original request when the partial is rendered from a job or a broadcast"

function namedCall(call: PrismNode | null): PrismNode | null {
  if (!call?.messageLoc || !/^[a-z_]\w*[?!]?$/i.test(call.name)) return null

  return call
}

function describesHTTPRequest(reads: RequestStateRead[]): boolean {
  return reads.every(({ call }) => {
    const named = namedCall(call)

    return !named || HTTP_REQUEST_METHODS.has(named.name) || RUBY_OBJECT_METHODS.has(named.name)
  })
}

export class ActionViewNoRequestInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-request-in-partials"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      strict_locals: true,
      prism_program: true,
    }
  }

  isEnabled(_result: ParseResult, context?: Partial<LintContext>): boolean {
    return isPartialFile(context?.fileName) === true
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source

    if (!source) return []

    const offsets = new SourceOffsets(source)

    const reads = requestStateReadsOf(result, "request", offsets, context)

    if (!describesHTTPRequest(reads)) return []

    return reads.map(({ node, call, defaultedLocal, baseOffset }) => {
      const named = namedCall(call)
      const { startOffset, length } = node.location
      const endOffset = named ? named.messageLoc.startOffset + named.messageLoc.length : startOffset + length
      const expressionLength = endOffset - startOffset
      const expression = substringFromByteOffset(source, baseOffset + startOffset, expressionLength)

      return this.createOffense(
        this.messageFor(named?.name ?? null, defaultedLocal, expression),
        offsets.locationFromByteOffset(baseOffset + startOffset, expressionLength),
      )
    })
  }

  private messageFor(methodName: string | null, defaultedLocal: string | null, expression: string): string {
    if (methodName === NONCE_METHOD) {
      return `Avoid reading \`${expression}\` in partials. Use the \`${NONCE_METHOD}\` helper instead, which returns the same nonce without reaching into \`request\`.`
    }

    if (defaultedLocal) {
      return `Avoid defaulting \`${defaultedLocal}\` to \`${expression}\` in partials. Make \`${defaultedLocal}\` a required local and pass it from the caller, ${REASON}.`
    }

    const advice = methodName ? "Pass the value in as a local instead" : "Pass the values the partial needs in as locals"

    return `Avoid reading \`${expression}\` in partials. ${advice}, ${REASON}.`
  }
}
