import { apiError } from './lib/errors.ts'
import { suggestTransfers, type Transfer } from './lib/settle-up.ts'

/** What every expense and settlement of the family ?1 adds to a balance: the total for who paid, minus each share. */
const ENTRIES = `SELECT paid_by AS member_id, amount_cents AS cents FROM expenses WHERE family_id = ?1 AND deleted_at IS NULL
  UNION ALL
  SELECT s.member_id, -s.cents FROM expenses e JOIN expense_shares s ON s.family_id = e.family_id AND s.expense_id = e.id
  WHERE e.family_id = ?1 AND e.deleted_at IS NULL`

type BalanceRow = { memberId: string; removed: number; cents: number }

/**
 * What everybody is owed (positive) or owes (negative), in family order, and the payments that would settle it. Removed
 * members are there until their balance is zero. The client type is `Balances` in src/sections/expenses/expenses.ts.
 */
export async function loadBalances(db: D1Database, familyId: string) {
  const { results } = await db
    .prepare(
      `SELECT m.id AS memberId, m.removed_at IS NOT NULL AS removed, coalesce(b.cents, 0) AS cents
       FROM members m LEFT JOIN (SELECT member_id, sum(cents) AS cents FROM (${ENTRIES}) GROUP BY member_id) b ON b.member_id = m.id
       WHERE m.family_id = ?1 ORDER BY m.rowid`,
    )
    .bind(familyId)
    .all<BalanceRow>()
  const balances = results
    .filter(({ removed, cents }) => removed === 0 || cents !== 0)
    .map(({ memberId, cents }) => ({ memberId, cents }))
  return { balances, transfers: suggestTransfers(balances) }
}

/** What the family owes to one member, in cents; negative when the member owes. */
export async function loadMemberBalance(db: D1Database, familyId: string, memberId: string) {
  const { balances } = await loadBalances(db, familyId)
  return balances.find((balance) => balance.memberId === memberId)?.cents ?? 0
}

/** `id` is made by who records it: recording the same one again does nothing. */
export type Settlement = Transfer & { id: string; date: string }

/**
 * Records the payment of a debt, stored as an expense of who paid with one share, of who received. Only a payment that is
 * suggested now is taken, so that two phones cannot record the same one twice.
 */
export async function settle(db: D1Database, familyId: string, settlement: Settlement) {
  const { id, from, to, cents, date } = settlement
  if (await isRecorded(db, familyId, settlement)) return
  const { balances, transfers } = await loadBalances(db, familyId)
  const isSuggested = transfers.some((transfer) => transfer.from === from && transfer.to === to && transfer.cents === cents)
  if (!isSuggested) throw apiError(409, 'debt_changed')

  const balanceOf = (member: string) => balances.find(({ memberId }) => memberId === member)!.cents
  const [recorded] = await db.batch([
    // Unless something has changed since the balances were read.
    db
      .prepare(
        `INSERT INTO expenses (family_id, id, title, amount_cents, paid_by, date, kind)
         SELECT ?1, ?2, '', ?5, ?3, ?6, 'settlement'
         WHERE (SELECT sum(cents) FROM (${ENTRIES}) WHERE member_id = ?3) = ?7
           AND (SELECT sum(cents) FROM (${ENTRIES}) WHERE member_id = ?4) = ?8
         ON CONFLICT DO NOTHING`,
      )
      .bind(familyId, id, from, to, cents, date, balanceOf(from), balanceOf(to)),
    db
      .prepare(
        `INSERT INTO expense_shares (family_id, expense_id, member_id, cents)
         SELECT family_id, id, ?3, amount_cents FROM expenses WHERE family_id = ?1 AND id = ?2 AND kind = 'settlement'
         ON CONFLICT DO NOTHING`,
      )
      .bind(familyId, id, to),
  ])
  if (recorded!.meta.changes === 0 && !(await isRecorded(db, familyId, settlement))) throw apiError(409, 'debt_changed')
}

/** Whether this very settlement is there already: a double tap, or a second try after the answer was lost. */
async function isRecorded(db: D1Database, familyId: string, { id, from, to, cents }: Settlement) {
  const row = await db
    .prepare(
      `SELECT 1 FROM expenses e JOIN expense_shares s ON s.family_id = e.family_id AND s.expense_id = e.id
       WHERE e.family_id = ? AND e.id = ? AND e.paid_by = ? AND s.member_id = ? AND s.cents = ?
         AND e.kind = 'settlement' AND e.deleted_at IS NULL`,
    )
    .bind(familyId, id, from, to, cents)
    .first()
  return row !== null
}
