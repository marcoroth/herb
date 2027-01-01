import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { HerbClient } from "../src/dev-server/client"

function connectionUrl(client: HerbClient): string {
  return client["connection"]["options"].url
}

beforeEach(() => {
  document.head.innerHTML = ""
  document.body.innerHTML = ""
})

afterEach(() => {
  document.head.innerHTML = ""
  document.body.innerHTML = ""
})

describe("dev server WebSocket URL", () => {
  test("keeps the localhost default", () => {
    const client = new HerbClient()

    expect(connectionUrl(client)).toBe("ws://localhost:8592")
    expect(client.getPort()).toBe(8592)
  })

  test("accepts a full secure WebSocket URL with a path", () => {
    const client = new HerbClient({ url: "wss://myapp.test/__herb" })

    expect(connectionUrl(client)).toBe("wss://myapp.test/__herb")
    expect(client.getPort()).toBe(443)
  })

  test("reads a full URL from the page for auto-initialized clients", () => {
    document.head.innerHTML = `
      <meta name="herb-dev-server-port" content="8592">
      <meta name="herb-dev-server-url" content="wss://myapp.test:9443/__herb">
    `

    const client = new HerbClient()

    expect(connectionUrl(client)).toBe("wss://myapp.test:9443/__herb")
    expect(client.getPort()).toBe(9443)
  })

  test("prefers an explicit URL over the meta tag and legacy connection options", () => {
    document.head.innerHTML =
      '<meta name="herb-dev-server-url" content="wss://meta.test/__herb">'

    const client = new HerbClient({
      url: "wss://configured.test/__herb",
      host: "ignored.test",
      port: 9999,
    })

    expect(connectionUrl(client)).toBe("wss://configured.test/__herb")
    expect(client.getPort()).toBe(443)
  })

  test("prefers an explicit port over the URL meta tag", () => {
    document.head.innerHTML =
      '<meta name="herb-dev-server-url" content="wss://meta.test/__herb">'

    const client = new HerbClient({ port: 9999 })

    expect(connectionUrl(client)).toBe("ws://localhost:9999")
    expect(client.getPort()).toBe(9999)
  })

  test("prefers an explicit host over the URL meta tag", () => {
    document.head.innerHTML =
      '<meta name="herb-dev-server-url" content="wss://meta.test/__herb">'

    const client = new HerbClient({ host: "configured.test" })

    expect(connectionUrl(client)).toBe("ws://configured.test:8592")
    expect(client.getPort()).toBe(8592)
  })

  test("falls back to the URL meta tag when the URL option is blank", () => {
    document.head.innerHTML =
      '<meta name="herb-dev-server-url" content="wss://meta.test/__herb">'

    const client = new HerbClient({ url: " " })

    expect(connectionUrl(client)).toBe("wss://meta.test/__herb")
    expect(client.getPort()).toBe(443)
  })

  test("falls back to the localhost default when the URL option is blank", () => {
    const client = new HerbClient({ url: "" })

    expect(connectionUrl(client)).toBe("ws://localhost:8592")
    expect(client.getPort()).toBe(8592)
  })

  test("derives the port from an https URL", () => {
    const client = new HerbClient({ url: "https://myapp.test/__herb" })

    expect(client.getPort()).toBe(443)
  })

  test("derives the port of a relative URL from the page", () => {
    const client = new HerbClient({ url: "/__herb" })

    expect(client.getPort()).toBe(parseInt(window.location.port, 10))
  })

  test("derives the port of a relative URL from the base element", () => {
    document.head.innerHTML = '<base href="https://myapp.test:8443/">'

    const client = new HerbClient({ url: "/__herb" })

    expect(client.getPort()).toBe(8443)
  })
})
