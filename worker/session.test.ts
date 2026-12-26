import { env, exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { hashToken } from './lib/tokens.ts'
import { call, createFamily, ORIGIN, type TestMember } from './test/families.ts'

const DAY = 24 * 60 * 60 * 1000
const agoISO = (ms: number) => new Date(Date.now() - ms).toISOString()

const hashOf = (member: TestMember) => hashToken(member.cookie.replace('session=', ''))
const setSession = async (member: TestMember, column: 'last_seen_at' | 'expires_at', value: string) =>
  env.DB.prepare(`UPDATE sessions SET ${column} = ? WHERE token_hash = ?`).bind(value, await hashOf(member)).run()
const readSession = async (member: TestMember) =>
  env.DB.prepare('SELECT last_seen_at, expires_at FROM sessions WHERE token_hash = ?')
    .bind(await hashOf(member))
    .first<{ last_seen_at: string; expires_at: string }>()

it('refuses a request without a valid session', async () => {
  for (const cookie of ['', 'session=', 'session=unknown']) {
    const res = await call('/me', { headers: { Cookie: cookie } })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
  }
})

it('refuses an expired session', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  await setSession(marta, 'expires_at', agoISO(1000))
  expect((await marta.call('/me')).status).toBe(401)
})

it('refuses a removed member even if a session is left', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  await env.DB.prepare('UPDATE members SET removed_at = ? WHERE id = ?').bind(agoISO(0), marta.memberId).run()
  expect((await marta.call('/me')).status).toBe(401)
})

it('writes last_seen_at at most once a day, and then renews the session', async () => {
  const marta = await createFamily('Rossi', 'Marta')

  const recent = agoISO(DAY - 60_000)
  await setSession(marta, 'last_seen_at', recent)
  const quiet = await marta.call('/me')
  expect(quiet.headers.get('Set-Cookie')).toBeNull()
  expect((await readSession(marta))!.last_seen_at).toBe(recent)

  await setSession(marta, 'last_seen_at', agoISO(DAY + 60_000))
  await setSession(marta, 'expires_at', new Date(Date.now() + DAY).toISOString())
  const renewed = await marta.call('/me')
  expect(renewed.headers.get('Set-Cookie')).toContain(`${marta.cookie}; Max-Age=34560000`)
  const row = (await readSession(marta))!
  expect(Date.now() - Date.parse(row.last_seen_at)).toBeLessThan(60_000)
  expect(Date.parse(row.expires_at) - Date.now()).toBeGreaterThan(399 * DAY)
})

it.each([
  ['https://kinnook.test', true],
  ['https://localhost.kinnook.test', true],
  ['http://localhost:4173', false],
  ['http://127.0.0.1:4173', false],
])('on %s the cookie has Secure: %s', async (origin, secure) => {
  const marta = await createFamily('Rossi', 'Marta')
  await setSession(marta, 'last_seen_at', agoISO(2 * DAY))
  const res = await exports.default.fetch(`${origin}/api/me`, { headers: { Cookie: marta.cookie } })
  const attributes = res.headers.get('Set-Cookie')!.split('; ').slice(1)
  expect(attributes).toEqual(['Max-Age=34560000', 'Path=/', 'HttpOnly', ...(secure ? ['Secure'] : []), 'SameSite=Lax'])
})

it.each([
  ['another site', { Origin: 'https://evil.test' }],
  ['a sibling host', { Origin: 'https://x.kinnook.test' }],
  ['another scheme', { Origin: 'http://kinnook.test' }],
  ['an opaque origin', { Origin: 'null' }],
])('refuses a change that comes from %s', async (_, headers) => {
  const marta = await createFamily('Rossi', 'Marta')
  const res = await marta.call('/logout', { method: 'POST', headers })
  expect(res.status).toBe(403)
  expect(await res.json()).toEqual({ error: 'wrong_origin' })
  expect(await readSession(marta)).not.toBeNull()
})

it('refuses a change without an Origin', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  const res = await exports.default.fetch(`${ORIGIN}/api/logout`, { method: 'POST', headers: { Cookie: marta.cookie } })
  expect(res.status).toBe(403)
})
