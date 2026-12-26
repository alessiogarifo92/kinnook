import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import app from '../index.ts'
import { hashToken } from '../lib/tokens.ts'
import { call, ORIGIN } from '../test/families.ts'

const body = { setupSecret: 'test-setup-secret', familyName: ' Famiglia  Rossi ', memberName: 'Marta' }
const countFamilies = () => env.DB.prepare('SELECT count(*) AS n FROM families').first<number>('n')

it('creates the family with its first member and signs the device in', async () => {
  const res = await call('/families', { method: 'POST', body })
  expect(res.status).toBe(201)
  const me = await res.json<{ member: { id: string }; family: { id: string } }>()
  expect(me).toEqual({
    family: { id: expect.any(String), name: 'Famiglia Rossi', currency: 'EUR', timezone: 'Europe/Rome' },
    member: { id: expect.any(String), name: 'Marta', color: '#B03A2E', removed: false },
    members: [{ id: me.member.id, name: 'Marta', color: '#B03A2E', removed: false }],
  })

  const cookie = res.headers.get('Set-Cookie')!.split(';')[0]!
  expect(cookie).toMatch(/^session=[\w-]{43}$/)
  expect(await (await call('/me', { headers: { Cookie: cookie } })).json()).toEqual(me)

  // Only the hash of the token is stored.
  const { token_hash } = (await env.DB.prepare('SELECT token_hash FROM sessions WHERE family_id = ?')
    .bind(me.family.id)
    .first<{ token_hash: string }>())!
  expect(token_hash).toBe(await hashToken(cookie.replace('session=', '')))
})

it.each([
  ['a wrong secret', { setupSecret: 'test-setup-secreT' }, 403, 'wrong_setup_secret'],
  ['no secret', { setupSecret: undefined }, 403, 'wrong_setup_secret'],
  ['a secret that is not text', { setupSecret: { a: 1 } }, 403, 'wrong_setup_secret'],
  ['a blank family name', { familyName: '  ' }, 400, 'invalid_name'],
  ['a missing member name', { memberName: undefined }, 400, 'invalid_name'],
  ['a name over 40 characters', { memberName: 'a'.repeat(41) }, 400, 'invalid_name'],
])('refuses %s', async (_, change, status, error) => {
  const before = await countFamilies()
  const res = await call('/families', { method: 'POST', body: { ...body, ...change } })
  expect(res.status).toBe(status)
  expect(await res.json()).toEqual({ error })
  expect(res.headers.get('Set-Cookie')).toBeNull()
  expect(await countFamilies()).toBe(before)
})

it.each([undefined, ''])('refuses everyone when the secret of the Worker is %o', async (SETUP_SECRET) => {
  const res = await app.request(
    `${ORIGIN}/api/families`,
    { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ ...body, setupSecret: '' }) },
    { ...env, SETUP_SECRET },
  )
  expect(res.status).toBe(503)
  expect(await res.json()).toEqual({ error: 'setup_disabled' })
})

it.each(['not json', '[]', 'null', '"text"'])('refuses the body %s', async (raw) => {
  const res = await app.request(`${ORIGIN}/api/families`, { method: 'POST', headers: { Origin: ORIGIN }, body: raw }, env)
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: 'invalid_body' })
})

it('stops guessing the secret after ten attempts, on both setup routes', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.10' }
  const wrong = { ...body, setupSecret: 'guess' }
  for (let i = 0; i < 10; i++) {
    const path = i % 2 ? '/families' : '/recovery'
    expect((await call(path, { method: 'POST', body: wrong, headers })).status).toBe(403)
  }
  for (const path of ['/families', '/recovery', '/recovery/link']) {
    const res = await call(path, { method: 'POST', body: { ...body, familyId: 'x', memberId: 'x' }, headers })
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'too_many_attempts' })
  }
})
