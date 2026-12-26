import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { addItems, checkItem, deleteItem, listItems, readItem, readTime } from '../items.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { requireSameFamily } from '../session.ts'

/**
 * The shopping list. Phones queue changes while offline and send them again when an answer is lost, so every change says
 * when it was made (`at`), can be repeated, and answers 204 also when there is nothing left to change.
 */
export const items = new Hono<SessionEnv>()

// A waiting change must not end up in the list of a family joined later.
items.use(requireSameFamily)

items.get('/', async (c) => c.json(await listItems(c.env.DB, c.get('familyId'))))

items.post('/', async (c) => {
  const body = await readBody(c)
  const by = { familyId: c.get('familyId'), memberId: c.get('memberId') }
  await addItems(c.env.DB, by, [readItem(body)], readTime(body.at))
  return c.body(null, 204)
})

items.patch('/:id', async (c) => {
  const { done, at } = await readBody(c)
  // An absolute value, never "toggle": repeating it does no harm.
  if (typeof done !== 'boolean') throw apiError(400, 'invalid_item')
  await checkItem(c.env.DB, c.get('familyId'), c.req.param('id'), done, readTime(at))
  return c.body(null, 204)
})

items.delete('/:id', async (c) => {
  await deleteItem(c.env.DB, c.get('familyId'), c.req.param('id'))
  return c.body(null, 204)
})
