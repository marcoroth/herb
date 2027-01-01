/**
 * The characters that take up two terminal cells, which are the ones with an East Asian Width of
 * Wide or Fullwidth in Unicode 16. Unassigned code points between two ranges are part of them.
 *
 * https://www.unicode.org/reports/tr11/
 */
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0],
  [0x23f3, 0x23f3], [0x25fd, 0x25fe], [0x2614, 0x2615], [0x2630, 0x2637], [0x2648, 0x2653],
  [0x267f, 0x267f], [0x268a, 0x268f], [0x2693, 0x2693], [0x26a1, 0x26a1], [0x26aa, 0x26ab],
  [0x26bd, 0x26be], [0x26c4, 0x26c5], [0x26ce, 0x26ce], [0x26d4, 0x26d4], [0x26ea, 0x26ea],
  [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd], [0x2705, 0x2705],
  [0x270a, 0x270b], [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755],
  [0x2757, 0x2757], [0x2795, 0x2797], [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50], [0x2b55, 0x2b55], [0x2e80, 0x303e], [0x3041, 0x3247], [0x3250, 0xa4c6],
  [0xa960, 0xa97c], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6b],
  [0xff01, 0xff60], [0xffe0, 0xffe6], [0x16fe0, 0x1b2fb], [0x1d300, 0x1d376], [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf], [0x1f18e, 0x1f18e], [0x1f191, 0x1f19a], [0x1f200, 0x1f320], [0x1f32d, 0x1f335],
  [0x1f337, 0x1f37c], [0x1f37e, 0x1f393], [0x1f3a0, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f3e0, 0x1f3f0],
  [0x1f3f4, 0x1f3f4], [0x1f3f8, 0x1f43e], [0x1f440, 0x1f440], [0x1f442, 0x1f4fc], [0x1f4ff, 0x1f53d],
  [0x1f54b, 0x1f54e], [0x1f550, 0x1f567], [0x1f57a, 0x1f57a], [0x1f595, 0x1f596], [0x1f5a4, 0x1f5a4],
  [0x1f5fb, 0x1f64f], [0x1f680, 0x1f6c5], [0x1f6cc, 0x1f6cc], [0x1f6d0, 0x1f6d2], [0x1f6d5, 0x1f6df],
  [0x1f6eb, 0x1f6ec], [0x1f6f4, 0x1f6fc], [0x1f7e0, 0x1f7f0], [0x1f90c, 0x1f93a], [0x1f93c, 0x1f945],
  [0x1f947, 0x1f9ff], [0x1fa70, 0x1faf8], [0x20000, 0x3fffd],
]

const ASCII_ONLY = /^\p{ASCII}*$/u

/**
 * Hangul vowels and final consonants share the cells of the consonant in front of them. The Hangul
 * filler stands in for that consonant, and the halfwidth Japanese sound marks have their own cell.
 */
const ZERO_WIDTH = /(?![\u115F\uFF9E\uFF9F])[\p{Grapheme_Extend}\p{Default_Ignorable_Code_Point}\u1160-\u11FF\uD7B0-\uD7FF]/u

/**
 * An emoji with an emoji style, with a skin tone, or joined to another emoji, and a flag.
 */
const EMOJI_SEQUENCE = /^\p{Emoji}\uFE0F|^\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|^\p{Extended_Pictographic}.*\u200D\p{Extended_Pictographic}|^\p{Regional_Indicator}{2}/u

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" })

function characterWidth(character: string): number {
  if (ZERO_WIDTH.test(character)) return 0

  const codePoint = character.codePointAt(0)!

  return WIDE_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last) ? 2 : 1
}

function graphemeWidth(grapheme: string): number {
  if (EMOJI_SEQUENCE.test(grapheme)) return 2

  return Array.from(grapheme).reduce((width, character) => width + characterWidth(character), 0)
}

/**
 * The number of terminal cells `text` takes up. An emoji made of several characters counts as one,
 * and a tab counts as one cell. The text must not contain ANSI codes.
 */
export function displayWidth(text: string): number {
  if (ASCII_ONLY.test(text)) return text.length

  let width = 0

  for (const { segment } of graphemes.segment(text)) {
    width += graphemeWidth(segment)
  }

  return width
}

/**
 * The terminal cell where the character at `index` of `text` starts. Every index past the end of
 * the text counts as one more cell.
 */
export function displayColumn(text: string, index: number): number {
  return displayWidth(text.slice(0, index)) + Math.max(0, index - text.length)
}
