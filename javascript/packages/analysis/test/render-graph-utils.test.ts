import { describe, expect, test } from "vitest"

import { layoutCallSite } from "../src/render-graph-utils"

describe("layoutCallSite", () => {
  test("keeps the layout as the caller when the placement carries other call site fields", () => {
    const placement = { caller: "app/views/posts/index.html.erb", locals: ["post"], ancestors: ["body"] }

    expect(layoutCallSite("app/views/layouts/application.html.erb", { placement })).toEqual({
      caller: "app/views/layouts/application.html.erb",
      locals: [],
      ancestors: ["body"],
      via: "layout",
    })
  })
})
