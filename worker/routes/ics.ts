import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { loadFeedEvents } from '../events.ts'
import { buildCalendar } from '../ics.ts'
import { apiError } from '../lib/errors.ts'
import { hashToken } from '../lib/tokens.ts'

export const ics = new Hono<AppEnv>()

// Read by calendar apps, which have no session: the token in the address is the only key. Never log or repeat it.
ics.get('/:token', async (c) => {
  const family = await c.env.DB.prepare(
    `SELECT f.id, f.name, f.timezone FROM members m JOIN families f ON f.id = m.family_id
     WHERE m.ics_token_hash = ? AND m.removed_at IS NULL`,
  )
    .bind(await hashToken(c.req.param('token')))
    .first<{ id: string; name: string; timezone: string }>()
  if (!family) throw apiError(404, 'not_found')

  const now = new Date()
  const events = await loadFeedEvents(c.env.DB, family.id, now)
  const calendar = buildCalendar({ name: family.name, timezone: family.timezone, events, now })
  return c.body(calendar, 200, { 'Content-Type': 'text/calendar; charset=utf-8' })
})
