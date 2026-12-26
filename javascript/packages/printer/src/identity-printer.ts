import { Printer } from "./printer.js"
import { getNodesBeforePosition, getNodesAfterPosition, getSourceBody, isERBOpenTagNode, isHTMLElementNode, isHTMLTextNode, isPositionEqual, isWhitespaceNode, sliceBetweenPositions } from "@herb-tools/core"

import type * as Nodes from "@herb-tools/core"
import type { Location } from "@herb-tools/core"

function isZeroWidth(location: Location): boolean {
  return isPositionEqual(location.start, location.end)
}

interface HelperCall {
  location: Location
  source: string | null
}

function getHelperCall(node: Nodes.Node): HelperCall | null {
  if (!isHTMLElementNode(node) || !isERBOpenTagNode(node.open_tag)) return null

  const location = node.open_tag.location

  return location && !isZeroWidth(location) ? { location, source: node.source } : null
}

function isSameHelperCall(first: HelperCall, second: HelperCall): boolean {
  return first.source === second.source
    && isPositionEqual(first.location.start, second.location.start)
    && isPositionEqual(first.location.end, second.location.end)
}

/**
 * IdentityPrinter - Provides lossless reconstruction of the original source
 *
 * This printer aims to reconstruct the original input as faithfully as possible,
 * preserving all whitespace, formatting, and structure. It's useful for:
 * - Testing parser accuracy (input should equal output)
 * - Baseline printing before applying transformations
 * - Verifying AST round-trip fidelity
 *
 * A byte-exact round-trip requires a tree parsed with `track_whitespace: true`, since that is
 * the only mode in which every whitespace token is represented by a node. Without it the
 * whitespace separating the parts of an open tag is recovered from the source the nodes were
 * parsed from, and falls back to a single separating space when that source is unavailable.
 */
export class IdentityPrinter extends Printer {
  private printedHelperCall: HelperCall | null = null
  private afterHelperCallSeparator = false

  static printERBNode(node: Nodes.ERBNode) {
    const printer = new IdentityPrinter()

    printer.printERBNode(node)

    return printer.context.getOutput()
  }

  print(...args: Parameters<Printer["print"]>): string {
    this.printedHelperCall = null
    this.afterHelperCallSeparator = false

    return super.print(...args)
  }

  visit(node: Nodes.Node | null | undefined): void {
    if (!node || this.isRepeatedHelperCall(node)) return

    super.visit(node)

    this.printedHelperCall = getHelperCall(node)
    this.afterHelperCallSeparator = false
  }

  visitAll(nodes: (Nodes.Node | null | undefined)[]): void {
    nodes.forEach(node => this.visit(node))
  }

  visitChildNodes(node: Nodes.Node): void {
    this.visitAll(node.compactChildNodes())
  }

  /**
   * An asset helper call with several sources, like `<%= javascript_include_tag "a", "b" %>`, is
   * parsed into one element per source. Every element carries the whole ERB tag, and the elements
   * are separated by a zero-width line break that sits at the start of that tag.
   */
  private isRepeatedHelperCall(node: Nodes.Node): boolean {
    const printed = this.printedHelperCall

    if (!printed) return false

    if (isHTMLTextNode(node) && node.location && isZeroWidth(node.location) && isPositionEqual(node.location.start, printed.location.start)) {
      this.afterHelperCallSeparator = true

      return true
    }

    if (!this.afterHelperCallSeparator) return false

    this.afterHelperCallSeparator = false

    const helperCall = getHelperCall(node)

    return !!helperCall && isSameHelperCall(helperCall, printed)
  }

  visitLiteralNode(node: Nodes.LiteralNode): void {
    this.write(node.content)
  }

  visitHTMLTextNode(node: Nodes.HTMLTextNode): void {
    this.write(node.content)
  }

  visitWhitespaceNode(node: Nodes.WhitespaceNode): void {
    if (node.value) {
      this.write(node.value.value)
    }
  }

