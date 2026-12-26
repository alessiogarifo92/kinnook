import { AISLES } from '../src/sections/shopping/aisles.ts'
import { MAX_NAME, MAX_QTY } from '../src/sections/shopping/limits.ts'
import { apiError } from './lib/errors.ts'

const DAY_MS = 24 * 60 * 60 * 1000
/** How long a checked-off item stays in the list, to undo it. */
const DONE_SHOWN_DAYS = 1
/**
 * How long checked-off and deleted rows are kept. A deleted row is what stops a phone that was offline from adding the
 * item again, so this is also how late a repeated change can arrive and still do no harm.
 */
const KEPT_DAYS = 30


const iso = (ms: number) => new Date(ms).toISOString()

/** `id` is made by who adds the item: adding the same one again does nothing. */
export type NewItem = { id: string; name: string; qty: string | null; aisle: string | null }

/** What an item can say, on one line. Longer than `max` or not a text: refused with `code`. */
export function readText(value: unknown, max: number, code: string) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw apiError(400, code)
  const text = (value ?? '').trim().replace(/\s+/g, ' ')
  if (text.length > max) throw apiError(400, code)
  return text
}

/** Checks the unchecked fields of an item to add. */
export function readItem(body: Record<string, unknown>): NewItem {
  const { id, aisle = null } = body
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw apiError(400, 'invalid_item')
  const name = readText(body.name, MAX_NAME, 'invalid_item_name')
  if (name === '') throw apiError(400, 'invalid_item_name')
  const qty = readText(body.qty, MAX_QTY, 'invalid_quantity') || null
  if (aisle !== null && !AISLES.some((known) => known.id === aisle)) throw apiError(400, 'invalid_aisle')
  return { id, name, qty, aisle: aisle as string | null }
}

/** When the user made a change, by the clock of their phone. A time in the future counts as now. */
export function readTime(value: unknown) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  if (Number.isNaN(time)) throw apiError(400, 'invalid_item')
  return iso(Math.min(time, Date.now()))
}

type ItemRow = { id: string; name: string; qty: string | null; aisle: string | null; done: number; updatedAt: string }

/** What `GET /items` answers, in order of arrival; the client type is `Item` in src/sections/shopping/list.ts. */
export async function listItems(db: D1Database, familyId: string) {
  const { results } = await db
    .prepare(
      `SELECT id, name, qty, aisle, done_at IS NOT NULL AS done, updated_at AS updatedAt FROM items
       WHERE family_id = ? AND deleted_at IS NULL AND (done_at IS NULL OR done_at > ?) ORDER BY rowid`,
    )
    .bind(familyId, iso(Date.now() - DONE_SHOWN_DAYS * DAY_MS))
    .all<ItemRow>()
  return results.map((row) => ({ ...row, done: row.done === 1 }))
}

/**
 * Adds items to the list of a family, all or none, and purges its old rows. An id that the family already used, even for
 * an item that was deleted, is skipped. Two queries, whatever the number of items.
 */
export async function addItems(
  db: D1Database,
  { familyId, memberId }: { familyId: string; memberId: string },
  items: NewItem[],
  at = iso(Date.now()),
) {
  await db.batch([
    db
      .prepare('DELETE FROM items WHERE family_id = ?1 AND (done_at < ?2 OR deleted_at < ?2)')
      .bind(familyId, iso(Date.now() - KEPT_DAYS * DAY_MS)),
    db
      .prepare(
        `INSERT INTO items (family_id, id, name, qty, aisle, added_by, updated_at)
         SELECT ?1, value ->> 'id', value ->> 'name', value ->> 'qty', value ->> 'aisle', ?2, ?3
         FROM json_each(?4) WHERE true ORDER BY key
         ON CONFLICT DO NOTHING`,
      )
      .bind(familyId, memberId, at, JSON.stringify(items)),
  ])
}

/** The last write wins, by the time it was made: an older one, or one to an item that is gone, changes nothing. */
export async function checkItem(db: D1Database, familyId: string, id: string, done: boolean, at: string) {
  await db
    .prepare(
      `UPDATE items SET done_at = CASE WHEN ?3 THEN coalesce(done_at, ?4) END, updated_at = ?5
       WHERE family_id = ?1 AND id = ?2 AND deleted_at IS NULL AND updated_at <= ?5`,
    )
    .bind(familyId, id, done ? 1 : 0, iso(Date.now()), at)
    .run()
}

/** Wins over every other change, before or after. The row stays until the purge, so that the id is not used again. */
export async function deleteItem(db: D1Database, familyId: string, id: string) {
  await db
    .prepare('UPDATE items SET deleted_at = ?3, updated_at = ?3 WHERE family_id = ?1 AND id = ?2 AND deleted_at IS NULL')
    .bind(familyId, id, iso(Date.now()))
    .run()
}
