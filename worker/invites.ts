import { apiError } from './lib/errors.ts'
import { hashToken, newToken } from './lib/tokens.ts'

const INVITE_MS = 7 * 24 * 60 * 60 * 1000

/** SQL condition of an invite that can still be redeemed. It binds the token hash as ?1 and the current time as ?2. */
export const USABLE_INVITE = 'token_hash = ?1 AND used_at IS NULL AND expires_at > ?2'

async function newInvite() {
  const token = newToken()
  return { token, hash: await hashToken(token), expiresAt: new Date(Date.now() + INVITE_MS).toISOString() }
}

/** An invite for a new person. */
export async function invitePerson(db: D1Database, familyId: string) {
  const { token, hash, expiresAt } = await newInvite()
  await db
    .prepare('INSERT INTO invites (token_hash, family_id, expires_at) VALUES (?, ?, ?)')
    .bind(hash, familyId, expiresAt)
    .run()
  return { token, expiresAt }
}

/** A link that signs one more device in as an existing member. */
export async function inviteDevice(db: D1Database, familyId: string, memberId: string) {
  const { token, hash, expiresAt } = await newInvite()
  const { meta } = await db
    .prepare(
      `INSERT INTO invites (token_hash, family_id, member_id, expires_at)
       SELECT ?, family_id, id, ? FROM members WHERE family_id = ? AND id = ? AND removed_at IS NULL`,
    )
    .bind(hash, expiresAt, familyId, memberId)
    .run()
  if (meta.changes === 0) throw apiError(404, 'member_not_found')
  return { token, expiresAt }
}
