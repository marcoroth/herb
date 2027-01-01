import { describe, it, expect } from "vitest"

import { displayColumn, displayWidth } from "../src/display-width.js"

describe("displayWidth", () => {
  it.each([
    ["empty text", "", 0],
    ["ASCII", "<div>", 5],
    ["a tab", "\t<div>", 6],
    ["an accented letter", "\u00e9", 1],
    ["a letter with a combining accent", "e\u0301", 1],
    ["Chinese", "\u4e2d\u6587", 4],
    ["Japanese", "\u3072\u30ab", 4],
    ["Korean", "\ud55c\uae00", 4],
    ["a Korean syllable made of several characters", "\u1112\u1161\u11ab", 2],
    ["a Korean vowel after a filler", "\u115f\u1161", 2],
    ["a Kannada letter with a vowel sign that takes no cell", "\u0c95\u0cc0", 1],
    ["a Hindi letter with a vowel sign", "\u0915\u093e", 2],
    ["a Tamil letter with a vowel sign", "\u0b9a\u0bbf", 2],
    ["a fullwidth letter", "\uff21", 2],
    ["a halfwidth katakana letter", "\uff76", 1],
    ["a halfwidth katakana letter with a voiced mark", "\uff76\uff9e", 2],
    ["a halfwidth katakana letter with a semi-voiced mark", "\uff8a\uff9f", 2],
    ["a halfwidth voiced mark", "\uff9e", 1],
    ["a Thai word with the vowel am", "\u0e19\u0e49\u0e33", 2],
    ["a Lao word with the vowel am", "\u0e99\u0ecd\u0eb3", 2],
    ["a Deseret letter", "\u{10400}", 1],
    ["a mathematical letter", "\u{1d400}", 1],
    ["an emoji", "\u{1f600}", 2],
    ["an emoji with a skin tone", "\u{1f44b}\u{1f3fd}", 2],
    ["an emoji made of several emoji", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}", 2],
    ["a text symbol with a skin tone", "\u261d\u{1f3fd}", 2],
    ["a keycap emoji", "1\ufe0f\u20e3", 2],
    ["a flag", "\u{1f1e8}\u{1f1ed}", 2],
    ["a heart as text", "\u2764", 1],
    ["a heart as an emoji", "\u2764\ufe0f", 2],
    ["a zero width space", "\u200b", 0],
  ])("measures %s", (_name, text, width) => {
    expect(displayWidth(text)).toBe(width)
  })
})

describe("displayColumn", () => {
  it("counts the cells before an index", () => {
    expect(displayColumn("\u4e2d\u6587<div>", 2)).toBe(4)
  })

  it("adds one cell for every index past the end of the text", () => {
    expect(displayColumn("\u4e2d", 3)).toBe(4)
  })
})
