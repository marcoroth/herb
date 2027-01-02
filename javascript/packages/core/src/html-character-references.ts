// https://html.spec.whatwg.org/multipage/syntax.html#character-references
// JSON source: https://html.spec.whatwg.org/entities.json
import entities from "./html-entities.json"

export interface HTMLCharacterReference {
  characters: string
  codepoints: number[]
}

export const HTML_NAMED_CHARACTER_REFERENCES: Record<string, HTMLCharacterReference> = entities

/**
 * Pattern that matches HTML character references: named (`&amp;`), decimal (`&#60;`), and hexadecimal (`&#x3C;` or `&#X3C;`).
 * Uses capturing groups: group 1 = hex digits, group 2 = decimal digits, group 3 = named reference name.
 *
 * @see https://html.spec.whatwg.org/multipage/syntax.html#character-references
 */
export const CHARACTER_REFERENCE_PATTERN = /&(?:#[xX]([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z][a-zA-Z0-9]*));/g

const DECODABLE_CHARACTER_REFERENCE_PATTERN = /&(?:#[xX]([0-9a-fA-F]+);?|#([0-9]+);?|([a-zA-Z][a-zA-Z0-9]*);)/g

export function isNamedCharacterReference(name: string): boolean {
  return name in HTML_NAMED_CHARACTER_REFERENCES
}

export function getNamedCharacterReference(name: string): HTMLCharacterReference | undefined {
  return HTML_NAMED_CHARACTER_REFERENCES[name]
}

/**
 * Checks if a string is a valid HTML character reference.
 * Supports named (`&amp;`), decimal (`&#60;`), and hexadecimal (`&#x3C;` or `&#X3C;`) references.
 *
 * @see https://html.spec.whatwg.org/multipage/syntax.html#character-references
 */
export function isValidCharacterReference(text: string): boolean {
  if (!text.startsWith("&") || !text.endsWith(";")) return false

  if (text.startsWith("&#")) return /^&#(?:[xX][0-9a-fA-F]+|[0-9]+);$/.test(text)

  return isNamedCharacterReference(text.slice(1, -1))
}

function decodeCodePoint(codePoint: number): string {
  if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return String.fromCodePoint(0xfffd)
  }

  return String.fromCodePoint(codePoint)
}

/**
 * Replaces the character references in `text` with the characters they stand for.
 * Numeric references are decoded with or without the closing semicolon, like in browsers.
 * Named references are kept as written when they are unknown or have no closing semicolon.
 *
 * @see https://html.spec.whatwg.org/multipage/parsing.html#numeric-character-reference-end-state
 */
export function decodeCharacterReferences(text: string): string {
  return text.replace(DECODABLE_CHARACTER_REFERENCE_PATTERN, (reference: string, hex?: string, decimal?: string, name?: string) => {
    if (hex) return decodeCodePoint(parseInt(hex, 16))
    if (decimal) return decodeCodePoint(parseInt(decimal, 10))

    return (name && getNamedCharacterReference(name)?.characters) ?? reference
  })
}
