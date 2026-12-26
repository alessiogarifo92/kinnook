import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { hashToken } from '../lib/tokens.ts'
import { call, createFamily, createMember, createTwoFamilies, signIn, type TestMember } from '../test/families.ts'

const DAY = 24 * 60 * 60 * 1000

async function invite(by: TestMember, memberId?: string) {
  const res = await by.call('/invites', { method: 'POST', body: { memberId } })
  expect(res.status).toBe(201)
  return res.json<{ token: string; expiresAt: string }>()
}
const join = (body: object, headers?: Record<string, string>) => call('/join', { method: 'POST', body, headers })
const preview = (token: unknown) => call('/join/preview', { method: 'POST', body: { token } })
const cookieOf = (res: Response) => res.headers.get('Set-Cookie')!.split(';')[0]!
const expire = async (token: string) =>
  env.DB.prepare('UPDATE invites SET expires_at = ? WHERE token_hash = ?')
    .bind(new Date(Date.now() - 1000).toISOString(), await hashToken(token))
    .run()

describe('a new person', () => {
  it('joins the family of the invite with the first free color', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const { token, expiresAt } = await invite(ours)
    expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(7 * DAY - 60_000)
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(7 * DAY)

    // A family id in the request changes nothing.
    const res = await join({ token, name: ' Luca ', familyId: theirs.familyId })
    expect(res.status).toBe(200)
    const luca = { id: expect.any(String), name: 'Luca', color: '#1D6B4F', removed: false }
    const me = await res.json()
    expect(me).toMatchObject({ family: { id: ours.familyId }, member: luca, members: [{ name: 'Marta' }, luca] })
    expect(await (await call('/me', { headers: { Cookie: cookieOf(res) } })).json()).toEqual(me)
    expect(await (await theirs.call('/me')).json()).toMatchObject({ members: [{ name: 'Paolo' }] })
  })

  it('reuses a color only when all are taken, and those of removed members first', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const colors = []
    for (let i = 0; i < 6; i++) {
      const res = await join({ token: (await invite(marta)).token, name: `Persona ${i}` })
      const { member } = await res.json<{ member: { id: string; color: string } }>()
      colors.push(member.color)
      if (i === 1) await marta.call(`/members/${member.id}`, { method: 'DELETE' })
    }
    expect(colors).toEqual(['#1D6B4F', '#2456A6', '#2456A6', '#6B3FA0', '#8A5A00', '#222222'])
    const last = await join({ token: (await invite(marta)).token, name: 'Persona 7' })
    expect(await last.json()).toMatchObject({ member: { color: '#B03A2E' } })
  })

  it('must give a name, and a refused name does not consume the invite', async () => {
    const { token } = await invite(await createFamily('Rossi', 'Marta'))
    const res = await join({ token, name: ' ' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_name' })
    expect((await join({ token, name: 'Luca' })).status).toBe(200)
  })
})

describe('an existing member', () => {
  it('joins again as the same member and keeps the other devices', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const res = await join({ token: (await invite(marta, marta.memberId)).token })
    expect(await res.json()).toMatchObject({ member: { id: marta.memberId, name: 'Marta' }, members: [{ name: 'Marta' }] })
    expect((await marta.call('/me')).status).toBe(200)
  })

  it('can log out the other devices, and only their own', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const tablet = await signIn(ours)
    const res = await join({ token: (await invite(luca, ours.memberId)).token, logOutOthers: true })
    expect((await call('/me', { headers: { Cookie: cookieOf(res) } })).status).toBe(200)
    for (const device of [ours, tablet]) expect((await device.call('/me')).status).toBe(401)
    for (const other of [luca, theirs]) expect((await other.call('/me')).status).toBe(200)
  })
})

it('replaces the session this device already had', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const { token } = await invite(ours)
  expect((await join({ token, name: 'Luca' }, { Cookie: theirs.cookie })).status).toBe(200)
  expect((await theirs.call('/me')).status).toBe(401)
})

describe('preview', () => {
  it('says who invites, without consuming the invite', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const { token } = await invite(marta)
    for (let i = 0; i < 2; i++) expect(await (await preview(token)).json()).toEqual({ family: 'Rossi', member: null })
    const again = await invite(marta, marta.memberId)
    expect(await (await preview(again.token)).json()).toEqual({ family: 'Rossi', member: { name: 'Marta', color: '#B03A2E' } })
    expect((await join({ token, name: 'Luca' })).status).toBe(200)
  })

  it('does not exist as a GET', async () => {
    for (const path of ['/join', '/join/preview']) expect((await call(path)).status).toBe(401)
  })
})

describe('an invite that cannot be used', () => {
  it.each(['preview', 'join'])('is explained by %s', async (route) => {
    const marta = await createFamily('Rossi', 'Marta')
    const attempt = (token: unknown) => (route === 'preview' ? preview(token) : join({ token, name: 'Luca' }))

    const used = (await invite(marta)).token
    await join({ token: used, name: 'Anna' })
    const expired = (await invite(marta)).token
    await expire(expired)

    for (const [token, status, error] of [
      [used, 410, 'invite_used'],
      [expired, 410, 'invite_expired'],
      ['unknown', 404, 'invite_not_found'],
      [undefined, 404, 'invite_not_found'],
      [{ a: 1 }, 404, 'invite_not_found'],
    ] as const) {
      const res = await attempt(token)
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual({ error })
      expect(res.headers.get('Set-Cookie')).toBeNull()
    }
    expect(await (await marta.call('/me')).json()).toMatchObject({ members: [{ name: 'Marta' }, { name: 'Anna' }] })
  })

  it('leaves the other devices of the member signed in', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const { token } = await invite(marta, marta.memberId)
    await expire(token)
    await join({ token, logOutOthers: true }, { Cookie: marta.cookie })
    expect((await marta.call('/me')).status).toBe(200)
  })
})

it('lets only one of several concurrent redeems win', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  const { token } = await invite(marta)
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => join({ token, name: `Luca ${i}` })))
  expect(results.map((res) => res.status).sort()).toEqual([200, 410, 410, 410, 410])
  const count = (table: string) =>
    env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE family_id = ?`).bind(marta.familyId).first('n')
  expect(await count('members')).toBe(2)
  expect(await count('sessions')).toBe(2)
})

it('stores only the hash of the invite token', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  const { token } = await invite(marta)
  const row = await env.DB.prepare('SELECT token_hash FROM invites WHERE family_id = ?').bind(marta.familyId).first('token_hash')
  expect(row).toBe(await hashToken(token))
})

it('limits the attempts of one client', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.20' }
  const statuses = []
  for (let i = 0; i < 31; i++) {
    const path = i % 2 ? '/join' : '/join/preview'
    statuses.push((await call(path, { method: 'POST', body: { token: 'guess', name: 'Luca' }, headers })).status)
  }
  expect(statuses).toEqual([...Array(30).fill(404), 429])
})
