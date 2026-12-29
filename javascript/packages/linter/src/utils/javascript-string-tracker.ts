type State = "code" | "single" | "double" | "template" | "regex" | "line-comment" | "block-comment"

const REGEX_PRECEDERS = /(?:^|[(,=:[!&|?{};+\-*%<>~^}]|\b(?:return|typeof|case|throw|delete|void|new|in|of|else|do))\s*$/

/**
 * Follows JavaScript source chunk by chunk to tell whether the current position
 * is inside a string or template literal.
 */
export class JavaScriptStringTracker {
  private state: State = "code"
  private code = ""
  private inCharacterClass = false
  private braceDepths: number[] = []

  get insideString(): boolean {
    return this.state === "single" || this.state === "double" || this.state === "template"
  }

  /** Records a value rendered by ERB, so a following `/` is read as division. */
  pushValue(): void {
    if (this.state === "code") this.appendCode("value")
  }

  push(source: string): void {
    for (let index = 0; index < source.length; index++) {
      const character = source[index]
      const next = source[index + 1]

      switch (this.state) {
        case "code":
          if (character === "/" && next === "/") {
            this.state = "line-comment"
            index++
          } else if (character === "/" && next === "*") {
            this.state = "block-comment"
            index++
          } else if (character === "/" && REGEX_PRECEDERS.test(this.code)) {
            this.state = "regex"
          } else if (character === "'") {
            this.state = "single"
          } else if (character === "\"") {
            this.state = "double"
          } else if (character === "`") {
            this.state = "template"
          } else if (character === "}" && this.braceDepths.at(-1) === 0) {
            this.braceDepths.pop()
            this.state = "template"
          } else {
            const depth = this.braceDepths.length - 1

            if (depth >= 0 && character === "{") this.braceDepths[depth]++
            if (depth >= 0 && character === "}") this.braceDepths[depth]--

            this.appendCode(character)
          }

          break

        case "single":
        case "double":
          if (character === "\\") {
            index++
          } else if (character === "\n" || character === (this.state === "single" ? "'" : "\"")) {
            this.closeLiteral()
          }

          break

        case "template":
          if (character === "\\") {
            index++
          } else if (character === "`") {
            this.closeLiteral()
          } else if (character === "$" && next === "{") {
            this.braceDepths.push(0)
            this.state = "code"
            this.appendCode("{")
            index++
          }

          break

        case "regex":
          if (character === "\\") {
            index++
          } else if (character === "[") {
            this.inCharacterClass = true
          } else if (character === "]") {
            this.inCharacterClass = false
          } else if (character === "\n" || (character === "/" && !this.inCharacterClass)) {
            this.inCharacterClass = false
            this.closeLiteral()
          }

          break

        case "line-comment":
          if (character === "\n") this.state = "code"

          break

        case "block-comment":
          if (character === "*" && next === "/") {
            this.state = "code"
            index++
          }

          break
      }
    }
  }

  private closeLiteral(): void {
    this.state = "code"
    this.appendCode("value")
  }

  /** Keeps only the end of the code, which is all `REGEX_PRECEDERS` looks at. */
  private appendCode(source: string): void {
    if (/^\s$/.test(source) && /\s$/.test(this.code)) return

    this.code = (this.code + source).slice(-16)
  }
}
