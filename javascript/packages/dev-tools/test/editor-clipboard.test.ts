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

describe("the copied feedback", () => {
  test("shows a toast with the copied path", async () => {
    stubClipboard()

    overlay = new HerbOverlay()
    ;(overlay as any).projectPath = "/app"
    ;(overlay as any).preferredEditor = "clipboard"

    overlay.openFileInEditor("app/views/posts/index.html.erb", 12, 4)

    await vi.waitFor(() => expect(document.querySelector(".herb-copy-toast")).not.toBeNull())

    expect(toastState()).toEqual({
      label: "Copied",
      path: "/app/app/views/posts/index.html.erb:12:4",
      visible: true,
      failed: false,
      role: "status",
    })
  })

  test("says the copy failed when the clipboard rejects", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("denied")))
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(console, "log").mockImplementation(() => {})

    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    overlay.openFileInEditor("/app/app/views/posts/show.html.erb", 3, 1)

    await vi.waitFor(() => expect(document.querySelector(".herb-copy-toast")).not.toBeNull())

    expect(toastState()).toEqual({
      label: "Copy failed",
      path: "/app/app/views/posts/show.html.erb:3:1",
      visible: true,
      failed: true,
      role: "status",
    })
  })

  test("says the copy failed when the page has no Clipboard API", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true })
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const log = vi.spyOn(console, "log").mockImplementation(() => {})

    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    expect(() => overlay!.openFileInEditor("/app/app/views/posts/show.html.erb", 3, 1)).not.toThrow()

    await vi.waitFor(() => expect(document.querySelector(".herb-copy-toast")).not.toBeNull())

    expect({
      toast: toastState(),
      error: error.mock.calls.map(([message, reason]) => [message, (reason as Error).message]),
      log: log.mock.calls,
    }).toEqual({
      toast: {
        label: "Copy failed",
        path: "/app/app/views/posts/show.html.erb:3:1",
        visible: true,
        failed: true,
        role: "status",
      },
      error: [["Failed to copy file path:", "The Clipboard API is not available on this page. It requires a secure context, like HTTPS or localhost."]],
      log: [["Open in editor: /app/app/views/posts/show.html.erb:3:1"]],
    })
  })

  test("hides the toast again after a moment", async () => {
    stubClipboard()

    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    overlay.openFileInEditor("/app/a.html.erb", 1, 1)
    await vi.waitFor(() => expect(document.querySelector(".herb-copy-toast")).not.toBeNull())

    vi.useFakeTimers()

    overlay.openFileInEditor("/app/b.html.erb", 2, 1)
    await vi.waitFor(() => expect(toastState()?.path).toBe("/app/b.html.erb:2:1"))

    const states: boolean[] = []

    vi.advanceTimersByTime(1000)
    states.push(toastState()!.visible)

    vi.advanceTimersByTime(1000)
    states.push(toastState()!.visible)

    vi.useRealTimers()

    expect(states).toEqual([true, false])
  })

  test("is removed when the overlay is destroyed", async () => {
    stubClipboard()

    overlay = new HerbOverlay()
    ;(overlay as any).preferredEditor = "clipboard"

    overlay.openFileInEditor("/app/a.html.erb", 1, 1)
    await vi.waitFor(() => expect(document.querySelector(".herb-copy-toast")).not.toBeNull())

    overlay.destroy()

    expect(document.querySelectorAll(".herb-copy-toast").length).toBe(0)
  })
})

function toastState() {
  const toast = document.querySelector(".herb-copy-toast")

  if (!toast) {
    return null
  }

  return {
    label: toast.querySelector(".herb-copy-toast-label")?.textContent,
    path: toast.querySelector(".herb-copy-toast-path")?.textContent,
    visible: toast.classList.contains("visible"),
    failed: toast.classList.contains("failed"),
    role: toast.getAttribute("role"),
  }
}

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
