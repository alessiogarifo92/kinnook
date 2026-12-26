import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { apiError } from '../lib/errors.ts'
import { hashToken, newToken } from '../lib/tokens.ts'

/** The secret link of a member to the calendar feed (ics.ts). Only its hash is stored, so it is shown once. */
export const calendarLink = new Hono<SessionEnv>()

calendarLink.get('/', async (c) => {
  const active = await c.env.DB.prepare('SELECT ics_token_hash IS NOT NULL AS active FROM members WHERE family_id = ? AND id = ?')
    .bind(c.get('familyId'), c.get('memberId'))
    .first<number>('active')
  return c.json({ active: active === 1 })
})

// Creates the link; the one this member had before stops working.
calendarLink.post('/', async (c) => {
  const token = newToken()
  const { meta } = await c.env.DB.prepare(
    'UPDATE members SET ics_token_hash = ? WHERE family_id = ? AND id = ? AND removed_at IS NULL',
  )
    .bind(await hashToken(token), c.get('familyId'), c.get('memberId'))
    .run()
  if (meta.changes === 0) throw apiError(401, 'signed_out')
  return c.json({ token }, 201)
})
