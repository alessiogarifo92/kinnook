import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import {
  cancelOccurrence, createEvent, deleteEvent, loadEventOn, loadOccurrences, replaceOccurrence, updateEvent, type EventInput,
} from '../events.ts'
import { daysBetween, isDate } from '../lib/dates.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { REPEATS } from '../lib/recurrence.ts'

const MAX_TITLE = 100
const MAX_RANGE_DAYS = 62
// Far enough for a grandparent's birthday; anything else is a year typed halfway.
const FIRST_DATE = '1900-01-01'
const LAST_DATE = '2199-12-31'

export const events = new Hono<SessionEnv>()

const isEventDate = (value: unknown): value is string =>
  typeof value === 'string' && isDate(value) && value >= FIRST_DATE && value <= LAST_DATE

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

events.post('/', async (c) => {
  const input = readEvent(await readBody(c))
  return c.json({ id: await createEvent(c.env.DB, c.get('familyId'), input) }, 201)
})

// The event with all its occurrences.
events.put('/:id', async (c) => {
  const input = readEvent(await readBody(c))
  await updateEvent(c.env.DB, c.get('familyId'), c.req.param('id'), input)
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
  const input = readEvent(await readBody(c))
  const { id, date } = c.req.param()
  return c.json({ id: await replaceOccurrence(c.env.DB, c.get('familyId'), id, date, input) })
})

events.delete('/:id/occurrences/:date', async (c) => {
  await cancelOccurrence(c.env.DB, c.get('familyId'), c.req.param('id'), c.req.param('date'))
  return c.body(null, 204)
})
