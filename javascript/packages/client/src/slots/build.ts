import { adoptedInto, fillSlots } from "../markup/fragments"

import type { PartsResolver, SlotValues } from "../types"

export interface SubtreeBuild {
  template: DocumentFragment
  target: Node
  values?: SlotValues
  text?: boolean
  resolve?: PartsResolver
  prepare?: (copy: DocumentFragment) => void
}

export function buildSubtree({ template, target, values = {}, text = false, resolve, prepare }: SubtreeBuild): Node[] | null {
  const copy = template.cloneNode(true) as DocumentFragment

  prepare?.(copy)

  if (!fillSlots(copy, values, text, resolve)) {
    return null
  }

  const adopted = adoptedInto(copy, target.parentNode)
  const added = [...adopted.childNodes]

  target.parentNode?.insertBefore(adopted, target)

  return added
}
