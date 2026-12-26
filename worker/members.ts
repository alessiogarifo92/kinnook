/** Member colors of DESIGN.md, in the order they are given out. */
export const MEMBER_COLORS = ['#B03A2E', '#1D6B4F', '#2456A6', '#6B3FA0', '#8A5A00', '#222222'] as const

type MemberRow = { id: string; name: string; color: string; removed: number }

/** What `GET /me` answers; the client type is `Me` in src/lib/me.ts. */
export async function loadMe(db: D1Database, familyId: string, memberId: string) {
  const [families, rows] = await db.batch([
    db.prepare('SELECT id, name, currency, timezone FROM families WHERE id = ?').bind(familyId),
    db
      .prepare('SELECT id, name, color, removed_at IS NOT NULL AS removed FROM members WHERE family_id = ? ORDER BY rowid')
      .bind(familyId),
  ])
  const members = (rows!.results as MemberRow[]).map((row) => ({ ...row, removed: row.removed === 1 }))
  return {
    member: members.find((member) => member.id === memberId)!,
    family: families!.results[0] as { id: string; name: string; currency: string; timezone: string },
    members,
  }
}
