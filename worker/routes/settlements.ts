import { Hono } from 'hono'
import { settle } from '../balances.ts'
import type { SessionEnv } from '../env.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { isCents, isId, readExpenseDate } from '../lib/money-input.ts'
import { requireSameFamily } from '../session.ts'

export const settlements = new Hono<SessionEnv>()

// What was typed for a family must not end up in one joined later.
settlements.use(requireSameFamily)

// Any member can record a payment between two others: who was removed cannot do it. Undoing it is `DELETE /expenses/:id`.
settlements.post('/', async (c) => {
  const { id, from, to, cents, date } = await readBody(c)
  if (!isId(id) || !isId(from) || !isId(to) || !isCents(cents) || cents === 0) throw apiError(400, 'invalid_settlement')
  await settle(c.env.DB, c.get('familyId'), { id, from, to, cents, date: readExpenseDate(date) })
  return c.body(null, 204)
})
