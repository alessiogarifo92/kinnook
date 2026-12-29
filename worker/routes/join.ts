import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { redeemInvite } from '../invites.ts'
import { apiError } from '../lib/errors.ts'
import { readBody, readName } from '../lib/input.ts'
import { hashToken } from '../lib/tokens.ts'
import { loadMe } from '../members.ts'
import { limitAttempts } from '../rate-limit.ts'

export const join = new Hono<AppEnv>()

type Invite = {
  used_at: string | null
  expires_at: string
  family: string
  member_id: string | null
  name: string
  color: string
}

/** Reads an invite without redeeming it, or explains why it cannot be used. */
async function readInvite(db: D1Database, hash: string) {
  const invite = await db
    .prepare(
      `SELECT i.used_at, i.expires_at, i.member_id, f.name AS family, m.name, m.color
       FROM invites i
       JOIN families f ON f.id = i.family_id
       LEFT JOIN members m ON m.family_id = i.family_id AND m.id = i.member_id
       WHERE i.token_hash = ?`,
    )
    .bind(hash)
    .first<Invite>()
  if (!invite) throw apiError(404, 'invite_not_found')
  if (invite.used_at) throw apiError(410, 'invite_used')
  if (invite.expires_at <= new Date().toISOString()) throw apiError(410, 'invite_expired')
  return invite
}

const readToken = (value: unknown) => hashToken(typeof value === 'string' ? value : '')

// Lets the join screen show the family and the right fields. It changes nothing: only the tap on the button redeems.
join.post('/preview', async (c) => {
  await limitAttempts(c, 'join')
  const { token } = await readBody(c)
  const { family, member_id, name, color } = await readInvite(c.env.DB, await readToken(token))
  return c.json({ family, member: member_id === null ? null : { name, color } })
})

join.post('/', async (c) => {
  await limitAttempts(c, 'join')
  const body = await readBody(c)
  const { DB } = c.env
  const invite = await readToken(body.token)
  const isNewPerson = (await readInvite(DB, invite)).member_id === null
  const name = isNewPerson ? readName(body.name) : ''

  const joined = await redeemInvite(c, invite, { name, logOutOthers: body.logOutOthers === true })
  if (!joined) {
    // Someone else redeemed it, or the member was removed, since readInvite above.
    await readInvite(DB, invite)
    throw apiError(410, 'invite_used')
  }

  return c.json(await loadMe(DB, joined.family_id, joined.member_id))
})
