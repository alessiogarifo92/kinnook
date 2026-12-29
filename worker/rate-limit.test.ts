import { env } from 'cloudflare:workers'
import { beforeEach, expect, it } from 'vitest'
import { hashToken } from './lib/tokens.ts'
import { clientKey, countAttempts } from './rate-limit.ts'

const START = Date.parse('2026-01-01T10:00:00Z')
const MINUTE = 60_000
const attempt = async (ip: string, now = START, bucket: 'join' | 'recovery' = 'recovery') =>
  (await countAttempts(env, { [bucket]: ip }, now)) === null
const count = () => env.DB.prepare('SELECT count(*) AS n, sum(attempts) AS attempts FROM rate_limits').first()

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM rate_limits').run()
})

it('allows ten attempts in a window, then refuses until it ends', async () => {
  for (let i = 0; i < 10; i++) expect(await attempt('192.0.2.1', START + i * MINUTE)).toBe(true)
  expect(await attempt('192.0.2.1', START + 11 * MINUTE)).toBe(false)
  expect(await attempt('192.0.2.1', START + 15 * MINUTE - 1)).toBe(false)
  expect(await attempt('192.0.2.1', START + 15 * MINUTE)).toBe(true)
})

it('counts every client and every bucket on its own', async () => {
  for (let i = 0; i < 11; i++) await attempt('192.0.2.1')
  expect(await attempt('192.0.2.1')).toBe(false)
  expect(await attempt('192.0.2.2')).toBe(true)
  expect(await attempt('192.0.2.1', START, 'join')).toBe(true)
})

it('does not let concurrent attempts slip through', async () => {
  const allowed = await Promise.all(Array.from({ length: 15 }, () => attempt('192.0.2.1')))
  expect(allowed.filter(Boolean)).toHaveLength(10)
})

it('stores no address in clear and forgets ended windows', async () => {
  await attempt('192.0.2.1')
  await attempt('192.0.2.2', START + 20 * MINUTE)
  const { results } = await env.DB.prepare('SELECT * FROM rate_limits').all<{ key_hash: string }>()
  expect(results).toHaveLength(1)
  expect(results[0]!.key_hash).toMatch(/^[0-9a-f]{64}$/)
  // Without the secrets of the Worker, hashing every address does not find the one behind a row.
  expect(results[0]!.key_hash).not.toBe(await hashToken('recovery:192.0.2.2'))
})

it('counts in all the buckets or in none, and names the one used up', async () => {
  const send = (askCode: string, emailCodes: string, now = START) => countAttempts(env, { askCode, emailCodes, createCodes: '' }, now)
  for (let i = 0; i < 3; i++) expect(await send(`client ${i}`, 'marta')).toBeNull()
  const before = await count()
  expect(await send('client 9', 'marta')).toBe('emailCodes')
  // Nothing written: neither for the new client nor for everybody.
  expect(await count()).toEqual(before)
  expect(await send('client 9', 'luca')).toBeNull()
  // Each bucket has its own window.
  expect(await send('client 0', 'marta', START + 60 * MINUTE - 1)).toBe('emailCodes')
  expect(await send('client 0', 'marta', START + 60 * MINUTE)).toBeNull()
})

it('stops at 70 new families a day for everybody', async () => {
  const send = (n: number, now = START) => countAttempts(env, { askCode: `client ${n}`, emailCodes: `email ${n}`, createCodes: '' }, now)
  const answers = await Promise.all(Array.from({ length: 75 }, (_, n) => send(n)))
  expect(answers.filter((answer) => answer === null)).toHaveLength(70)
  expect(answers.filter((answer) => answer === 'createCodes')).toHaveLength(5)
  expect(await send(200, START + 24 * 60 * MINUTE - 1)).toBe('createCodes')
  expect(await send(200, START + 24 * 60 * MINUTE)).toBeNull()
})

it('counts a whole IPv6 /64 as one client', () => {
  const first = clientKey('2001:db8:1:1::1')
  expect(clientKey('2001:db8:1:1:ffff:0:0:1')).toBe(first)
  expect(clientKey('2001:db8:1:2::1')).not.toBe(first)
})

it.each([
  ['192.0.2.1', '192.0.2.1'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
  ['2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
  ['2001:db8::1', '2001:db8:0:0::/64'],
  ['2001:db8::3:4:5:6:7', '2001:db8:0:3::/64'],
  ['::1', '0:0:0:0::/64'],
  ['fe80::', 'fe80:0:0:0::/64'],
  ['::ffff:192.0.2.1', '192.0.2.1'],
])('%s is counted as %s', (ip, key) => {
  expect(clientKey(ip)).toBe(key)
})
