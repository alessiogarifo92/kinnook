import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { call, createMember, createTwoFamilies, signIn, type TestMember } from '../test/families.ts'

const invite = async (by: TestMember, memberId?: string) =>
  (await (await by.call('/invites', { method: 'POST', body: { memberId } })).json<{ token: string }>()).token
const remove = (by: TestMember, id: string) => by.call(`/members/${id}`, { method: 'DELETE' })

it('removes a member softly: sessions, calendar link and pending links stop working, the row stays', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  const tablet = await signIn(luca)
  await env.DB.prepare('UPDATE members SET ics_token_hash = ? WHERE id = ?').bind(crypto.randomUUID(), luca.memberId).run()
  const rejoin = await invite(ours, luca.memberId)
  const own = await invite(ours, ours.memberId)

  expect((await remove(ours, luca.memberId)).status).toBe(204)

  for (const device of [luca, tablet]) expect((await device.call('/me')).status).toBe(401)
  const row = await env.DB.prepare('SELECT name, ics_token_hash, removed_at FROM members WHERE id = ?').bind(luca.memberId).first()
  expect(row).toEqual({ name: 'Luca', ics_token_hash: null, removed_at: expect.any(String) })
  expect((await call('/join', { method: 'POST', body: { token: rejoin } })).status).toBe(404)
  expect((await call('/join', { method: 'POST', body: { token: own } })).status).toBe(200)
})

it('does not remove a member twice, an unknown one, or yourself', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  await remove(ours, luca.memberId)
  for (const id of [luca.memberId, 'unknown']) {
    const res = await remove(ours, id)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'member_not_found' })
  }
  const self = await remove(ours, ours.memberId)
  expect(self.status).toBe(409)
  expect(await self.json()).toEqual({ error: 'cannot_remove_yourself' })
})

it('never leaves a family empty when two members remove each other', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  await Promise.all([remove(ours, luca.memberId), remove(luca, ours.memberId)])
  const active = await env.DB.prepare('SELECT count(*) AS n FROM members WHERE family_id = ? AND removed_at IS NULL')
    .bind(ours.familyId)
    .first('n')
  expect(active).toBe(1)
})

it('cannot touch another family: no removal, no re-join link', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const pending = await invite(theirs, theirs.memberId)

  expect((await remove(ours, theirs.memberId)).status).toBe(404)
  const res = await ours.call('/invites', { method: 'POST', body: { memberId: theirs.memberId, familyId: theirs.familyId } })
  expect(res.status).toBe(404)

  expect(await (await theirs.call('/me')).json()).toMatchObject({ members: [{ id: theirs.memberId, removed: false }] })
  expect((await call('/join/preview', { method: 'POST', body: { token: pending } })).status).toBe(200)
})
