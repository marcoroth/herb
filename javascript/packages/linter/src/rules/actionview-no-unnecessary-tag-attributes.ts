import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"

import { getStaticTagAttributes, isTagAttributesCall } from "../utils/action-view-utils.js"
import { getTagLocalName, isHTMLOpenTagNode, isERBBlockNode, isERBContentNode, isERBForNode, isERBIterationBlockNode, isERBOutputNode, isERBUntilNode, isERBWhileNode, isHTMLAttributeNode, isHTMLTextNode, isPrismNodeType, isWhitespaceNode, createERBOutputNode, createERBSilentNode, createLiteral, findParentArray, removeNodeFromArray, substringFromByteOffset } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, LintOffense, FullRuleConfig } from "../types.js"
import type { StaticTagAttribute } from "../utils/action-view-utils.js"
import type { ParseResult, ERBContentNode, HTMLAttributeNode, HTMLElementNode, HTMLOpenTagNode, ParserOptions, PrismNode, Node } from "@herb-tools/core"

interface TagHelperAutofixContext extends BaseAutofixContext {
  node: Mutable<HTMLElementNode>
  helperCall: string
}

interface StaticAttributesAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBContentNode | HTMLAttributeNode>
  staticAttributes: string
  isSeparated: boolean
}

type UnnecessaryTagAttributesAutofixContext = TagHelperAutofixContext | StaticAttributesAutofixContext

const MAX_STATIC_ATTRIBUTES = 2
const HELPER_COMPATIBLE_TAG_NAME = /^[a-z][a-z0-9-]*$/
const VARIABLE_NODE_TYPES = ["LocalVariableReadNode", "InstanceVariableReadNode", "ConstantReadNode"] as const
const TAG_BUILDER_METHODS = new Set([
  "as_json",
  "attributes",
  "boolean_tag_option",
  "capture",
  "class",
  "class_eval",
  "clone",
  "content_for",
  "content_tag_string",
  "deep_dup",
  "define_singleton_method",
  "display",
  "dup",
  "enum_for",
  "extend",
  "freeze",
  "hash",
  "inspect",
  "instance_eval",
  "instance_exec",
  "instance_values",
  "instance_variable_get",
  "instance_variable_names",
  "instance_variable_set",
  "instance_variables",
  "itself",
  "method",
  "methods",
  "object_id",
  "presence",
  "presence_in",
  "pretty_inspect",
  "pretty_print",
  "pretty_print_cycle",
  "pretty_print_inspect",
  "pretty_print_instance_variables",
  "private_methods",
  "protected_methods",
  "provide",
  "public_method",
  "public_methods",
  "public_send",
  "raw",
  "remove_instance_variable",
  "safe_join",
  "send",
  "singleton_class",
  "singleton_method",
  "singleton_methods",
  "tag_option",
  "tag_options",
  "tag_string",
  "tap",
  "then",
  "to_enum",
  "to_json",
  "to_param",
  "to_query",
  "to_s",
  "to_sentence",
  "to_yaml",
  "try",
  "with",
  "with_options",
  "with_output_buffer",
  "yield_self",
])

const METHOD_NAME = /^[A-Za-z_]\w*[?!]?$/

function hasOnlyTagAttributesChildren(openTag: HTMLOpenTagNode): boolean {
  const nonWhitespaceChildren = openTag.children.filter(child => !isWhitespaceNode(child))

  if (nonWhitespaceChildren.length === 0) return false
  if (nonWhitespaceChildren.some(isHTMLAttributeNode)) return false

  return nonWhitespaceChildren.every(child => {
    if (!isERBContentNode(child)) return false
    if (!isERBOutputNode(child)) return false
    if (!child.prismNode) return false

    return isTagAttributesCall(child.prismNode)
  })
}

function isEntireERBContent(node: ERBContentNode): boolean {
  const { source, content, prismNode } = node
  if (!source || !content || !prismNode) return false

  const { startOffset, length } = prismNode.location

  return substringFromByteOffset(source, startOffset, length) === content.value.trim()
}

function getStandaloneERBNode(child: Node): ERBContentNode | null {
  if (isERBContentNode(child)) return child
  if (!isHTMLAttributeNode(child) || child.equals || child.name?.children.length !== 1) return null

  const [nameChild] = child.name.children

  return isERBContentNode(nameChild) ? nameChild : null
}

function getInlinableAttributes(node: ERBContentNode): StaticTagAttribute[] | null {
  if (!isERBOutputNode(node) || !isEntireERBContent(node)) return null

  const attributes = getStaticTagAttributes(node.prismNode)

  return attributes && attributes.length <= MAX_STATIC_ATTRIBUTES ? attributes : null
}

function isUnconditionalTagAttributesCall(child: Node): boolean {
  const node = getStandaloneERBNode(child)
  if (!node || !isERBOutputNode(node) || !isEntireERBContent(node)) return false

  return isTagAttributesCall(node.prismNode)
}

