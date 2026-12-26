import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import app from '../index.ts'
import { call, createMember, createTwoFamilies, ORIGIN } from '../test/families.ts'

const recoverySecret = 'test-recovery-secret-0123456789'
const post = (path: string, body: object, headers?: Record<string, string>) => call(path, { method: 'POST', body, headers })
type Recovery = { families: { id: string }[] }

it('gives a link to a locked-out member against the recovery secret', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  await ours.call('/logout', { method: 'POST' })

  const { families } = await (await post('/recovery', { recoverySecret })).json<Recovery>()
  expect(families.find((family) => family.id === ours.familyId)).toEqual({
    id: ours.familyId,
    name: 'Rossi',
    members: [
      { id: ours.memberId, name: 'Marta', color: '#B03A2E', removed: false },
      { id: luca.memberId, name: 'Luca', color: '#B03A2E', removed: false },
    ],
  })

  const res = await post('/recovery/link', { recoverySecret, familyId: ours.familyId, memberId: ours.memberId })
  expect(res.status).toBe(201)
  const { token } = await res.json<{ token: string }>()
  expect(await (await post('/join', { token })).json()).toMatchObject({ member: { id: ours.memberId } })
})

it('brings back a member that somebody removed', async () => {
  const { ours } = await createTwoFamilies()
  const eve = await createMember(ours.familyId, 'Eve')
  await eve.call(`/members/${ours.memberId}`, { method: 'DELETE' })

  const { families } = await (await post('/recovery', { recoverySecret })).json<Recovery>()
  expect(families.find((family) => family.id === ours.familyId)).toMatchObject({
    members: [
      { name: 'Marta', removed: true },
      { name: 'Eve', removed: false },
    ],
  })

  const res = await post('/recovery/link', { recoverySecret, familyId: ours.familyId, memberId: ours.memberId })
  expect(res.status).toBe(201)
  const { token } = await res.json<{ token: string }>()
  expect(await (await post('/join', { token })).json()).toMatchObject({ member: { id: ours.memberId, removed: false } })
  // The old phones stay logged out.
  expect((await ours.call('/me')).status).toBe(401)
})

it('refuses a wrong secret, the setup secret, and a session alone', async () => {
  const { ours } = await createTwoFamilies()
  for (const secret of ['wrong', 'test-setup-secret-0123456789', undefined]) {
    const body = { recoverySecret: secret, familyId: ours.familyId, memberId: ours.memberId }
    for (const path of ['/recovery', '/recovery/link']) {
      const res = await ours.call(path, { method: 'POST', body })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'wrong_recovery_secret' })
    }
  }
})

it.each([undefined, '', 'only-23-characters-long'])('is off when the secret of the Worker is %o', async (RECOVERY_SECRET) => {
  for (const path of ['/recovery', '/recovery/link']) {
    const res = await app.request(
      `${ORIGIN}/api${path}`,
      { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ recoverySecret: RECOVERY_SECRET ?? '' }) },
      { ...env, RECOVERY_SECRET },
    )
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'recovery_disabled' })
  }
})

it('is off when its secret is the setup secret, which then still creates families', async () => {
  const request = (path: string, body: object) =>
    app.request(
      `${ORIGIN}/api${path}`,
      { method: 'POST', headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.31' }, body: JSON.stringify(body) },
      { ...env, RECOVERY_SECRET: env.SETUP_SECRET },
    )
  for (const path of ['/recovery', '/recovery/link']) {
    const res = await request(path, { recoverySecret: env.SETUP_SECRET })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'recovery_disabled' })
  }
  const body = { setupSecret: env.SETUP_SECRET, familyName: 'Rossi', memberName: 'Marta' }
  expect((await request('/families', body)).status).toBe(201)
})

it('stops guessing the secret after ten attempts on both routes together', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.30' }
  for (let i = 0; i < 10; i++) {
    const path = i % 2 ? '/recovery' : '/recovery/link'
    expect((await post(path, { recoverySecret: 'guess' }, headers)).status).toBe(403)
  }
  for (const path of ['/recovery', '/recovery/link']) {
    expect((await post(path, { recoverySecret }, headers)).status).toBe(429)
  }
})

it('finds a member only inside the given family', async () => {
  const { ours, theirs } = await createTwoFamilies()
  await ours.call('/logout', { method: 'POST' })
  await env.DB.prepare("UPDATE members SET removed_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(theirs.memberId).run()
  for (const memberId of [theirs.memberId, 'unknown', undefined]) {
    const res = await post('/recovery/link', { recoverySecret, familyId: ours.familyId, memberId })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'member_not_found' })
  }
  expect(await env.DB.prepare('SELECT removed_at FROM members WHERE id = ?').bind(theirs.memberId).first('removed_at')).not.toBeNull()
})
