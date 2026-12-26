import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { apiError } from '../lib/errors.ts'
import { hashToken, newToken } from '../lib/tokens.ts'
import { requireSameFamily } from '../session.ts'

/** The secret link of a member to the calendar feed (ics.ts). Only its hash is stored, so it is shown once. */
export const calendarLink = new Hono<SessionEnv>()

// A window left open on another family must not replace the link of this one.
calendarLink.use(requireSameFamily)

calendarLink.get('/', async (c) => {
  const active = await c.env.DB.prepare('SELECT ics_token_hash IS NOT NULL AS active FROM members WHERE family_id = ? AND id = ?')
    .bind(c.get('familyId'), c.get('memberId'))
    .first<number>('active')
  return c.json({ active: active === 1 })
})

// Creates the link; the one this member had before stops working. Reading the session again while saving leaves no link to
// a member removed in the meantime, not even as somebody else.
calendarLink.post('/', async (c) => {
  const token = newToken()
  const { meta } = await c.env.DB.prepare(
    `UPDATE members SET ics_token_hash = ?1, ics_token_lineage = s.lineage FROM sessions s
     WHERE s.token_hash = ?2 AND members.family_id = s.family_id AND members.id = s.member_id AND members.removed_at IS NULL`,
  )
    .bind(await hashToken(token), c.get('sessionHash'))
    .run()
  if (meta.changes === 0) throw apiError(401, 'signed_out')
  return c.json({ token }, 201)
})