function isRepeatableNode(node: Node): boolean {
  return isERBBlockNode(node) || isERBIterationBlockNode(node) || isERBForNode(node) || isERBWhileNode(node) || isERBUntilNode(node)
}

function canSplatWithoutParentheses(prismNode: PrismNode): boolean {
  if (VARIABLE_NODE_TYPES.some(type => isPrismNodeType(prismNode, type))) return true
  if (!isPrismNodeType(prismNode, "CallNode") || prismNode.block) return false

  return METHOD_NAME.test(prismNode.name) && (!prismNode.arguments_ || !!prismNode.closingLoc)
}

function hasLiteralKey(element: PrismNode): boolean {
  if (!isPrismNodeType(element, "AssocNode")) return false

  return isPrismNodeType(element.key, "SymbolNode") || isPrismNodeType(element.key, "StringNode")
}

function hasOnlyLiteralKeys(prismNode: PrismNode): boolean {
  return prismNode.elements.every(hasLiteralKey)
}

function hasEscapeKey(prismNode: PrismNode): boolean {
  return prismNode.elements.some((element: PrismNode) => hasLiteralKey(element) && element.key.unescaped?.value === "escape")
}

function canMoveBodyIntoBlock(element: HTMLElementNode, tagName: string): boolean {
  if (tagName !== "textarea" || element.body.length === 0) return true

  const [firstChild] = element.body

  return isHTMLTextNode(firstChild) && !/^[\r\n]/.test(firstChild.content)
}

function buildTagHelperCall(openTag: HTMLOpenTagNode, methodName: string): { helperCall: string, unsafe: boolean } | null {
  const tagName = openTag.tag_name?.value ?? ""
  if (!HELPER_COMPATIBLE_TAG_NAME.test(tagName) || TAG_BUILDER_METHODS.has(methodName)) return null

  const calls = openTag.children.filter(isERBContentNode)
  if (calls.length !== 1) return null

  const [erbNode] = calls
  if (!isEntireERBContent(erbNode)) return null

  const { source, prismNode } = erbNode
  const callArguments = prismNode.arguments_?.arguments_ ?? []
  if (!source || callArguments.length !== 1 || prismNode.block) return null

  const [argument] = callArguments
  const sourceBetween = (start: number, end: number) => substringFromByteOffset(source, start, end - start)
  const receiver = prismNode.receiver.location
  const helperName = `${sourceBetween(receiver.startOffset, receiver.startOffset + receiver.length)}.${methodName}`
  const { startOffset, length } = argument.location

  if (isPrismNodeType(argument, "KeywordHashNode")) {
    if (hasEscapeKey(argument)) return null

    const { openingLoc, closingLoc } = prismNode
    const keywords = openingLoc && closingLoc
      ? sourceBetween(openingLoc.startOffset + openingLoc.length, closingLoc.startOffset)
      : sourceBetween(startOffset, startOffset + length)

    return { helperCall: `${helperName}(${keywords})`, unsafe: !hasOnlyLiteralKeys(argument) }
  }

  if (isPrismNodeType(argument, "HashNode")) {
    if (hasEscapeKey(argument)) return null
    if (argument.elements.length === 0) return { helperCall: helperName, unsafe: false }

    const { openingLoc, closingLoc } = argument
    const hashSource = sourceBetween(openingLoc.startOffset + openingLoc.length, closingLoc.startOffset)
    const keywords = hashSource.includes("\n") ? hashSource : hashSource.trim()

    return { helperCall: `${helperName}(${keywords})`, unsafe: !hasOnlyLiteralKeys(argument) }
  }

  const expression = sourceBetween(startOffset, startOffset + length)
  const splat = canSplatWithoutParentheses(argument) ? `**${expression}` : `**(${expression})`

  return { helperCall: `${helperName}(${splat})`, unsafe: true }
}

function escapeAttributeValue(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
}

function collapseLines(value: string): string {
  return value.split("\n").map(line => line.trim()).join(" ")
}

function printAttribute({ name, value }: StaticTagAttribute, isSeparated: boolean): string {
  if (value !== null) return `${name}="${escapeAttributeValue(value)}"`

  return isSeparated ? name : `${name}="${name}"`
}

class ActionViewNoUnnecessaryTagAttributesVisitor extends BaseRuleVisitor<UnnecessaryTagAttributesAutofixContext> {
  private insideOpenTag = false
  private isSeparated = true

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.checkUnnecessaryTagAttributes(node)
    super.visitHTMLElementNode(node)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    if (hasOnlyTagAttributesChildren(node)) return

