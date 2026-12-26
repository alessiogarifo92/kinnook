import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import {
  cancelOccurrence, createEvent, deleteEvent, isEventDate, loadEvent, loadEventOn, loadOccurrences, replaceOccurrence, updateEvent,
  type EventInput,
} from '../events.ts'
import { daysBetween } from '../lib/dates.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { isId } from '../lib/money-input.ts'
import { REPEATS } from '../lib/recurrence.ts'
import { readBasis } from '../lib/version.ts'
import { requireSameFamily } from '../session.ts'

const MAX_TITLE = 100
const MAX_RANGE_DAYS = 62

export const events = new Hono<SessionEnv>()

// What was typed for a family must not end up in one joined later.
events.use(requireSameFamily)

/** The fields of an event, checked. That the members are in the family is checked while saving. */
function readEvent(body: Record<string, unknown>): EventInput {
  const { date, time, memberIds } = body
  const repeat = REPEATS.find((known) => known === body.repeat) ?? null
  const repeatUntil = body.repeatUntil ?? null

  const title = typeof body.title === 'string' ? body.title.replace(/[\s\p{Cc}]+/gu, ' ').trim() : ''
  if (title === '' || title.length > MAX_TITLE) throw apiError(400, 'invalid_title')
  if (!isEventDate(date)) throw apiError(400, 'invalid_date')
  if (time !== null && !(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw apiError(400, 'invalid_time')
  if (repeat === null && ((body.repeat ?? null) !== null || repeatUntil !== null)) throw apiError(400, 'invalid_repeat')
  if (repeatUntil !== null && !(isEventDate(repeatUntil) && repeatUntil >= date)) throw apiError(400, 'invalid_repeat_end')
  if (!Array.isArray(memberIds) || memberIds.length === 0 || !memberIds.every((id) => typeof id === 'string')) {
    throw apiError(400, 'no_members')
  }
  return { title, date, time, repeat, repeatUntil, memberIds: [...new Set(memberIds as string[])] }
}

// Every occurrence between two days, both included.
events.get('/', async (c) => {
  const { from = '', to = '' } = c.req.query()
  if (!isEventDate(from) || !isEventDate(to) || from > to || daysBetween(from, to) >= MAX_RANGE_DAYS) {
    throw apiError(400, 'invalid_range')
  }
  return c.json({ occurrences: await loadOccurrences(c.env.DB, c.get('familyId'), from, to) })
})

// The phone makes the id, so that sending the same event again does not add another one.
events.post('/', async (c) => {
  const body = await readBody(c)
  if (!isId(body.id)) throw apiError(400, 'invalid_event')
  await createEvent(c.env.DB, c.get('familyId'), body.id, readEvent(body))
  return c.body(null, 204)
})

// The event with all its occurrences.
events.get('/:id', async (c) => c.json(await loadEvent(c.env.DB, c.get('familyId'), c.req.param('id'))))

events.put('/:id', async (c) => {
  const body = await readBody(c)
  await updateEvent(c.env.DB, c.get('familyId'), c.req.param('id'), readEvent(body), readBasis(body))
  return c.body(null, 204)
})

events.delete('/:id', async (c) => {
  await deleteEvent(c.env.DB, c.get('familyId'), c.req.param('id'))
  return c.body(null, 204)
})

// One occurrence, named by its day in the series.
events.get('/:id/occurrences/:date', async (c) =>
  c.json(await loadEventOn(c.env.DB, c.get('familyId'), c.req.param('id'), c.req.param('date'))),
)

events.put('/:id/occurrences/:date', async (c) => {
  const body = await readBody(c)
  const { id, date } = c.req.param()
  return c.json({ id: await replaceOccurrence(c.env.DB, c.get('familyId'), id, date, readEvent(body), readBasis(body)) })
})

events.delete('/:id/occurrences/:date', async (c) => {
  await cancelOccurrence(c.env.DB, c.get('familyId'), c.req.param('id'), c.req.param('date'))
  return c.body(null, 204)
})
