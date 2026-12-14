import { beforeEach, describe, expect, test } from "vitest"

import { Slots } from "../src/slots/slots"
import { commitAttributes, copyAttributeOwnership, planAttributes } from "../src/markup/attributes"

import type { ApplyReport, PayloadSlots } from "../src/types"

const FILE = "app/views/posts/index.html.erb"
const VERSION = "aaaaaaaa"

let slots: Slots

function mount(markup: string): void {
  document.body.innerHTML = `<!--herb-region:${FILE}:${VERSION}:0-->${markup}<!--/herb-region:${FILE}-->`

  slots = new Slots()
  slots.scan(document.body)
}

function apply(values: PayloadSlots): ApplyReport {
  return slots.apply({ template: FILE, version: VERSION, occurrence: 0, slots: values })
}

function target(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-herb-slot]")!
}

function attributes(element: Element = target()): Record<string, string> {
  return Object.fromEntries([...element.attributes].filter(({ name }) => name !== "data-herb-slot").map(({ name, value }) => [name, value]))
}

describe("an attributes slot", () => {
  beforeEach(() => {
    mount(`<div id="b" title="t" data-herb-slot="0:attributes"><input id="field"></div>`)
  })

  test("writes onto the element it is on, keeping its children, listeners and focus", () => {
    const element = target()
    const field = document.querySelector<HTMLInputElement>("#field")!

    let clicks = 0

    element.addEventListener("click", () => { clicks += 1 })
    field.focus()

    const report = apply({ 0: ` id="a" title="t"` })

    element.click()

    expect(report).toEqual({ applied: 1, deferred: [] })
    expect(target()).toBe(element)
    expect(element.firstElementChild).toBe(field)
    expect(document.activeElement).toBe(field)
    expect(clicks).toBe(1)
    expect(attributes()).toEqual({ id: "a", title: "t" })
  })

  test("adds, changes and removes from the first update on", () => {
    apply({ 0: `id="c" lang="en" hidden` })

    expect(attributes()).toEqual({ id: "c", lang: "en", hidden: "" })

    apply({ 0: `title="back"` })

    expect(attributes()).toEqual({ title: "back" })
  })

  test("removes everything it holds for an empty value and for nil", () => {
    apply({ 0: "" })

    expect(attributes()).toEqual({})

    apply({ 0: `id="a"` })
    apply({ 0: null })

    expect(attributes()).toEqual({})
  })

  test("leaves attributes added in the browser alone", () => {
    target().setAttribute("data-open", "true")

    apply({ 0: `id="a"` })
    apply({ 0: `lang="en"` })

    expect(attributes()).toEqual({ "data-open": "true", lang: "en" })
  })

  test("says nothing and writes nothing when the value is what the page shows", () => {
    expect(apply({ 0: `title="t" id="b"` })).toEqual({ applied: 0, deferred: [] })
  })

  test("reverts the first write and a later one", () => {
    const first = slots.transaction(() => apply({ 0: `id="a" lang="en"` }))

    slots.revert(first.token!)

    expect(attributes()).toEqual({ id: "b", title: "t" })

    apply({ 0: `id="c"` })

    const second = slots.transaction(() => apply({ 0: `hidden` }))

    slots.revert(second.token!)

    expect(attributes()).toEqual({ id: "c" })

    apply({ 0: "" })

    expect(attributes()).toEqual({})
  })

  test("reads its value back through currentText and takes it again through update", () => {
    const slot = slots.slot(FILE, 0)!

    expect(slots.currentText(slot)).toBe(`id="b" title="t"`)

    slots.update(slot, `id="b" title="&quot;q&quot; &amp; more"`)

    expect(attributes()).toEqual({ id: "b", title: `"q" & more` })
    expect(slots.currentText(slot)).toBe(`id="b" title="&quot;q&quot; &amp; more"`)
  })
})

