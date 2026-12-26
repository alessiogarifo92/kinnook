import { apiError } from './lib/errors.ts'
import { hashToken, newToken } from './lib/tokens.ts'

const INVITE_MS = 7 * 24 * 60 * 60 * 1000

/** SQL condition of an invite that can still be redeemed. It binds the token hash as ?1 and the current time as ?2. */
export const USABLE_INVITE = 'token_hash = ?1 AND used_at IS NULL AND expires_at > ?2'

async function newInvite() {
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
