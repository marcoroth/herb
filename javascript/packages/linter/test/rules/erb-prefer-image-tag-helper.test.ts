import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBPreferImageTagHelperRule } from "../../src/rules/erb-prefer-image-tag-helper.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBPreferImageTagHelperRule)

describe("erb-prefer-image-tag-helper", () => {
  test("passes for regular img tags without ERB", () => {
    assertNoOffenses('<img src="/logo.png" alt="Company logo">', { framework: "actionview" })
  })

  test("passes for image_tag helper usage", () => {
    assertNoOffenses('<%= image_tag "logo.png", alt: "Company logo", class: "logo" %>', { framework: "actionview" })
  })

  test("fails for img with image_path helper", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag image_path("logo.png"), alt: "..." %>` instead.')

    assertOffenses('<img src="<%= image_path("logo.png") %>" alt="Logo">', { framework: "actionview" })
  })

  test("fails for img with asset_path helper", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag asset_path("banner.jpg"), alt: "..." %>` instead.')

    assertOffenses('<img src="<%= asset_path("banner.jpg") %>" alt="Banner">', { framework: "actionview" })
  })

  test("handles self-closing img tags with image_path", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag image_path("logo.png"), alt: "..." %>` instead.')

    assertOffenses('<img src="<%= image_path("logo.png") %>" alt="Logo" />', { framework: "actionview" })
  })

  test("ignores non-img tags with image_path", () => {
    assertNoOffenses('<div data-background="<%= image_path("bg.jpg") %>">Content</div>', { framework: "actionview" })
  })

  test("fails for img with Rails URL helpers", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{Rails.application.routes.url_helpers.root_url}/icon.png", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= Rails.application.routes.url_helpers.root_url %>/icon.png" alt="Logo">', { framework: "actionview" })
  })

  test("fails for img with root_url helper", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{root_url}/banner.jpg", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= root_url %>/banner.jpg" alt="Banner">', { framework: "actionview" })
  })

  test("fails for img with custom path helpers", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{admin_path}/icon.png", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= admin_path %>/icon.png" alt="Admin icon">', { framework: "actionview" })
  })

  test("fails for img with dynamic user avatar URL", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag user.avatar.url, alt: "..." %>` instead.')

    assertOffenses('<img src="<%= user.avatar.url %>" alt="User avatar">', { framework: "actionview" })
  })

  test("fails for img with dynamic product image", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag product.image, alt: "..." %>` instead.')

    assertOffenses('<img src="<%= product.image %>" alt="Product image">', { framework: "actionview" })
  })

  test("fails for img with any ERB expression", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag @company.logo_path, alt: "..." %>` instead.')

    assertOffenses('<img src="<%= @company.logo_path %>" alt="Company logo">', { framework: "actionview" })
  })

  test("fails for img with multiple ERB expressions", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{base_url}#{image_path("logo.png")}", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= base_url %><%= image_path("logo.png") %>" alt="Logo">', { framework: "actionview" })
  })

  test("fails for img with ERB expression containing string literal", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{root_path}#{"icon.png"}", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= root_path %><%= "icon.png" %>" alt="Icon">', { framework: "actionview" })
  })

  test("fails for img with ERB expression containing string literal followed by another ERB tag", () => {
    expectOffense('Prefer `image_tag` helper over manual `<img>` with dynamic ERB expressions. Use `<%= image_tag "#{root_path}/assets/#{"icon.png"}", alt: "..." %>` instead.')

    assertOffenses('<img src="<%= root_path %>/assets/<%= "icon.png" %>" alt="Icon">', { framework: "actionview" })
  })

  test("shouldn't flag empty src attribute", () => {
    assertNoOffenses('<img src="" alt="Empty"><img src="    " alt="Empty">', { framework: "actionview" })
  })

  test("passes for img tags with static paths only", () => {
    assertNoOffenses(dedent`
      <div>
        <img src="/images/logo.png" alt="Logo">
        <img src="https://example.com/image.jpg" alt="External image">
        <img src="logo.png" alt="Relative path">
      </div>
    `, { framework: "actionview" })
  })

  test("passes for data URIs with embedded ERB content", () => {
    assertNoOffenses('<img src="data:image/png;base64,<%= base64_encoded_logo_image %>" alt="Logo">', { framework: "actionview" })
  })

  test("passes for mixed static and ERB content in src", () => {
    assertNoOffenses('<img src="https://example.com/<%= user.id %>/avatar.png" alt="User avatar">', { framework: "actionview" })
  })

  test("passes for data URI with SVG and embedded ERB", () => {
    assertNoOffenses('<img src="data:image/svg+xml,<svg><text><%= user_name %></text></svg>" alt="SVG">', { framework: "actionview" })
  })

  test("passes for data URI with PNG", () => {
    assertNoOffenses('<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2W2n8AAAAASUVORK5CYII=" alt="1x1 transparent image">', { framework: "actionview" })
  })

  test("passes for data URI with PNG with ERB", () => {
    assertNoOffenses('<img src="data:image/png;base64,<%= File.read("image.png").to_base64 %>" alt="1x1 transparent image">', { framework: "actionview" })
  })

  test("passes for img with only https URL", () => {
    assertNoOffenses('<img src="https://example.com/image.jpg" alt="External image">', { framework: "actionview" })
  })

  test("passes for img with only http URL", () => {
    assertNoOffenses('<img src="http://example.com/image.jpg" alt="External image">', { framework: "actionview" })
  })

  test("passes for image_tag with string source", () => {
    assertNoOffenses('<%= image_tag "logo.png", alt: "Company logo" %>', { framework: "actionview" })
  })

  test("passes for image_tag with ruby expression source", () => {
    assertNoOffenses('<%= image_tag user.avatar, alt: "Avatar" %>', { framework: "actionview" })
  })

  test("passes for image_tag with image_path source", () => {
    assertNoOffenses('<%= image_tag image_path("logo.png"), alt: "Logo" %>', { framework: "actionview" })
  })

  test("passes for image_tag with asset_path source", () => {
    assertNoOffenses('<%= image_tag asset_path("banner.jpg"), alt: "Banner" %>', { framework: "actionview" })
  })

  describe("non-Action View frameworks", () => {
    test("passes for img with ERB expression when the framework is not Action View", () => {
      assertNoOffenses('<img src="<%= image_path("logo.png") %>" alt="Logo">', { framework: "ruby" })
    })

    test("passes for img with ERB expression when the framework is Hanami", () => {
      assertNoOffenses('<img src="<%= image_path("logo.png") %>" alt="Logo">', { framework: "hanami" })
    })

    test("passes for img with ERB expression when no framework is configured", () => {
      assertNoOffenses('<img src="<%= image_path("logo.png") %>" alt="Logo">', { framework: undefined })
    })
  })
})
