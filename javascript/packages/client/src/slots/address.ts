import type { Item, ItemStep } from "../types"

export function itemPath(innermost: Item | null): ItemStep[] {
  const path: ItemStep[] = []

  for (let item = innermost; item; item = item.collection.item) {
    path.unshift({ collection: item.collection.index, key: item.key })
  }

  return path
}

export function samePath(left: ItemStep[], right: ItemStep[]): boolean {
  return left.length === right.length && left.every((step, position) => step.collection === right[position].collection && step.key === right[position].key)
}