describe("what an attributes slot owns", () => {
  test("leaves attributes added in the browser alone and in place", () => {
    mount(`<div id="a" data-herb-slot="0:attributes"></div>`)

    target().setAttribute("data-controller", "menu")

    apply({ 0: `id="a" lang="en"` })

    expect(attributes()).toEqual({ id: "a", "data-controller": "menu", lang: "en" })
    expect([...target().attributes].map(({ name }) => name)).toEqual(["id", "data-herb-slot", "data-controller", "lang"])

    apply({ 0: "" })

    expect(attributes()).toEqual({ "data-controller": "menu" })
  })

  test("reads back what it wrote", () => {
    mount(`<div id="a" lang="en" data-herb-slot="0:attributes"></div>`)

    const slot = slots.slot(FILE, 0)!

    expect(slots.attributesValue(slot)).toBe(`id="a" lang="en"`)

    apply({ 0: `title="a &amp; b"` })

    expect(slots.attributesValue(slot)).toBe(`title="a &amp; b"`)

    apply({ 0: "" })

    expect(slots.attributesValue(slot)).toBe("")
  })

  test("reads the live value of what it owns", () => {
    mount(`<div data-herb-slot="0:attributes"></div>`)

    const slot = slots.slot(FILE, 0)!

    apply({ 0: `title="server" lang="en"` })

    target().setAttribute("title", "browser")
    target().removeAttribute("lang")

    expect(slots.attributesValue(slot)).toBe(`title="browser"`)
  })

  test("defers when two attributes slots share an element", () => {
    mount(`<div id="a" lang="en" data-herb-slot="0:attributes 1:attributes"></div>`)

    const report = apply({ 0: `id="b"` })

    expect(report.deferred.map(({ index, reason }) => [index, reason])).toEqual([[0, "partial-attribute"]])
    expect(slots.attributesValue(slots.slot(FILE, 0)!)).toBeNull()
    expect(attributes()).toEqual({ id: "a", lang: "en" })
  })
})

describe("how an attributes slot reads its value", () => {
  test("parses it the way the page was parsed", () => {
    mount(`<div data-herb-slot="0:attributes"></div>`)

    apply({ 0: `hidden DATA-A=1 data-b='"x"' data-c="a > b &lt; c" @click="go()" id="first" id="second"` })

    expect(attributes()).toEqual({ hidden: "", "data-a": "1", "data-b": `"x"`, "data-c": "a > b < c", "@click": "go()", id: "first" })
  })

  test("keeps the case and namespace of attributes on foreign elements", () => {
    mount(`<svg viewBox="0 0 1 1" data-herb-slot="0:attributes"></svg>`)

    apply({ 0: `viewbox="0 0 2 2" xlink:href="#a"` })

    const svg = target()

    expect(svg.getAttribute("viewBox")).toBe("0 0 2 2")
    expect(svg.getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBe("#a")
  })

  test("moves the checked state of a control along with the attribute", () => {
    mount(`<input type="checkbox" data-herb-slot="0:attributes">`)

    const input = document.querySelector("input")!

    apply({ 0: `type="checkbox" checked` })

    expect(input.checked).toBe(true)

    apply({ 0: `type="checkbox"` })

    expect(input.checked).toBe(false)
  })

  test("restores the rest of a radio group when a write is reverted", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><input type="radio" name="size" value="s" data-herb-slot="0:attributes">` +
      `<input type="radio" name="size" value="m" checked><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [small, medium] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="size" value="s" checked` }))

    expect([small.checked, medium.checked]).toEqual([true, false])

    slots.revert(write.token!)

    expect([small.checked, medium.checked]).toEqual([false, true])
  })

  test("restores the radio group a write moves a checked radio into", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><input type="radio" name="a" checked data-herb-slot="0:attributes">` +
      `<input type="radio" name="b" checked><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [moved, other] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="b" checked` }))

    expect([moved.checked, other.checked]).toEqual([true, false])

    slots.revert(write.token!)

    expect([moved.getAttribute("name"), moved.checked, other.checked]).toEqual(["a", true, true])
  })

  test("restores the live checked state when a write is reverted", () => {
    mount(`<input type="checkbox" checked data-herb-slot="0:attributes">`)

    const input = document.querySelector("input")!

    input.checked = false

    const write = slots.transaction(() => apply({ 0: `type="checkbox"` }))

    slots.revert(write.token!)

    expect(input.hasAttribute("checked")).toBe(true)
    expect(input.checked).toBe(false)
  })
})

