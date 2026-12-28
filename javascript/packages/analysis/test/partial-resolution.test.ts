import { describe, test, expect } from "vitest"

import {
  formatOf,
  hasLocale,
  variantOf,
  isPartialPath,
  partialNameForFile,
  resolvePartial,
} from "../src/partial-resolution"

import type { PartialPaths } from "../src/partial-resolution"

const VIEW_ROOT = "app/views"

function paths(files: string[]): PartialPaths {
  const index: PartialPaths = new Map()

  for (const file of files) {
    const name = partialNameForFile(file, VIEW_ROOT)

    if (name !== null && !index.has(name)) index.set(name, file)
  }

  return index
}

describe("@herb-tools/core", () => {
  describe("isPartialPath", () => {
    test("accepts variants of a partial", () => {
      expect(isPartialPath("app/views/users/_card.html+phone.erb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.html+tablet.herb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.en.html.erb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.json.erb")).toBe(true)
    })

    test("accepts every partial extension", () => {
      expect(isPartialPath("app/views/users/_card.html.erb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.html.herb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.erb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.herb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.turbo_stream.erb")).toBe(true)
      expect(isPartialPath("app/views/users/_card.turbo_stream.herb")).toBe(true)
    })

    test("rejects templates that are not partials", () => {
      expect(isPartialPath("app/views/users/show.html.erb")).toBe(false)
    })

    test("rejects unrelated extensions", () => {
      expect(isPartialPath("app/views/users/_card.html.haml")).toBe(false)
    })

    test("does not care where the file lives", () => {
      expect(isPartialPath("app/components/_card.html.erb")).toBe(true)
      expect(isPartialPath("_card.html.erb")).toBe(true)
    })

    test("normalizes backslash separators", () => {
      expect(isPartialPath("app\\views\\users\\_card.html.erb")).toBe(true)
    })
  })

  describe("partialNameForFile", () => {
    test("builds a name from the directory and the basename", () => {
      expect(partialNameForFile("app/views/users/_card.html.erb", VIEW_ROOT)).toBe("users/card")
    })

    test("builds a name for a partial at the view root", () => {
      expect(partialNameForFile("app/views/_card.html.erb", VIEW_ROOT)).toBe("card")
    })

    test("keeps nested directories in the name", () => {
      expect(partialNameForFile("app/views/admin/users/_card.html.erb", VIEW_ROOT)).toBe("admin/users/card")
    })

    test("strips every extension segment", () => {
      expect(partialNameForFile("app/views/users/_card.turbo_stream.erb", VIEW_ROOT)).toBe("users/card")
    })

    test("returns null for a template that is not a partial", () => {
      expect(partialNameForFile("app/views/users/show.html.erb", VIEW_ROOT)).toBeNull()
    })

    test("returns null for a file outside the view root", () => {
      expect(partialNameForFile("app/components/_card.html.erb", VIEW_ROOT)).toBeNull()
    })

    test("does not treat a sibling directory as inside the view root", () => {
      expect(partialNameForFile("app/views_old/users/_card.html.erb", VIEW_ROOT)).toBeNull()
    })

    test("ignores a trailing slash on the view root", () => {
      expect(partialNameForFile("app/views/users/_card.html.erb", "app/views/")).toBe("users/card")
    })

    test("normalizes backslash separators", () => {
      expect(partialNameForFile("app\\views\\users\\_card.html.erb", "app\\views")).toBe("users/card")
    })

    test("resolves against a project root view root", () => {
      expect(partialNameForFile("users/_card.html.erb", ".")).toBe("users/card")
    })

    test("collapses every variant of a partial onto the same name", () => {
      expect(partialNameForFile("app/views/users/_card.html.erb", VIEW_ROOT)).toBe("users/card")
      expect(partialNameForFile("app/views/users/_card.html+phone.erb", VIEW_ROOT)).toBe("users/card")
      expect(partialNameForFile("app/views/users/_card.html+tablet.herb", VIEW_ROOT)).toBe("users/card")
      expect(partialNameForFile("app/views/users/_card.en.html.erb", VIEW_ROOT)).toBe("users/card")
      expect(partialNameForFile("app/views/users/_card.json.erb", VIEW_ROOT)).toBe("users/card")
      expect(partialNameForFile("app/views/users/_card.turbo_stream.erb", VIEW_ROOT)).toBe("users/card")
    })

    test("returns null for a partial with no name before the extension", () => {
      expect(partialNameForFile("app/views/users/_.html.erb", VIEW_ROOT)).toBeNull()
    })

    test("keeps a name that has no extension at all", () => {
      expect(partialNameForFile("app/views/users/_card", VIEW_ROOT)).toBe("users/card")
    })
  })

  describe("resolvePartial", () => {
    const index = paths([
      "app/views/users/_card.html.erb",
      "app/views/users/_avatar.html.erb",
      "app/views/application/_flash.html.erb",
      "app/views/admin/users/_card.html.erb",
    ])

    test("resolves a fully qualified name", () => {
      expect(resolvePartial("users/card", "app/views/posts/index.html.erb", index, [VIEW_ROOT])).toBe("app/views/users/_card.html.erb")
    })

    test("resolves a bare name against the rendering template's directory", () => {
      expect(resolvePartial("avatar", "app/views/users/show.html.erb", index, [VIEW_ROOT])).toBe("app/views/users/_avatar.html.erb")
    })

    test("falls back to the application directory for a bare name", () => {
      expect(resolvePartial("flash", "app/views/posts/index.html.erb", index, [VIEW_ROOT])).toBe("app/views/application/_flash.html.erb")
    })

    test("prefers the exact name over the relative one", () => {
      expect(resolvePartial("users/card", "app/views/admin/index.html.erb", index, [VIEW_ROOT])).toBe("app/views/users/_card.html.erb")
    })

    test("resolves a qualified name relative to the rendering template's directory", () => {
      const nested = paths(["app/views/admin/users/_card.html.erb"])

      expect(resolvePartial("users/card", "app/views/admin/index.html.erb", nested, [VIEW_ROOT])).toBe("app/views/admin/users/_card.html.erb")
    })

    test("does not fall back to the application directory for a qualified name", () => {
      expect(resolvePartial("users/flash", "app/views/posts/index.html.erb", index, [VIEW_ROOT])).toBeNull()
    })

    test("returns null for an unknown partial", () => {
      expect(resolvePartial("users/missing", "app/views/posts/index.html.erb", index, [VIEW_ROOT])).toBeNull()
    })

    test("resolves from a template at the view root", () => {
      expect(resolvePartial("flash", "app/views/index.html.erb", index, [VIEW_ROOT])).toBe("app/views/application/_flash.html.erb")
    })

    test("resolves from a source file outside the view root", () => {
      expect(resolvePartial("users/card", "app/components/card_component.html.erb", index, [VIEW_ROOT])).toBe("app/views/users/_card.html.erb")
    })

    test("resolves without a known source file", () => {
      expect(resolvePartial("users/card", "", index, [VIEW_ROOT])).toBe("app/views/users/_card.html.erb")
    })
  })
})

