import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { PartialIndex, declarationFromDocument } from "../src/partial-index"
import { templateVariant } from "../src/partial-resolution"

import type { PartialDeclaration } from "../src/partial-index"

function declaration(file: string, locals: PartialDeclaration["locals"]): PartialDeclaration {
  return { file, hasDeclaration: true, hasKeywordRest: false, locals }
}

beforeAll(async () => {
  await Herb.load()
})

describe("templateVariant", () => {
  test("reads the variant of a template", () => {
    expect(templateVariant("app/views/things/show.html+phone.erb")).toBe("phone")
    expect(templateVariant("app/views/things/_item.en.html+tablet.erb")).toBe("tablet")
    expect(templateVariant("app\\views\\things\\show.html+phone.erb")).toBe("phone")
  })

  test("returns null without a variant", () => {
    expect(templateVariant("app/views/things/show.html.erb")).toBeNull()
    expect(templateVariant("app/views/things/show.html+.erb")).toBeNull()
    expect(templateVariant("app/views/a+b/show.html.erb")).toBeNull()
    expect(templateVariant(undefined)).toBeNull()
  })
})

describe("PartialIndex", () => {
  const index = new PartialIndex(["app/views"], new Map([
    ["users/card", declaration("app/views/users/_card.html.erb", [{ name: "user", required: true }])],
    ["application/flash", declaration("app/views/application/_flash.html.erb", [{ name: "message", required: true }])],
  ]))

  test("looks a partial up by its fully qualified name", () => {
    expect(index.lookup("users/card", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("looks a partial up relative to the rendering template", () => {
    expect(index.lookup("card", "app/views/users/show.html.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("falls back to the application directory", () => {
    expect(index.lookup("flash", "app/views/posts/index.html.erb")?.file).toBe("app/views/application/_flash.html.erb")
  })

  test("returns null for an unknown partial", () => {
    expect(index.lookup("users/missing", "app/views/posts/index.html.erb")).toBeNull()
  })

  test("tolerates an unknown source file", () => {
    expect(index.lookup("users/card", undefined)?.file).toBe("app/views/users/_card.html.erb")
  })

  test("round trips through its serialized form", () => {
    const restored = PartialIndex.from(index.toJSON())

    expect(restored.viewRoots).toEqual(["app/views"])
    expect(restored.size).toBe(2)
    expect(restored.lookup("users/card", "app/views/posts/index.html.erb")?.locals).toEqual([{ name: "user", required: true }])
  })

  test("round trips its variants through its serialized form", () => {
    const partials = new PartialIndex(["app/views"], new Map(index.entries()))

    partials.update(declaration("app/views/users/_card.html+phone.erb", [{ name: "phone", required: true }]))

    const restored = PartialIndex.from(structuredClone(partials.toJSON()))

    expect(restored.lookup("users/card", "app/views/posts/index.html+phone.erb")?.locals).toEqual([{ name: "phone", required: true }])
    expect(restored.lookup("users/card", "app/views/posts/index.html.erb")?.locals).toEqual([{ name: "user", required: true }])
  })

  test("survives structuredClone on its way into a worker", () => {
    const restored = PartialIndex.from(structuredClone(index.toJSON()))

    expect(restored.lookup("flash", "app/views/posts/index.html.erb")?.file).toBe("app/views/application/_flash.html.erb")
  })
})

describe("PartialIndex updates", () => {
  function index(): PartialIndex {
    return new PartialIndex(["app/views"], new Map([
      ["users/card", declaration("app/views/users/_card.html.erb", [{ name: "user", required: true }])],
    ]))
  }

  test("replaces the declaration of an indexed partial", () => {
    const partials = index()

    expect(partials.update(declaration("app/views/users/_card.html.erb", [
      { name: "user", required: true },
      { name: "size", required: true },
    ]))).toBe("users/card")

    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")?.locals).toHaveLength(2)
    expect(partials.size).toBe(1)
  })

  test("adds a partial that was not indexed yet", () => {
    const partials = index()

    expect(partials.update(declaration("app/views/users/_avatar.html.erb", [{ name: "user", required: true }]))).toBe("users/avatar")
    expect(partials.lookup("users/avatar", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_avatar.html.erb")
    expect(partials.size).toBe(2)
  })

  test("indexes an added partial for relative and application lookups", () => {
    const partials = index()

    partials.update(declaration("app/views/application/_flash.html.erb", [{ name: "message", required: true }]))

    expect(partials.lookup("flash", "app/views/posts/index.html.erb")?.file).toBe("app/views/application/_flash.html.erb")
  })

  test("ignores a file that is not a partial", () => {
    const partials = index()

    expect(partials.update(declaration("app/views/users/show.html.erb", []))).toBeNull()
    expect(partials.size).toBe(1)
  })

  test("ignores a file outside the view root", () => {
    const partials = index()

    expect(partials.update(declaration("app/components/_card.html.erb", []))).toBeNull()
    expect(partials.size).toBe(1)
  })

  test("does not let a lower ranked template take over an indexed name", () => {
    const partials = index()

    expect(partials.update(declaration("app/views/users/_card.turbo_stream.erb", []))).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_card.html.erb")
    expect(partials.lookup("users/card", "app/views/posts/index.turbo_stream.erb")?.file).toBe("app/views/users/_card.turbo_stream.erb")
  })

  test("does not let a variant take over from the base template", () => {
    const partials = index()

    expect(partials.update(declaration("app/views/users/_card.html+phone.erb", []))).toBe("users/card")
    expect(partials.update(declaration("app/views/users/_card.en.html.erb", []))).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_card.html.erb")
    expect(partials.size).toBe(1)
  })

  test("reports the name when a candidate other than the winner changes", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.turbo_stream.erb", []))

    expect(partials.update(declaration("app/views/users/_card.turbo_stream.erb", [{ name: "user", required: true }]))).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.turbo_stream.erb")?.locals).toEqual([{ name: "user", required: true }])
  })

  test("reports the name when a candidate other than the winner is removed", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.turbo_stream.erb", []))

    expect(partials.remove("app/views/users/_card.turbo_stream.erb")).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.turbo_stream.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("keeps a variant caller inside the format of the resolved partial", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.json+phone.erb", []))

    expect(partials.lookup("users/card", "app/views/users/index.html+phone.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("promotes a surviving variant after the elected one is removed", () => {
    const partials = new PartialIndex(["app/views", "engine/views"], new Map([
      ["users/card", declaration("engine/views/users/_card.html.erb", [])],
    ]))

    partials.update(declaration("engine/views/users/_card.html+phone.erb", []))
    partials.update(declaration("app/views/users/_card.html+phone.erb", []))
    partials.remove("app/views/users/_card.html+phone.erb")

    expect(partials.lookup("users/card", "app/views/users/index.html+phone.erb")?.file).toBe("engine/views/users/_card.html+phone.erb")
  })

  test("reaches the variant of the format the caller asked for", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.html+phone.erb", []))
    partials.update(declaration("app/views/users/_card.turbo_stream.erb", []))
    partials.update(declaration("app/views/users/_card.turbo_stream+phone.erb", []))

    expect(partials.lookup("users/card", "app/views/users/index.turbo_stream+phone.erb")?.file)
      .toBe("app/views/users/_card.turbo_stream+phone.erb")
  })

  test("prefers a matching variant over a localised base for a formatless caller", () => {
    const partials = new PartialIndex(["app/views"], new Map([
      ["users/card", declaration("app/views/users/_card.en.html.erb", [])],
    ]))

    partials.update(declaration("app/views/users/_card.html+phone.erb", []))

    expect(partials.lookup("users/card", "app/views/users/index+phone.erb")?.file)
      .toBe("app/views/users/_card.html+phone.erb")
  })

  test("round trips a partial named like an object prototype key", () => {
    const partials = new PartialIndex(["app/views"], new Map([
      ["__proto__", declaration("app/views/___proto__.html.erb", [])],
    ]))

    partials.update(declaration("app/views/___proto__.turbo_stream.erb", []))

    const restored = PartialIndex.from(structuredClone(partials.toJSON()))

    expect(restored.lookup("__proto__", "app/views/index.turbo_stream.erb")?.file)
      .toBe("app/views/___proto__.turbo_stream.erb")
  })

  test("reports nothing when a file the index never held is removed", () => {
    const partials = index()

    expect(partials.remove("app/views/users/_missing.html.erb")).toBeNull()
  })

  test("indexes a variant for callers of the same variant", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.html+phone.erb", [{ name: "user", required: true }]))

    expect(partials.lookup("users/card", "app/views/posts/index.html+phone.erb")?.file).toBe("app/views/users/_card.html+phone.erb")
    expect(partials.lookup("users/card", "app/views/posts/index.html+tablet.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("prefers the html variant over the locale variant of the same variant", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.en.html+phone.erb", []))
    partials.update(declaration("app/views/users/_card.html+phone.erb", []))
    partials.update(declaration("app/views/users/_card.en.html+phone.erb", []))

    expect(partials.lookup("users/card", "app/views/posts/index.html+phone.erb")?.file).toBe("app/views/users/_card.html+phone.erb")
  })

  test("falls back to the base template once the variant is removed", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_card.html+phone.erb", []))

    expect(partials.remove("app/views/users/_card.html+phone.erb")).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html+phone.erb")?.file).toBe("app/views/users/_card.html.erb")
    expect(partials.size).toBe(1)
  })

  test("lets the base template take over from a variant", () => {
    const partials = new PartialIndex(["app/views"], new Map([
      ["users/card", declaration("app/views/users/_card.en.html.erb", [{ name: "user", required: true }])],
    ]))

    expect(partials.update(declaration("app/views/users/_card.html.erb", [{ name: "user", required: true }]))).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_card.html.erb")
    expect(partials.size).toBe(1)
  })

  test("keeps the displaced variant for its own callers when the base template takes over", () => {
    const partials = new PartialIndex(["app/views"], new Map([
      ["users/card", declaration("app/views/users/_card.html+phone.erb", [])],
    ]))

    partials.update(declaration("app/views/users/_card.html.erb", []))

    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_card.html.erb")
    expect(partials.lookup("users/card", "app/views/posts/index.html+phone.erb")?.file).toBe("app/views/users/_card.html+phone.erb")
    expect(partials.remove("app/views/users/_card.html+phone.erb")).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html+phone.erb")?.file).toBe("app/views/users/_card.html.erb")
  })

  test("removes an indexed partial", () => {
    const partials = index()

    expect(partials.remove("app/views/users/_card.html.erb")).toBe("users/card")
    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")).toBeNull()
    expect(partials.size).toBe(0)
  })

  test("ignores removing a file that does not hold the name", () => {
    const partials = index()

    expect(partials.remove("app/views/users/_card.turbo_stream.erb")).toBeNull()
    expect(partials.size).toBe(1)
  })

  test("ignores removing an unknown partial", () => {
    const partials = index()

    expect(partials.remove("app/views/users/_avatar.html.erb")).toBeNull()
    expect(partials.size).toBe(1)
  })

  test("handles a rename as a remove and an update", () => {
    const partials = index()

    partials.remove("app/views/users/_card.html.erb")
    partials.update(declaration("app/views/users/_tile.html.erb", [{ name: "user", required: true }]))

    expect(partials.lookup("users/card", "app/views/posts/index.html.erb")).toBeNull()
    expect(partials.lookup("users/tile", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_tile.html.erb")
  })

  test("carries updates into the serialized form", () => {
    const partials = index()

    partials.update(declaration("app/views/users/_avatar.html.erb", [{ name: "user", required: true }]))
    partials.remove("app/views/users/_card.html.erb")

    const restored = PartialIndex.from(structuredClone(partials.toJSON()))

    expect(restored.size).toBe(1)
    expect(restored.lookup("users/avatar", "app/views/posts/index.html.erb")?.file).toBe("app/views/users/_avatar.html.erb")
  })
})

describe("declarationFromDocument", () => {
  test("reads required and optional locals", () => {
    const result = Herb.parse(`<%# locals: (user:, size: "large") %>\n`, { strict_locals: true })

    expect(declarationFromDocument(result.value, "app/views/users/_card.html.erb")).toEqual({
      file: "app/views/users/_card.html.erb",
      hasDeclaration: true,
      hasKeywordRest: false,
      locals: [{ name: "user", required: true }, { name: "size", required: false, defaultSource: '"large"' }],
      location: { line: 1, column: 0 },
    })
  })

  test("records where the declaration sits", () => {
    const result = Herb.parse(`\n<%# locals: (user:) %>\n`, { strict_locals: true })

    expect(declarationFromDocument(result.value, "app/views/users/_card.html.erb").location).toEqual({ line: 2, column: 0 })
  })

  test("leaves the location unset without a declaration", () => {
    const result = Herb.parse(`<h1>hi</h1>\n`, { strict_locals: true })

    expect(declarationFromDocument(result.value, "app/views/users/_card.html.erb").location).toBeUndefined()
  })

  test("records a keyword rest separately from the locals", () => {
    const result = Herb.parse(`<%# locals: (user:, **) %>\n`, { strict_locals: true })
    const declaration = declarationFromDocument(result.value, "app/views/users/_card.html.erb")

    expect(declaration.hasKeywordRest).toBe(true)
    expect(declaration.locals).toEqual([{ name: "user", required: true }])
  })

  test("reports a partial without a declaration", () => {
    const result = Herb.parse(`<div>Hello</div>\n`, { strict_locals: true })
    const declaration = declarationFromDocument(result.value, "app/views/users/_card.html.erb")

    expect(declaration.hasDeclaration).toBe(false)
    expect(declaration.locals).toEqual([])
  })

  test("reports an empty declaration as a declaration", () => {
    const result = Herb.parse(`<%# locals: () %>\n`, { strict_locals: true })
    const declaration = declarationFromDocument(result.value, "app/views/users/_card.html.erb")

    expect(declaration.hasDeclaration).toBe(true)
    expect(declaration.locals).toEqual([])
  })
})
