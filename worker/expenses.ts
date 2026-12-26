import { apiError } from './lib/errors.ts'
import type { Basis } from './lib/version.ts'

type Share = { memberId: string; cents: number }

/** What a member writes. The shares add up to `amountCents`, and nobody has two. */
export type ExpenseInput = { title: string; amountCents: number; category: string; paidBy: string; date: string; shares: Share[] }

/** An expense or a settlement. The client type is `Expense` in src/sections/expenses/expenses.ts. */
type Expense = Omit<ExpenseInput, 'category'> & { id: string; kind: 'expense' | 'settlement'; category: string | null; version: number }

const PAGE = 30

const COLUMNS = `e.id, e.version, e.kind, e.title, e.amount_cents AS amountCents, e.category, e.paid_by AS paidBy, e.date,
  (SELECT json_group_array(json_object('memberId', s.member_id, 'cents', s.cents) ORDER BY m.rowid)
   FROM expense_shares s JOIN members m ON m.family_id = s.family_id AND m.id = s.member_id
   WHERE s.family_id = e.family_id AND s.expense_id = e.id) AS shares`

const toExpense = (row: Omit<Expense, 'shares'> & { shares: string }): Expense => ({ ...row, shares: JSON.parse(row.shares) as Share[] })

/** Expenses and settlements from the latest. `next` is the `before` of the following page, or null on the last one. */
export async function listExpenses(db: D1Database, familyId: string, before: string | null) {
  // The last one of a page may be deleted in the meantime: its row is still there, so the next page starts at its place.
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM expenses e
       WHERE e.family_id = ?1 AND e.deleted_at IS NULL
         AND (?2 IS NULL OR (e.date, e.rowid) < (SELECT date, rowid FROM expenses WHERE family_id = ?1 AND id = ?2))
       ORDER BY e.date DESC, e.rowid DESC LIMIT ?3`,
    )
    .bind(familyId, before, PAGE + 1)
    .all<Parameters<typeof toExpense>[0]>()
  const expenses = results.slice(0, PAGE).map(toExpense)
  return { expenses, next: results.length > PAGE ? expenses.at(-1)!.id : null }
}

export async function loadExpense(db: D1Database, familyId: string, id: string) {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM expenses e WHERE e.family_id = ? AND e.id = ? AND e.deleted_at IS NULL`)
    .bind(familyId, id)
    .first<Parameters<typeof toExpense>[0]>()
  if (!row) throw apiError(404, 'expense_not_found')
  return toExpense(row)
}

/** SQL: the expense ?2 of the family ?1, if it can still be changed. */
const CHANGEABLE = "FROM expenses WHERE family_id = ?1 AND id = ?2 AND deleted_at IS NULL AND kind = 'expense'"
/** SQL: its id, if the last change is the one of the form ?3. */
const SAVED = `SELECT id ${CHANGEABLE} AND last_save = ?3`

/**
 * Saves an expense with its split, whether its id is new or not: a double tap saves the same one twice. A deleted one
 * stays deleted, and a settlement never changes. Removed members can only be in an expense they were already in.
 * Without a `basis` the expense is new, and nothing is saved over what somebody has made of it since.
 */
export async function saveExpense(
  db: D1Database,
  familyId: string,
  id: string,
  input: ExpenseInput,
  { version, saveId }: Basis = { version: null, saveId: id },
) {
  const { title, amountCents, category, paidBy, date } = input
  const shares = JSON.stringify(input.shares)
  const people = JSON.stringify([...new Set([paidBy, ...input.shares.map(({ memberId }) => memberId)])])
  const allowed = await db
    .prepare(
      `SELECT count(*) = json_array_length(?3) AS ok FROM members m
       WHERE m.family_id = ?1 AND m.id IN (SELECT value FROM json_each(?3)) AND (
         m.removed_at IS NULL
         OR EXISTS (SELECT 1 FROM expenses WHERE family_id = ?1 AND id = ?2 AND paid_by = m.id)
         OR EXISTS (SELECT 1 FROM expense_shares WHERE family_id = ?1 AND expense_id = ?2 AND member_id = m.id)
       )`,
    )
    .bind(familyId, id, people)
    .first<number>('ok')
  /** Why nothing was saved, unless somebody else has changed the expense. */
  const refusal = async (otherwise: string) => {
    const changed = await db
      .prepare(`SELECT 1 ${CHANGEABLE} AND version IS NOT ?3 AND last_save IS NOT ?4`)
      .bind(familyId, id, version, saveId)
      .first()
    if (!changed) return apiError(404, otherwise)
    return apiError(409, version === null ? 'expense_already_saved' : 'expense_changed')
  }
  // Somebody removed right after this check is in the expense like in any older one.
  if (!allowed) throw await refusal('member_not_found')

  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO expenses (family_id, id, title, amount_cents, category, paid_by, date, last_save, kind)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'expense')
         ON CONFLICT (family_id, id) DO UPDATE SET title = excluded.title, amount_cents = excluded.amount_cents,
           category = excluded.category, paid_by = excluded.paid_by, date = excluded.date,
           last_save = excluded.last_save, version = version + 1
         WHERE deleted_at IS NULL AND kind = 'expense' AND (version = ?9 OR last_save = ?8)`,
      )
      .bind(familyId, id, title, amountCents, category, paidBy, date, saveId, version),
    // Both only if the expense has been saved.
    db
      .prepare(`DELETE FROM expense_shares WHERE family_id = ?1 AND expense_id = (${SAVED})`)
      .bind(familyId, id, saveId),
    db
      .prepare(
        `INSERT INTO expense_shares (family_id, expense_id, member_id, cents)
         SELECT ?1, ?2, value ->> 'memberId', value ->> 'cents' FROM json_each(?4) WHERE EXISTS (${SAVED})`,
      )
      .bind(familyId, id, saveId, shares),
  ])
  if (saved!.meta.changes === 0) throw await refusal('expense_not_found')
}

/** Deletes an expense or a settlement. The row stays, so that its id is not used again. */
export async function deleteExpense(db: D1Database, familyId: string, id: string) {
  const { meta } = await db
    .prepare('UPDATE expenses SET deleted_at = ? WHERE family_id = ? AND id = ? AND deleted_at IS NULL')
    .bind(new Date().toISOString(), familyId, id)
    .run()
  if (meta.changes === 0) throw apiError(404, 'expense_not_found')
}