describe("an attributes slot next to browser changes", () => {
  test("owns a browser attribute it sends unchanged", () => {
    mount(`<div data-herb-slot="0:attributes"></div>`)

    target().setAttribute("title", "browser")

    apply({ 0: `title="browser"` })
    apply({ 0: "" })

    expect(attributes()).toEqual({})
  })

  test("never detaches an attribute added in the browser", () => {
    mount(`<select data-herb-slot="0:attributes"><option>a</option><option>b</option></select>`)

    const select = document.querySelector("select")!
    const observer = new MutationObserver(() => {})

    select.setAttribute("multiple", "")
    select.options[0].selected = true
    select.options[1].selected = true
    observer.observe(select, { attributes: true, attributeFilter: ["multiple"] })

    apply({ 0: `title="t"` })

    expect([observer.takeRecords().length, select.title, select.options[0].selected, select.options[1].selected]).toEqual([0, "t", true, true])
  })

  test("defers a value with an attribute name the DOM cannot hold and keeps what it owns", () => {
    mount(`<div title="old" data-herb-slot="0:attributes"></div>`)

    const report = apply({ 0: `=odd` })

    expect([report.applied, report.deferred.length, attributes()]).toEqual([0, 1, { title: "old" }])
  })

  test("keeps the radio the user picked after the write when it removed checked and is reverted", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><input type="radio" name="size" value="s" checked data-herb-slot="0:attributes">` +
      `<input type="radio" name="size" value="m"><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [small, medium] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="size" value="s"` }))

    medium.checked = true

    slots.revert(write.token!)

    expect([small.hasAttribute("checked"), small.checked, medium.checked]).toEqual([true, false, true])
  })

  test("restores a radio group a write passes through on its way to another", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><form id="f1"><input type="radio" name="a" checked data-herb-slot="0:attributes">` +
      `<input type="radio" name="b" checked></form><form id="f2"><input type="radio" name="b" checked></form><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [moved, between, destination] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="b" form="f2" checked` }))

    expect([moved.checked, between.checked, destination.checked]).toEqual([true, false, false])

    slots.revert(write.token!)

    expect([moved.checked, between.checked, destination.checked]).toEqual([true, true, true])
  })

  test("keeps the option the user picked after the write when it is reverted", () => {
    mount(`<select><option data-herb-slot="0:attributes">a</option><option selected>b</option><option>c</option></select>`)

    const [a, b, c] = [...document.querySelectorAll("option")]

    const write = slots.transaction(() => apply({ 0: `selected` }))

    expect([a.selected, b.selected, c.selected]).toEqual([true, false, false])

    c.selected = true

    slots.revert(write.token!)

    expect([a.selected, b.selected, c.selected]).toEqual([false, false, true])
  })

  test("restores the options it changed even after they move", () => {
    mount(`<select multiple data-herb-slot="0:attributes"><option>a</option><option>b</option><option>c</option></select>`)

    const select = document.querySelector("select")!
    const [a, b, c] = [...select.options]

    b.selected = true
    c.selected = true

    const write = slots.transaction(() => apply({ 0: "" }))

    select.insertBefore(b, a)

    slots.revert(write.token!)

    expect([a.selected, b.selected, c.selected]).toEqual([false, true, true])
  })

  test("leaves other radio groups alone when a write is reverted", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><input type="radio" name="size" value="s" data-herb-slot="0:attributes">` +
      `<input type="radio" name="size" value="m" checked><input type="radio" name="color" value="red" checked>` +
      `<input type="radio" name="color" value="blue"><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [small, medium, red, blue] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="size" value="s" checked` }))

    blue.checked = true

    slots.revert(write.token!)

    expect([small.checked, medium.checked, red.checked, blue.checked]).toEqual([false, true, false, true])
  })

  test("leaves a radio the user changed after the write alone when it is reverted", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><input type="radio" name="size" value="s" data-herb-slot="0:attributes">` +
      `<input type="radio" name="size" value="m" checked><input type="radio" name="size" value="l"><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [small, medium, large] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `type="radio" name="size" value="s" checked` }))

    large.checked = true

    slots.revert(write.token!)

    expect([small.checked, medium.checked, large.checked]).toEqual([false, false, true])
  })

  test("restores the radio group a form leaves when its id is reverted", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><form id="f" data-herb-slot="0:attributes"></form>` +
      `<input type="radio" name="x" form="f" checked><input type="radio" name="x" checked><!--/herb-region:${FILE}-->`

    slots = new Slots()
    slots.scan(document.body)

    const [linked, outside] = [...document.querySelectorAll("input")]

    const write = slots.transaction(() => apply({ 0: `id="g"` }))

    expect([linked.form, linked.checked, outside.checked]).toEqual([null, true, false])

    slots.revert(write.token!)

    expect([linked.form?.id, linked.checked, outside.checked]).toEqual(["f", true, true])
  })

  test("restores live state on the element that replaced the one it wrote", () => {
    mount(`<select multiple data-herb-slot="0:attributes"><option>a</option><option>b</option></select>`)

    const select = document.querySelector("select")!

    select.options[0].selected = true
    select.options[1].selected = true

    const undo = commitAttributes(select, planAttributes(select, 0, "")!)!
    const replacement = select.cloneNode(true) as HTMLSelectElement

    copyAttributeOwnership([select], [replacement])
    select.replaceWith(replacement)
    ;[...replacement.options].forEach((option, position) => { option.selected = select.options[position].selected })

    commitAttributes(replacement, undo)

    expect([replacement.multiple, replacement.options[0].selected, replacement.options[1].selected]).toEqual([true, true, true])
  })
})

