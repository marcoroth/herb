type State = "code" | "single" | "double" | "template" | "regex" | "line-comment" | "block-comment"

const CONTROL = /^(if|for|while|with|switch|catch)$/
const PREFIX = /^(return|typeof|case|throw|delete|void|new|in|instanceof|else|do|yield)$/
const LINE_END = /[\n\r\u2028\u2029]/

/**
 * Follows JavaScript source chunk by chunk to tell whether the current position
 * is inside a string or template literal.
 */
export class JavaScriptStringTracker {
  private state: State = "code"
  private pending = ""
  private word = ""
  private previous = ""
  private atLineStart = true
  private controlParens: boolean[] = []
  private inCharacterClass = false
  private braceDepths: number[] = []

  constructor(private readonly classicScript = true) {}

  fork(): JavaScriptStringTracker {
    const copy = Object.assign(new JavaScriptStringTracker(), this)
    copy.controlParens = [...this.controlParens]
    copy.braceDepths = [...this.braceDepths]
    return copy
  }

  get insideString(): boolean {
    return this.state === "single" || this.state === "double" || this.state === "template"
  }

  /** Records a value rendered by ERB, so a following `/` is read as division. */
  pushValue(): void {
    // A rendered value interrupts a delimiter. A silent ERB tag does not.
    if (this.pending) this.push(" ")
    if (this.state === "code") {
      this.atLineStart = false
      this.closeLiteral()
    }
  }

  push(source: string): void {
    source = this.pending + source
    this.pending = ""

    for (let index = 0; index < source.length; index++) {
      const character = source[index]
      const next = source[index + 1]

      if (character === "\\" && ["single", "double", "template", "regex"].includes(this.state)) {
        if (!next || (next === "\r" && index + 2 === source.length)) {
          this.pending = source.slice(index)
          break
        }
        index += next === "\r" && source[index + 2] === "\n" ? 2 : 1
        continue
      }

      if (!next && ((this.state === "code" && "/+-".includes(character)) ||
        (this.state === "template" && character === "$") ||
        (this.state === "block-comment" && character === "*"))) {
        this.pending = character
        break
      }

      switch (this.state) {
        case "code":
          if (/[\w$]/.test(character)) {
            this.atLineStart = false
            // Only keep enough of an identifier to recognize keywords.
            if (this.word.length < 11) this.word += character
            break
          }
          if (this.word) {
            this.previous = this.previous === "." ? "value" : this.word
            this.word = ""
          }
          if (/\s/.test(character)) {
            if (LINE_END.test(character)) this.atLineStart = true
            break
          }

          // In classic scripts, --> is a comment only before the first token.
          if (this.classicScript && this.atLineStart && character === "-" && next === "-") {
            if (index + 2 === source.length) {
              this.pending = "--"
              return
            }
            if (source[index + 2] === ">") {
              this.state = "line-comment"
              index += 2
              break
            }
          }

          if (!(character === "/" && next === "*")) this.atLineStart = false

          if (this.classicScript && character === "<" && source.startsWith("<!--", index)) {
            this.state = "line-comment"
            index += 3
          } else if (this.classicScript && character === "<" && source.length - index < 4 && "<!--".startsWith(source.slice(index))) {
            this.pending = source.slice(index)
            return
          } else if ((character === "+" || character === "-") && next === character && !this.canStartRegex()) {
            this.previous = "value"
            index++
          } else if (character === "/" && next === "/") {
            this.state = "line-comment"
            index++
          } else if (character === "/" && next === "*") {
            this.state = "block-comment"
            index++
          } else if (character === "/" && this.canStartRegex()) {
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

            if (character === "(") this.controlParens.push(CONTROL.test(this.previous))
            this.previous = character === ")" && this.controlParens.pop() ? ";" : character
          }

          break

        case "single":
        case "double":
          if (character === "\n" || character === "\r" || character === (this.state === "single" ? "'" : "\"")) {
            this.closeLiteral()
          }

          break

        case "template":
          if (character === "`") {
            this.closeLiteral()
          } else if (character === "$" && next === "{") {
            this.braceDepths.push(0)
            this.state = "code"
            this.previous = "{"
            index++
          }

          break

        case "regex":
          if (character === "[") {
            this.inCharacterClass = true
          } else if (character === "]") {
            this.inCharacterClass = false
          } else if (LINE_END.test(character) || (character === "/" && !this.inCharacterClass)) {
            this.inCharacterClass = false
            this.closeLiteral()
          }

          break

        case "line-comment":
          if (LINE_END.test(character)) {
            this.atLineStart = true
            this.state = "code"
          }

          break

        case "block-comment":
          if (LINE_END.test(character)) this.atLineStart = true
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
    this.previous = "value"
    this.word = ""
  }

  private canStartRegex(): boolean {
    return !this.previous || /^[(,=:[!&|?{;+\-*%<>~^/]$/.test(this.previous) || PREFIX.test(this.previous)
  }
}
