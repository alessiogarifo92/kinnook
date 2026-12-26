import { Hono } from 'hono'
import { CATEGORIES } from '../../src/sections/expenses/categories.ts'
import type { SessionEnv } from '../env.ts'
import { deleteExpense, listExpenses, loadExpense, saveExpense, type ExpenseInput } from '../expenses.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { isCents, isId, readExpenseDate } from '../lib/money-input.ts'
import { readBasis } from '../lib/version.ts'
import { requireSameFamily } from '../session.ts'

const MAX_TITLE = 100
/** A million euro: anything above is a typing mistake. */
const MAX_CENTS = 100_000_000

export const expenses = new Hono<SessionEnv>()

// What was typed for a family must not end up in one joined later.
expenses.use(requireSameFamily)

/** The fields of an expense, checked. That the members are in the family is checked while saving. */
function readExpense(body: Record<string, unknown>): ExpenseInput {
  const { amountCents, paidBy, shares } = body
  if (!isCents(amountCents) || amountCents === 0 || amountCents > MAX_CENTS) throw apiError(400, 'invalid_amount')
  const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : ''
  if (title === '' || title.length > MAX_TITLE) throw apiError(400, 'invalid_expense_title')
  const category = CATEGORIES.find(({ id }) => id === body.category)?.id
  if (!category) throw apiError(400, 'invalid_category')
  if (!isId(paidBy)) throw apiError(400, 'invalid_expense')
  const date = readExpenseDate(body.date)
  return { title, amountCents, category, paidBy, date, shares: readShares(shares, amountCents) }
}

function readShares(value: unknown, total: number) {
  if (!Array.isArray(value) || value.length === 0) throw apiError(400, 'no_members')
  const shares = value.map((share: { memberId?: unknown; cents?: unknown } | null) => {
    const { memberId, cents } = share ?? {}
    if (!isId(memberId)) throw apiError(400, 'invalid_expense')
    if (!isCents(cents)) throw apiError(400, 'invalid_shares')
    return { memberId, cents }
  })
  const sum = shares.reduce((cents, share) => cents + share.cents, 0)
  const people = new Set(shares.map(({ memberId }) => memberId))
  if (sum !== total || people.size < shares.length) throw apiError(400, 'invalid_shares')
  return shares
}

expenses.get('/', async (c) => c.json(await listExpenses(c.env.DB, c.get('familyId'), c.req.query('before') ?? null)))

expenses.get('/:id', async (c) => c.json(await loadExpense(c.env.DB, c.get('familyId'), c.req.param('id'))))

// The phone makes the id, so that sending the same expense again does not add another one.
expenses.post('/', async (c) => {
  const body = await readBody(c)
  if (!isId(body.id)) throw apiError(400, 'invalid_expense')
  await saveExpense(c.env.DB, c.get('familyId'), body.id, readExpense(body))
  return c.body(null, 204)
})

expenses.put('/:id', async (c) => {
  const body = await readBody(c)
  const input = readExpense(body)
  const basis = readBasis(body)
  const { id } = await loadExpense(c.env.DB, c.get('familyId'), c.req.param('id'))
  await saveExpense(c.env.DB, c.get('familyId'), id, input, basis)
  return c.body(null, 204)
})

expenses.delete('/:id', async (c) => {
  await deleteExpense(c.env.DB, c.get('familyId'), c.req.param('id'))
  return c.body(null, 204)
})