describe("an attributes slot in markup that comes and goes", () => {
  test("is written into a branch that is shown again", () => {
    mount(
      `<!--herb-slot:0:conditional--><!--herb-branch:0:0--><p class="s" id="a" title="t" data-herb-slot="1:attributes">x</p><!--/herb-slot:0-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:0:1--><b>off</b></template>`,
    )

    apply({ 0: { branch: 1 } })

    expect(document.querySelector("b")?.textContent).toBe("off")

    apply({ 0: { branch: 0, slots: { 1: `class="s" id="b" lang="en"` } } })

    expect(attributes()).toEqual({ class: "s", id: "b", lang: "en" })

    const { token } = slots.transaction(() => apply({ 0: { branch: 1 } }))

    slots.revert(token!)

    expect(attributes()).toEqual({ class: "s", id: "b", lang: "en" })

    apply({ 0: { branch: 0, slots: { 1: "" } } })

    expect(attributes()).toEqual({})
  })

  test("does not revert a write onto a new row with the same key", () => {
    mount(
      `<!--herb-slot:0:collection--><!--herb-item:0:a--><li title="a" data-herb-slot="1:attributes 2:child">a</li><!--/herb-item:0--><!--/herb-slot:0-->`,
    )

    const write = slots.transaction(() => apply({ 0: { items: { a: { 1: `title="old"`, 2: "a" } }, order: ["a"] } }))

    apply({ 0: { items: {}, order: [] } })
    apply({ 0: { items: { a: { 1: `lang="en"`, 2: "a" } }, order: ["a"] } })

    slots.revert(write.token!)

    expect(attributes(document.querySelector("li")!)).toEqual({ lang: "en" })
  })

  test("does not carry a row's attributes into a new row", () => {
    mount(
      `<!--herb-slot:0:collection--><!--herb-item:0:a--><li title="a" hidden data-herb-slot="1:attributes 2:child">a</li><!--/herb-item:0--><!--/herb-slot:0-->`,
    )

    apply({ 0: { items: { a: { 1: `title="a" hidden`, 2: "a" }, b: { 1: `title="b"`, 2: "b" } }, order: ["a", "b"] } })

    const [first, second] = [...document.querySelectorAll("li")]

    expect(attributes(first)).toEqual({ title: "a", hidden: "" })
    expect(attributes(second)).toEqual({ title: "b" })
  })
})

describe("an element slot", () => {
  test("is deferred and keeps its element when the value is not attributes", () => {
    mount(`<div data-foo="v" data-herb-slot="0:element">x</div>`)

    const element = target()

    expect(apply({ 0: "data-bar" }).deferred).toEqual([{ file: FILE, occurrence: 0, index: 0, reason: "partial-attribute" }])
    expect(target()).toBe(element)
  })
})
