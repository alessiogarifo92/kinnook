import { AISLES, type AisleId } from './aisles.ts'

/** One row of `GET /items`. */
export type Item = {
  id: string
  name: string
  qty: string | null
  aisle: AisleId | null
  done: boolean
  /** When its last change was made. */
  updatedAt: string
}

export type NewItem = Pick<Item, 'name' | 'qty' | 'aisle'>

/** What a user did, and when (`at`). Repeating one does no harm: ids are made here and `done` is absolute. */
export type Change =
  | ({ type: 'add'; id: string; at: string } & NewItem)
  | { type: 'check'; id: string; at: string; done: boolean }
  | { type: 'delete'; id: string; at: string }

/** The list after a change, by the same rules as worker/items.ts: the last write wins, and deleting always does. */
export function apply(items: Item[], change: Change): Item[] {
  switch (change.type) {
    case 'add': {
      const { id, name, qty, aisle, at } = change
      if (items.some((item) => item.id === id)) return items
      return [...items, { id, name, qty, aisle, done: false, updatedAt: at }]
    }
    case 'check':
      return items.map((item) =>
        item.id === change.id && item.updatedAt <= change.at ? { ...item, done: change.done, updatedAt: change.at } : item,
      )
    case 'delete':
      return items.filter((item) => item.id !== change.id)
  }
}

/** The time of a change to `item`: always later than what the user sees, even if the clock of this phone is behind. */
export function timeOf(item: Item | undefined, now = Date.now()) {
  return new Date(Math.max(now, item ? Date.parse(item.updatedAt) + 1 : 0)).toISOString()
}

/** Items by aisle, in the order of AISLES. `label` is null when no item has an aisle: then there is nothing to title. */
export function groupByAisle(items: Item[]): { label: string | null; items: Item[] }[] {
  // An aisle that only a newer version of the app knows counts as none.
  const others = items.filter(({ aisle }) => !AISLES.some(({ id }) => id === aisle))
  const groups = AISLES.map(({ id, label }) => ({ label, items: items.filter(({ aisle }) => aisle === id) }))
  return [...groups, { label: others.length === items.length ? null : 'Altro', items: others }].filter(
    (group) => group.items.length > 0,
  )
}