    this.checkMultipleTagAttributes(node)
    this.insideOpenTag = true
    this.visitChildNodes(node)
    this.insideOpenTag = false
  }

  visitChildNodes(node: Node): void {
    if (!this.insideOpenTag) return super.visitChildNodes(node)

    const isParentSeparated = this.isSeparated
    const isEndSeparated = isParentSeparated && !isRepeatableNode(node)

    node.compactChildNodes().forEach(child => {
      const siblings = findParentArray(node, child)
      const nextSibling = siblings?.array[siblings.index + 1]

      this.isSeparated = nextSibling ? isWhitespaceNode(nextSibling) : isEndSeparated
      this.visit(child)
    })

    this.isSeparated = isParentSeparated
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    const erbNode = getStandaloneERBNode(node)
    if (!erbNode) return

    this.checkStaticTagAttributes(erbNode, node)
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (!this.insideOpenTag) return

    this.checkStaticTagAttributes(node, node)
  }

  private checkMultipleTagAttributes(node: HTMLOpenTagNode): void {
    const calls = node.children.filter(child => isUnconditionalTagAttributesCall(child) && !getInlinableAttributes(getStandaloneERBNode(child)!))
    if (calls.length < 2) return

    this.addOffense(
      `Avoid using multiple \`tag.attributes\` calls on \`<${getTagLocalName(node)}>\`. Combine them into a single \`tag.attributes\` call instead.`,
      calls[1].location,
      undefined,
      undefined,
      ["unnecessary"],
    )
  }

  private checkStaticTagAttributes(node: ERBContentNode, replaceableNode: ERBContentNode | HTMLAttributeNode): void {
    const attributes = getInlinableAttributes(node)
    if (!attributes) return

    const staticAttributes = attributes.map(attribute => printAttribute(attribute, this.isSeparated)).join(" ")

    const message = staticAttributes
      ? `Avoid using \`tag.attributes\` with only static values. Use \`${collapseLines(staticAttributes)}\` instead.`
      : "Avoid using `tag.attributes` with only static values. Remove it, since none of its attributes are rendered."

    this.addOffense(
      message,
      node.location,
      {
        node: replaceableNode,
        staticAttributes,
        isSeparated: this.isSeparated,
      },
      undefined,
      ["unnecessary"],
    )
  }

  private checkUnnecessaryTagAttributes(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) return

    const tagName = getTagLocalName(node.open_tag)

    if (!tagName) return
    if (!hasOnlyTagAttributesChildren(node.open_tag)) return

    const methodName = tagName.replace(/-/g, "_")
    const helperName = `tag.${methodName}`
    const suggestion = TAG_BUILDER_METHODS.has(methodName)
      ? `Add the attributes directly to the \`<${tagName}>\` tag instead.`
      : `Use \`${helperName}\` or add the attributes directly to the \`<${tagName}>\` tag instead.`

    const replacement = canMoveBodyIntoBlock(node, tagName) ? buildTagHelperCall(node.open_tag, methodName) : null

    this.addOffense(
      `Avoid using \`tag.attributes\` to set all attributes on \`<${tagName}>\`. ${suggestion}`,
      node.open_tag.location,
      replacement ? { node, ...replacement } : undefined,
      undefined,
      ["unnecessary"],
    )
  }
}

export class ActionViewNoUnnecessaryTagAttributesRule extends ParserRule<UnnecessaryTagAttributesAutofixContext> {
  static autocorrectable = true
  static autofixRequiresContext = true
  static ruleName = "actionview-no-unnecessary-tag-attributes"
  static introducedIn = this.version("0.9.3")
  static defaultEnabledIn = this.version("0.9.3")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<UnnecessaryTagAttributesAutofixContext>[] {
    const visitor = new ActionViewNoUnnecessaryTagAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<UnnecessaryTagAttributesAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    if ("staticAttributes" in offense.autofixContext) {
      return this.inlineStaticAttributes(offense.autofixContext, result)
    }

    return this.convertToTagHelper(offense.autofixContext, result)
  }

  private inlineStaticAttributes({ node, staticAttributes, isSeparated }: StaticAttributesAutofixContext, result: ParseResult): ParseResult | null {
    const replaceableNode = node as unknown as Node
    const parent = findParentArray(result.value, replaceableNode)

    if (!parent) return null

    if (staticAttributes) {
      parent.array.splice(parent.index, 1, createLiteral(staticAttributes))
    } else if (isSeparated) {
      removeNodeFromArray(parent.array, replaceableNode)
    } else {
      parent.array.splice(parent.index, 1)
    }

    return result
  }

  private convertToTagHelper({ node, helperCall }: TagHelperAutofixContext, result: ParseResult): ParseResult | null {
    const element = node as unknown as HTMLElementNode
    const parent = findParentArray(result.value, element)

    if (!parent) return null

    if (element.is_void || element.body.length === 0) {
      parent.array.splice(parent.index, 1, createERBOutputNode(` ${helperCall} `))
    } else {
      parent.array.splice(parent.index, 1, createERBOutputNode(` ${helperCall} do `), ...element.body, createERBSilentNode(` end `))
    }

    return result
  }
}