describe("formatOf", () => {
  test("reads the format out of a filename", () => {
    expect(formatOf("app/views/posts/_row.html.erb")).toBe("html")
    expect(formatOf("app/views/posts/_row.turbo_stream.erb")).toBe("turbo_stream")
    expect(formatOf("app/views/posts/_row.html.herb")).toBe("html")
    expect(formatOf("app/views/posts/_row.en.html.erb")).toBe("html")
  })

  test("returns null when the filename carries no format", () => {
    expect(formatOf("app/views/posts/_row.erb")).toBeNull()
    expect(formatOf("app/views/posts/_row.herb")).toBeNull()
  })

  test("reads a locale only filename as formatless", () => {
    expect(formatOf("app/views/layouts/application.en.erb")).toBeNull()
    expect(formatOf("app/views/posts/_row.md.erb")).toBeNull()
    expect(formatOf("app/views/layouts/application.en.html.erb")).toBe("html")
    expect(formatOf("app/views/posts/_row.js.erb")).toBe("js")
  })
})

describe("hasLocale", () => {
  test("reads a locale out of a formatless filename", () => {
    expect(hasLocale("app/views/posts/_row.erb")).toBe(false)
    expect(hasLocale("app/views/posts/_row.en.erb")).toBe(true)
    expect(hasLocale("app/views/posts/_row.html.erb")).toBe(false)
    expect(hasLocale("app/views/posts/_row.en.html.erb")).toBe(true)
    expect(hasLocale("app/views/posts/_row.html+phone.erb")).toBe(false)
    expect(hasLocale("app/views/posts/_row.en.html+phone.erb")).toBe(true)
  })
})

describe("variantOf", () => {
  test("reads the variant out of a filename", () => {
    expect(variantOf("app/views/posts/_row.html+mobile.erb")).toBe("mobile")
    expect(variantOf("app/views/posts/_row.html+tablet.herb")).toBe("tablet")
  })

  test("returns null when the filename carries no variant", () => {
    expect(variantOf("app/views/posts/_row.html.erb")).toBeNull()
    expect(variantOf("app/views/posts/_row.erb")).toBeNull()
  })

  test("a variant keeps the format of its base template", () => {
    expect(formatOf("app/views/posts/_row.html+mobile.erb")).toBe("html")
    expect(formatOf("app/views/posts/_row.turbo_stream+mobile.erb")).toBe("turbo_stream")
  })
})

describe("format-aware resolution", () => {
  const HTML_CALLER = "app/views/posts/index.html.erb"
  const TURBO_CALLER = "app/views/posts/index.turbo_stream.erb"

  test("a caller reaches the partial matching its own format", () => {
    const index: PartialPaths = new Map([
      ["posts/row", ["app/views/posts/_row.html.erb", "app/views/posts/_row.turbo_stream.erb"]],
    ])

    expect(resolvePartial("posts/row", HTML_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.html.erb")
    expect(resolvePartial("posts/row", TURBO_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.turbo_stream.erb")
  })

  test("a formatless partial serves any caller", () => {
    const index: PartialPaths = new Map([["posts/row", ["app/views/posts/_row.erb"]]])

    expect(resolvePartial("posts/row", TURBO_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.erb")
  })

  test("a formatless partial loses to an exact format match", () => {
    const index: PartialPaths = new Map([
      ["posts/row", ["app/views/posts/_row.erb", "app/views/posts/_row.turbo_stream.erb"]],
    ])

    expect(resolvePartial("posts/row", TURBO_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.turbo_stream.erb")
  })

  test("the plain template is preferred over a variant", () => {
    const index: PartialPaths = new Map([
      ["posts/row", ["app/views/posts/_row.html+mobile.erb", "app/views/posts/_row.html.erb"]],
    ])

    expect(resolvePartial("posts/row", HTML_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.html.erb")
  })

  test("a single file still resolves", () => {
    const index: PartialPaths = new Map([["posts/row", "app/views/posts/_row.html.erb"]])

    expect(resolvePartial("posts/row", HTML_CALLER, index, [VIEW_ROOT])).toBe("app/views/posts/_row.html.erb")
  })
})
