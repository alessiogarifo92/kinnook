import type { Context } from 'hono'
import type { AppEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { hashToken, newToken } from './lib/tokens.ts'
import { MEMBER_COLORS } from './members.ts'
import { currentSessionHash, newSession } from './session.ts'

const INVITE_MS = 7 * 24 * 60 * 60 * 1000

/** SQL condition of an invite that can still be redeemed. It binds the token hash as ?1 and the current time as ?2. */
export const USABLE_INVITE = 'token_hash = ?1 AND used_at IS NULL AND expires_at > ?2'

export async function newInvite() {
  const token = newToken()
  return { token, hash: await hashToken(token), expiresAt: new Date(Date.now() + INVITE_MS).toISOString() }
}

/**
 * Creates an invite in the name of a session: for a new person, or with `memberId` for one more device of that member.
 * It reads the session again while inserting, so a member removed in the meantime leaves no invite behind.
 */
export async function createInvite(db: D1Database, sessionHash: string, memberId: string | null) {
  const { token, hash, expiresAt } = await newInvite()
  const { meta } = await db
    .prepare(
      `INSERT INTO invites (token_hash, family_id, member_id, created_by, creator_lineage, creator_inviters, expires_at)
       SELECT ?1, s.family_id, ?2, s.member_id, s.lineage, s.inviters, ?3
       FROM sessions s JOIN members creator ON creator.family_id = s.family_id AND creator.id = s.member_id
       WHERE s.token_hash = ?4 AND creator.removed_at IS NULL AND (?2 IS NULL OR EXISTS (
         SELECT 1 FROM members m WHERE m.family_id = s.family_id AND m.id = ?2 AND m.removed_at IS NULL
       ))`,
    )
    .bind(hash, memberId, expiresAt, sessionHash)
    .run()
  if (meta.changes === 0) {
    const session = await db.prepare('SELECT 1 FROM sessions WHERE token_hash = ?').bind(sessionHash).first()
    throw session ? apiError(404, 'member_not_found') : apiError(401, 'signed_out')
  }
  return { token, expiresAt }
}

/** Creates a link for a member without any session, and takes the member back into the family if they were removed. */
export async function createRecoveryInvite(db: D1Database, familyId: string, memberId: string) {
  const { token, hash, expiresAt } = await newInvite()
  const [, created] = await db.batch([
    db.prepare('UPDATE members SET removed_at = NULL WHERE family_id = ? AND id = ?').bind(familyId, memberId),
    db
      .prepare(
        `INSERT INTO invites (token_hash, family_id, member_id, expires_at)
         SELECT ?, family_id, id, ? FROM members WHERE family_id = ? AND id = ?`,
      )
      .bind(hash, expiresAt, familyId, memberId),
  ])
  if (created!.meta.changes === 0) throw apiError(404, 'member_not_found')
  return { token, expiresAt }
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

/**
 * Uses an invite up and signs this device in: as the member of the invite, or as a new one called `name`. Returns null
 * if the invite can no longer be redeemed.
 */
export async function redeemInvite(c: Context<AppEnv>, invite: string, { name, logOutOthers }: { name: string; logOutOthers: boolean }) {
  const { DB } = c.env
  const now = new Date().toISOString()
  const session = await newSession(c)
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
    ).bind(invite, now, await currentSessionHash(c), Number(logOutOthers)),
    // The calendar links created on those devices go with them.
    DB.prepare(
      `UPDATE members SET ics_token_hash = NULL WHERE ?3 AND EXISTS (
         SELECT 1 ${usable} AND family_id = members.family_id AND (
           member_id = members.id OR member_id IN (SELECT value FROM json_each(members.ics_token_lineage))
         )
       )`,
    ).bind(invite, now, Number(logOutOthers)),
    // Links that whoever held those devices may have prepared go with them.
    DB.prepare(
      `DELETE FROM invites WHERE ?3 AND used_at IS NULL AND token_hash <> ?1
       AND family_id IN (SELECT family_id ${usable} AND member_id IS NOT NULL)`,
    ).bind(invite, now, Number(logOutOthers)),
    DB.prepare(
      `INSERT INTO sessions (token_hash, family_id, member_id, last_seen_at, expires_at, lineage, inviters)
       SELECT ?3, family_id, coalesce(member_id, ?4), ?5, ?6, ${LINEAGE}, ${INVITERS} ${usable}`,
    ).bind(invite, now, session.hash, newMemberId, session.lastSeenAt, session.expiresAt),
    DB.prepare(
      `UPDATE invites SET used_at = ?2 WHERE ${USABLE_INVITE} RETURNING family_id, coalesce(member_id, ?3) AS member_id`,
    ).bind(invite, now, newMemberId),
  ])
  const joined = results.at(-1)!.results[0]
  if (!joined) return null
  session.send()
  return joined
}
