import { describe, test, expect, afterEach, vi } from "vitest"

import { HerbOverlay } from "../src/overlay/overlay"

let overlay: HerbOverlay | null = null

afterEach(() => {
  overlay?.destroy()
  overlay = null
  localStorage.clear()
  document.querySelector('meta[name="herb-default-editor"]')?.remove()
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve())

  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })

  return writeText
}

describe("the copy path to clipboard editor option", () => {
  test("is listed in the editor dropdown", () => {
    overlay = new HerbOverlay()

    const select = document.getElementById("herbEditorSelect") as HTMLSelectElement
    const option = select.querySelector('option[value="clipboard"]')

    expect(option?.textContent).toBe("Copy path to clipboard")
  })

  test("copies the absolute path with line and column instead of opening a URL", () => {
    const writeText = stubClipboard()
    const open = vi.spyOn(window, "open").mockImplementation(() => null)

    overlay = new HerbOverlay()

    const internals = overlay as any
    internals.projectPath = "/app"
    internals.preferredEditor = "clipboard"

    overlay.openFileInEditor("app/views/posts/index.html.erb", 12, 4)

    expect(writeText.mock.calls).toEqual([["/app/app/views/posts/index.html.erb:12:4"]])
    expect(open).not.toHaveBeenCalled()
  })

  test("is picked up as the server default through the meta tag", () => {
    const writeText = stubClipboard()
    const open = vi.spyOn(window, "open").mockImplementation(() => null)

    const meta = document.createElement("meta")
    meta.name = "herb-default-editor"
    meta.content = "clipboard"
    document.head.appendChild(meta)

    overlay = new HerbOverlay()
    overlay.openFileInEditor("/app/app/views/posts/show.html.erb", 3, 1)

    expect(writeText.mock.calls).toEqual([["/app/app/views/posts/show.html.erb:3:1"]])
    expect(open).not.toHaveBeenCalled()
  })

  test("labels the tooltip location as copying the path", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    expect(hoverTooltipLabel(overlay)).toBe("Copy path")
  })

  test("keeps the open in editor label for real editors", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "vscode"

    expect(hoverTooltipLabel(overlay)).toBe("Open in Editor")
  })

  test("relabels an already built tooltip when the editor changes", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "vscode"

    const element = erbElement()
    ;(overlay as any).createHoverTooltip(element, element)

    const select = document.getElementById("herbEditorSelect") as HTMLSelectElement
    select.value = "clipboard"
    select.dispatchEvent(new Event("change"))

    expect(element.querySelector(".herb-location")?.getAttribute("data-tooltip")).toBe("Copy path")
  })
})

describe("the copy path button in the tooltip", () => {
  test("is hidden when the clipboard option is selected", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    expect(copyButtonHidden(overlay)).toBe(true)
  })

  test("is shown for real editors", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "vscode"

    expect(copyButtonHidden(overlay)).toBe(false)
  })

  test("toggles on an already built tooltip when the editor changes", () => {
    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "vscode"

    const element = erbElement()
    ;(overlay as any).createHoverTooltip(element, element)

    const select = document.getElementById("herbEditorSelect") as HTMLSelectElement
    const button = () => element.querySelector(".herb-copy-path-btn") as HTMLButtonElement
    const states: boolean[] = []

    select.value = "clipboard"
    select.dispatchEvent(new Event("change"))
    states.push(button().hasAttribute("hidden"))

    select.value = "zed"
    select.dispatchEvent(new Event("change"))
    states.push(button().hasAttribute("hidden"))

    expect(states).toEqual([true, false])
  })
})

function copyButtonHidden(overlay: HerbOverlay) {
  const element = erbElement()
  ;(overlay as any).createHoverTooltip(element, element)

  return element.querySelector(".herb-copy-path-btn")?.hasAttribute("hidden")
}

function erbElement() {
  const element = document.createElement("span")
  element.setAttribute("data-herb-debug-file-relative-path", "app/views/posts/index.html.erb")
  element.setAttribute("data-herb-debug-line", "1")
  element.setAttribute("data-herb-debug-column", "0")
  element.setAttribute("data-herb-debug-erb", "&lt;%= post.title %&gt;")
  document.body.appendChild(element)

  return element
}

function hoverTooltipLabel(overlay: HerbOverlay) {
  const element = erbElement()
  ;(overlay as any).createHoverTooltip(element, element)

  return element.querySelector(".herb-location")?.getAttribute("data-tooltip")
}