  visitHTMLOpenTagNode(node: Nodes.HTMLOpenTagNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    if (node.tag_name) {
      this.write(node.tag_name.value)
    }

    let previousEnd = node.tag_name?.location.end ?? node.tag_opening?.location.end

    node.children.forEach(child => {
      if (previousEnd && !isWhitespaceNode(child) && !this.context.endsWithWhitespace()) {
        this.write(this.separatorBetween(node.source, previousEnd, child.location.start))
      }

      this.visit(child)

      previousEnd = child.location.end
    })

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitHTMLCloseTagNode(node: Nodes.HTMLCloseTagNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    if (node.tag_name) {
      const before = getNodesBeforePosition(node.children, node.tag_name.location.start, true)
      const after = getNodesAfterPosition(node.children, node.tag_name.location.end)

      this.visitAll(before)
      this.write(node.tag_name.value)
      this.visitAll(after)
    } else {
      this.visitAll(node.children)
    }

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitHTMLVirtualCloseTagNode(_node: Nodes.HTMLVirtualCloseTagNode): void {
    // Virtual closing tags don't print anything (they are synthetic)
  }

  visitHTMLOmittedCloseTagNode(_node: Nodes.HTMLOmittedCloseTagNode): void {
    // Omitted closing tags don't print anything
  }

  visitHTMLElementNode(node: Nodes.HTMLElementNode): void {
    const tagName = node.tag_name?.value

    if (tagName) {
      this.context.enterTag(tagName)
    }

    if (node.open_tag) {
      this.visit(node.open_tag)
    }

    if (node.body) {
      getSourceBody(node).forEach(child => this.visit(child))
    }

    if (node.close_tag) {
      this.visit(node.close_tag)
    }

    if (tagName) {
      this.context.exitTag()
    }
  }

  visitHTMLConditionalElementNode(node: Nodes.HTMLConditionalElementNode): void {
    const tagName = node.tag_name?.value

    if (tagName) {
      this.context.enterTag(tagName)
    }

    if (node.open_conditional) {
      this.visit(node.open_conditional)
    }

    if (node.body) {
      node.body.forEach(child => this.visit(child))
    }

    if (node.close_conditional) {
      this.visit(node.close_conditional)
    }

    if (tagName) {
      this.context.exitTag()
    }
  }

  visitHTMLAttributeNode(node: Nodes.HTMLAttributeNode): void {
    if (node.name) {
      this.visit(node.name)
    }

    if (node.equals) {
      this.write(node.equals.value)
    }

    if (node.equals && node.value) {
      this.visit(node.value)
    }
  }

  visitHTMLAttributeNameNode(node: Nodes.HTMLAttributeNameNode): void {
    this.visitChildNodes(node)
  }

  visitHTMLAttributeValueNode(node: Nodes.HTMLAttributeValueNode): void {
    if (node.quoted) {
      this.write(node.open_quote?.value ?? '"')
    }

    this.visitChildNodes(node)

    if (node.quoted) {
      this.write(node.close_quote?.value ?? '"')
    }
  }

  visitRubyLiteralNode(node: Nodes.RubyLiteralNode): void {
    this.write(node.content)
  }

  visitRubyHTMLAttributesSplatNode(node: Nodes.RubyHTMLAttributesSplatNode): void {
    this.write(node.content)
  }

  visitHTMLCommentNode(node: Nodes.HTMLCommentNode): void {
    if (node.comment_start) {
      this.write(node.comment_start.value)
    }

    this.visitChildNodes(node)

    if (node.comment_end) {
      this.write(node.comment_end.value)
    }
  }

  visitHTMLDoctypeNode(node: Nodes.HTMLDoctypeNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    this.visitChildNodes(node)

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitXMLDeclarationNode(node: Nodes.XMLDeclarationNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    this.visitChildNodes(node)

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitXMLProcessingInstructionNode(node: Nodes.XMLProcessingInstructionNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    if (node.target) {
      this.write(node.target.value)
    }

    this.visitChildNodes(node)

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitCDATANode(node: Nodes.CDATANode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    this.visitChildNodes(node)

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
  }

  visitERBOpenTagNode(node: Nodes.ERBOpenTagNode): void {
    this.printERBNode(node)
  }

  visitERBContentNode(node: Nodes.ERBContentNode): void {
    this.printERBNode(node)
  }

  visitERBCommentNode(node: Nodes.ERBCommentNode): void {
    this.printERBNode(node)
  }

  visitERBIfNode(node: Nodes.ERBIfNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.subsequent) {
      this.visit(node.subsequent)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBElseNode(node: Nodes.ERBElseNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }
  }

  visitERBEndNode(node: Nodes.ERBEndNode): void {
    this.printERBNode(node)
  }

  visitERBBlockNode(node: Nodes.ERBBlockNode): void {
    this.printERBNode(node)

    if (node.body) {
      node.body.forEach(child => this.visit(child))
    }

    if (node.rescue_clause) {
      this.visit(node.rescue_clause)
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.ensure_clause) {
      this.visit(node.ensure_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBIterationBlockNode(node: Nodes.ERBIterationBlockNode): void {
    this.printERBNode(node)

    if (node.body) {
      node.body.forEach(child => this.visit(child))
    }

    if (node.rescue_clause) {
      this.visit(node.rescue_clause)
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.ensure_clause) {
      this.visit(node.ensure_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBCaseNode(node: Nodes.ERBCaseNode): void {
    this.printERBNode(node)

    if (node.children) {
      node.children.forEach(child => this.visit(child))
    }

    if (node.conditions) {
      node.conditions.forEach(condition => this.visit(condition))
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBWhenNode(node: Nodes.ERBWhenNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }
  }

  visitERBWhileNode(node: Nodes.ERBWhileNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBUntilNode(node: Nodes.ERBUntilNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBForNode(node: Nodes.ERBForNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBBeginNode(node: Nodes.ERBBeginNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.rescue_clause) {
      this.visit(node.rescue_clause)
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.ensure_clause) {
      this.visit(node.ensure_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBRescueNode(node: Nodes.ERBRescueNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.subsequent) {
      this.visit(node.subsequent)
    }
  }

  visitERBEnsureNode(node: Nodes.ERBEnsureNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }
  }

  visitERBUnlessNode(node: Nodes.ERBUnlessNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  visitERBRenderNode(node: Nodes.ERBRenderNode): void {
    this.printERBNode(node)

    if (node.end_node) {
      if (node.body) {
        node.body.forEach(child => this.visit(child))
      }

      if (node.rescue_clause) {
        this.visit(node.rescue_clause)
      }

      if (node.else_clause) {
        this.visit(node.else_clause)
      }

      if (node.ensure_clause) {
        this.visit(node.ensure_clause)
      }

      this.visit(node.end_node)
    }
  }

  visitRubyRenderKeywordsNode(_node: Nodes.RubyRenderKeywordsNode): void {
    // no-op: extracted metadata, nothing to print
  }

  visitRubyRenderLocalNode(_node: Nodes.RubyRenderLocalNode): void {
    // extracted metadata, nothing to print
  }

  visitERBStrictLocalsNode(node: Nodes.ERBStrictLocalsNode): void {
    this.printERBNode(node)
  }

  visitHerbDirectiveNode(node: Nodes.HerbDirectiveNode): void {
    this.printERBNode(node)
  }

  visitHerbStateDirectiveNode(node: Nodes.HerbStateDirectiveNode): void {
    this.printERBNode(node)
  }

  visitHerbStateDeclarationNode(_node: Nodes.HerbStateDeclarationNode): void {
    // extracted metadata, nothing to print
  }

  visitRubyParameterNode(_node: Nodes.RubyParameterNode): void {
    // extracted metadata, nothing to print
  }

  visitERBYieldNode(node: Nodes.ERBYieldNode): void {
    this.printERBNode(node)
  }

  visitERBInNode(node: Nodes.ERBInNode): void {
    this.printERBNode(node)

    if (node.statements) {
      node.statements.forEach(statement => this.visit(statement))
    }
  }

  visitERBCaseMatchNode(node: Nodes.ERBCaseMatchNode): void {
    this.printERBNode(node)

    if (node.children) {
      node.children.forEach(child => this.visit(child))
    }

    if (node.conditions) {
      node.conditions.forEach(condition => this.visit(condition))
    }

    if (node.else_clause) {
      this.visit(node.else_clause)
    }

    if (node.end_node) {
      this.visit(node.end_node)
    }
  }

  /**
   * Recover the whitespace separating two adjacent parts of an open tag
   *
   * A WhitespaceNode is its own separator, so nothing is written on either side of one.
   */
  protected separatorBetween(source: string | null, from: Nodes.Position, to: Nodes.Position): string {
    if (!from.isBefore(to)) return ""
    if (!source) return " "

    const separator = sliceBetweenPositions(source, from, to)

    if (separator === null || separator === "" || separator.trim() !== "") return " "

    return separator
  }

  /**
   * Print ERB node tags and content
   */
  protected printERBNode(node: Nodes.ERBNode): void {
    if (node.tag_opening) {
      this.write(node.tag_opening.value)
    }

    if (node.content) {
      this.write(node.content.value)
    }

    if (node.tag_closing) {
      this.write(node.tag_closing.value)
    }
   }
}
