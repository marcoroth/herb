import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { HerbClient } from "../src/dev-server/client"
import { needsAllowedOrigin } from "../src/dev-server/allowed-origins"
import { UnavailableAlert } from "../src/dev-server/unavailable-alert"
import { DEV_SERVER_COMMAND } from "../src/dev-server/types"

const ALERT = "#herbDevServerUnavailableAlert"

function alert(): HTMLElement | null {
  return document.querySelector(ALERT)
}

function commands(): (string | null)[] {
  return Array.from(alert()!.querySelectorAll("code")).map(code => code.textContent)
}

beforeEach(() => {
  document.body.innerHTML = ""
  UnavailableAlert.reset()
})

afterEach(() => {
  document.body.innerHTML = ""
  UnavailableAlert.reset()
})

describe("the dev server unavailable alert", () => {
  test("names the command that starts the dev server", () => {
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    expect(alert()?.querySelector("code")?.textContent).toBe(DEV_SERVER_COMMAND)
    expect(DEV_SERVER_COMMAND).toBe("bundle exec herb dev")
  })

  test("names the port nothing answered on, since a project can move it", () => {
    UnavailableAlert.show({ port: 4000, onRetry: () => {} })

    expect(alert()?.textContent).toContain("port 4000")
  })

  test("shows how to allow the origin of a page the server refuses by default", () => {
    UnavailableAlert.show({ port: 8592, origin: "https://dev.example.com", onRetry: () => {} })

    expect(commands()).toEqual([DEV_SERVER_COMMAND, "HERB_DEV_ALLOWED_ORIGINS=https://dev.example.com bundle exec herb dev"])
  })

  test("says to keep the origins that are already allowed, since the command replaces the list", () => {
    UnavailableAlert.show({ port: 8592, origin: "https://dev.example.com", onRetry: () => {} })

    expect(alert()?.textContent).toContain("add any others you already allow, separated by commas")
  })

  test("leaves allowed origins out on a page the server already trusts", () => {
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    expect(commands()).toEqual([DEV_SERVER_COMMAND])
  })

  test("draws one alert however often the connection fails again", () => {
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    expect(document.querySelectorAll(ALERT)).toHaveLength(1)
  })

  test("retries and takes itself off the page when the button is pressed", () => {
    const onRetry = vi.fn()

    UnavailableAlert.show({ port: 8592, onRetry })

    const retry = Array.from(alert()!.querySelectorAll("button")).find(button => button.textContent === "Retry")

    retry!.click()

    expect(onRetry).toHaveBeenCalledOnce()
    expect(alert()).toBeNull()
  })

  test("stays away once dismissed, so a page nobody is debugging stays quiet", () => {
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    const dismiss = Array.from(alert()!.querySelectorAll("button")).find(button => button.textContent !== "Retry")

    dismiss!.click()

    expect(alert()).toBeNull()

    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    expect(alert()).toBeNull()
  })

  test("comes back after a connection, which makes the next outage news again", () => {
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    const dismiss = Array.from(alert()!.querySelectorAll("button")).find(button => button.textContent !== "Retry")

    dismiss!.click()

    UnavailableAlert.reset()
    UnavailableAlert.show({ port: 8592, onRetry: () => {} })

    expect(alert()).not.toBeNull()
  })
})

describe("needsAllowedOrigin", () => {
  test.each([
    "http://localhost:3000",
    "https://localhost",
    "http://myapp.localhost:3000",
    "https://myapp.test",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("is false for %s, which the server trusts by default", (origin) => {
    expect(needsAllowedOrigin(origin)).toBe(false)
  })

  test.each([
    "https://dev.example.com",
    "http://192.168.1.20:3000",
    "http://notlocalhost:3000",
    "https://localhost.example.com",
    "https://myapp.test.example.com",
    "http://lvh.me:3000",
  ])("is true for %s", (origin) => {
    expect(needsAllowedOrigin(origin)).toBe(true)
  })

  test.each(["null", "file://", ""])("is false for %j, which the server cannot allow", (origin) => {
    expect(needsAllowedOrigin(origin)).toBe(false)
  })
})

describe("a client that cannot reach the dev server", () => {
  test("holds the hint back on the first failed attempt, which is usually a restart", () => {
    const client = new HerbClient({ port: 8592 })

    client["onReconnecting"](1, 10, 1000)

    expect(alert()).toBeNull()
  })

  test("shows the hint once the server has stayed silent, without waiting to give up", () => {
    const client = new HerbClient({ port: 8592 })

    client["onReconnecting"](3, 10, 4000)

    expect(alert()?.textContent).toContain(DEV_SERVER_COMMAND)
  })

  test("keeps quiet while a server it already reached is coming back", () => {
    const client = new HerbClient({ port: 8592 })

    client["hasConnectedBefore"] = true
    client["onReconnecting"](5, 10, 4000)

    expect(alert()).toBeNull()
  })

  test("shows the hint once it gives up, even on a server it had reached", () => {
    const client = new HerbClient({ port: 8592 })

    client["hasConnectedBefore"] = true
    client["onGivenUp"]()

    expect(alert()?.textContent).toContain(DEV_SERVER_COMMAND)
  })

  test("takes the hint off the page as soon as the server answers", () => {
    const client = new HerbClient({ port: 8592 })

    client["onGivenUp"]()
    client["onConnect"]()

    expect(alert()).toBeNull()
  })
})
