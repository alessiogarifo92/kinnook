import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { createMember, createTwoFamilies, signIn } from '../test/families.ts'

it('returns the member, the family and its members, removed ones included', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca', '#1D6B4F')
  await env.DB.prepare("UPDATE members SET removed_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(luca.memberId).run()

  const res = await ours.call('/me')
  expect(res.status).toBe(200)
  const text = await res.text()
  expect(JSON.parse(text)).toEqual({
    family: { id: ours.familyId, name: 'Rossi', currency: 'EUR', timezone: 'Europe/Rome' },
    member: { id: ours.memberId, name: 'Marta', color: '#B03A2E', removed: false },
    members: [
      { id: ours.memberId, name: 'Marta', color: '#B03A2E', removed: false },
      { id: luca.memberId, name: 'Luca', color: '#1D6B4F', removed: true },
    ],
  })
  expect(text).not.toContain(theirs.familyId)
})

it('ignores a family id sent by the client', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const res = await ours.call(`/me?familyId=${theirs.familyId}`, { headers: { 'X-Family-Id': theirs.familyId } })
  expect(await res.json()).toMatchObject({ family: { id: ours.familyId } })
})

it('logs out this device only', async () => {
  const { ours } = await createTwoFamilies()
  const tablet = await signIn(ours)
  const res = await ours.call('/logout', { method: 'POST' })
  expect(res.status).toBe(204)
  expect(res.headers.get('Set-Cookie')).toBe('session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax')
  expect((await ours.call('/me')).status).toBe(401)
  expect((await tablet.call('/me')).status).toBe(200)
})
