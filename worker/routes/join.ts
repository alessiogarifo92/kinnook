import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { USABLE_INVITE } from '../invites.ts'
import { apiError } from '../lib/errors.ts'
import { readBody, readName } from '../lib/input.ts'
import { hashToken } from '../lib/tokens.ts'
import { loadMe, MEMBER_COLORS } from '../members.ts'
import { limitAttempts } from '../rate-limit.ts'
import { currentSessionHash, newSession } from '../session.ts'

export const join = new Hono<AppEnv>()

type Invite = {
  used_at: string | null
  expires_at: string
  family: string
  member_id: string | null
  name: string
  color: string
}

/** Lineage of the session an invite opens (see migrations/0003_session_lineage.sql). */
const LINEAGE = `CASE WHEN member_id <> created_by THEN (
  SELECT json_group_array(value) FROM (
    SELECT value FROM json_each(creator_lineage)
    UNION SELECT value FROM json_each(creator_inviters)
    UNION SELECT created_by
  )
) ELSE creator_lineage END`

/** Inviters of the session an invite opens (see migrations/0004_session_inviters.sql). */
const INVITERS = `CASE
  WHEN member_id IS NULL THEN json_insert(creator_inviters, '$[#]', created_by)
  WHEN member_id = created_by THEN creator_inviters
  ELSE '[]'
END`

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

  const now = new Date().toISOString()
  const session = await newSession(c)
  const logOutOthers = body.logOutOthers === true ? 1 : 0
  const newMemberId = crypto.randomUUID()
  const usable = `FROM invites WHERE ${USABLE_INVITE}`

  // A batch is one transaction and D1 runs them one at a time. Every statement depends on the invite being usable and
  // the last one uses it up, so of two concurrent redeems the second finds nothing to do.
  const results = await DB.batch<{ family_id: string; member_id: string }>([
    // The color least used by the active members, in the order of MEMBER_COLORS.
    DB.prepare(
      `INSERT INTO members (family_id, id, name, color)
       SELECT family_id, ?3, ?4, (
         SELECT c.value FROM json_each(?5) c
         ORDER BY (
           SELECT count(*) FROM members m
           WHERE m.family_id = invites.family_id AND m.color = c.value AND m.removed_at IS NULL
         ), c.key
         LIMIT 1
       ) ${usable} AND member_id IS NULL`,
    ).bind(invite, now, newMemberId, name, JSON.stringify(MEMBER_COLORS)),
    // The session this device had is replaced. Only if asked, the member's other devices go too, with the sessions they
    // may have opened as somebody else. The new session is not there yet, so its own lineage does not matter.
    DB.prepare(
      `DELETE FROM sessions WHERE EXISTS (SELECT 1 ${usable}) AND (
         token_hash = ?3 OR (?4 AND EXISTS (
           SELECT 1 ${usable} AND family_id = sessions.family_id AND (
             member_id = sessions.member_id OR member_id IN (SELECT value FROM json_each(sessions.lineage))
           )
         ))
       )`,
    ).bind(invite, now, await currentSessionHash(c), logOutOthers),
    // The calendar links created on those devices go with them.
    DB.prepare(
      `UPDATE members SET ics_token_hash = NULL WHERE ?3 AND EXISTS (
         SELECT 1 ${usable} AND family_id = members.family_id AND (
           member_id = members.id OR member_id IN (SELECT value FROM json_each(members.ics_token_lineage))
         )
       )`,
    ).bind(invite, now, logOutOthers),
    // Links that whoever held those devices may have prepared go with them.
    DB.prepare(
      `DELETE FROM invites WHERE ?3 AND used_at IS NULL AND token_hash <> ?1
       AND family_id IN (SELECT family_id ${usable} AND member_id IS NOT NULL)`,
    ).bind(invite, now, logOutOthers),
    DB.prepare(
      `INSERT INTO sessions (token_hash, family_id, member_id, last_seen_at, expires_at, lineage, inviters)
       SELECT ?3, family_id, coalesce(member_id, ?4), ?5, ?6, ${LINEAGE}, ${INVITERS} ${usable}`,
    ).bind(invite, now, session.hash, newMemberId, session.lastSeenAt, session.expiresAt),
    DB.prepare(
      `UPDATE invites SET used_at = ?2 WHERE ${USABLE_INVITE} RETURNING family_id, coalesce(member_id, ?3) AS member_id`,
    ).bind(invite, now, newMemberId),
  ])
  const joined = results.at(-1)!.results[0]
  if (!joined) {
    // Someone else redeemed it, or the member was removed, since readInvite above.
    await readInvite(DB, invite)
    throw apiError(410, 'invite_used')
  }

  session.send()
  return c.json(await loadMe(DB, joined.family_id, joined.member_id))
})
