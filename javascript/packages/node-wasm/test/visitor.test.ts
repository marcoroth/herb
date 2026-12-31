import { describe, test, expect, beforeAll } from "vitest"
import { Herb, Visitor } from "../src"
import type { Node, HTMLConditionalElementNode, HTMLTextNode } from "../src/index.js"

class RecordingVisitor extends Visitor {
  visited: string[] = []

  visitChildNodes(node: Node): void {
    this.visited.push(node.constructor.name)
    super.visitChildNodes(node)
  }
}

class TextNodeVisitor extends Visitor {
  textNodes: string[] = []

  visitHTMLTextNode(node: HTMLTextNode) {
    this.textNodes.push(node.content)
  }
}

describe("Visitor", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  describe("conditional elements", () => {
    const source = '<% if wrap? %>\n  <div <%= attributes %>>\n<% end %>\nContent\n<% if wrap? %>\n  </div>\n<% end %>\n'

    test("visits the tags once", () => {
      const visitor = new RecordingVisitor()

      Herb.parse(source).visit(visitor)

      expect(visitor.visited.filter(name => name === "HTMLConditionalElementNode")).toHaveLength(1)
      expect(visitor.visited.filter(name => name === "HTMLOpenTagNode")).toHaveLength(1)
      expect(visitor.visited.filter(name => name === "HTMLCloseTagNode")).toHaveLength(1)
    })

    test("collects the errors in the tags once", () => {
      const result = Herb.parse(source.replace("<%= attributes %>", "<% invalid( %>"))

      expect(result.value.children[0].constructor.name).toBe("HTMLConditionalElementNode")
      expect(result.recursiveErrors().map(error => error.type)).toEqual(["RUBY_PARSE_ERROR"])
    })

    test("sets the source on the tags", () => {
      const element = Herb.parse(source).value.children[0] as HTMLConditionalElementNode

      expect(element.open_tag?.source).toBe(source)
      expect(element.close_tag?.source).toBe(source)
    })
  })

  test("traverses nodes", () => {
    const visitor = new RecordingVisitor()

    const result = Herb.parse("<p>Hello</p>");
    result.visit(visitor)

    expect(visitor.visited).toEqual([
      "DocumentNode",
      "HTMLElementNode",
      "HTMLOpenTagNode",
      "HTMLTextNode",
      "HTMLCloseTagNode",
    ])
  })

  test("text content visitor", () => {
    const visitor = new TextNodeVisitor()

    const result = Herb.parse("<p>Hello</p>");
    result.visit(visitor)

    expect(visitor.textNodes).toEqual([
      "Hello"
    ])
  })
})
