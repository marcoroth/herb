import { Runtime } from "./runtime"
import { report } from "./shared/report"

import type { StateValues } from "./state/types"

export const HERB_STATE_STREAM_ACTION = "herb_state"

export interface StreamElement extends Element {
  readonly targetElements: Element[]
}

export type StreamAction = (this: StreamElement) => void | Promise<void>
export type StreamActions = Record<string, StreamAction>

export function herbStateStreamAction(this: StreamElement): void {
  const state = Runtime.get()?.state

  if (!state) {
    return
  }

  const values = streamValues(this)

  if (!values) {
    return
  }

  for (const element of this.targetElements) {
    state.setState(values, { scope: element })
  }
}

export function registerStreamActions(actions: StreamActions | undefined = globalStreamActions()): boolean {
  if (!actions) {
    return false
  }

  actions[HERB_STATE_STREAM_ACTION] = herbStateStreamAction

  return true
}

function globalStreamActions(): StreamActions | undefined {
  return (globalThis as { Turbo?: { StreamActions?: StreamActions } }).Turbo?.StreamActions
}

function streamValues(stream: StreamElement): StateValues | null {
  const raw = stream.getAttribute("values")

  if (raw === null) {
    return invalid(stream, "has no `values` attribute")
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return invalid(stream, `has a \`values\` attribute that is not JSON: ${raw}`)
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return invalid(stream, `needs a JSON object in \`values\`, got ${raw}`)
  }

  for (const [name, value] of Object.entries(parsed)) {
    if (value !== null && !["string", "number", "boolean"].includes(typeof value)) {
      return invalid(stream, `can only set strings, numbers, booleans and null, got ${JSON.stringify(value)} for \`${name}\``)
    }
  }

  return parsed as StateValues
}

function invalid(stream: StreamElement, problem: string): null {
  report({
    template: "",
    element: stream,
    message: `the \`${HERB_STATE_STREAM_ACTION}\` Turbo Stream ${problem}`,
    code: "herb-invalid-stream",
    severity: "error",
    value: HERB_STATE_STREAM_ACTION,
  })

  return null
}
