import { env } from 'cloudflare:workers'
import { expect, it, vi } from 'vitest'
import app from '../index.ts'
import { hashToken } from '../lib/tokens.ts'
import { askCode, expireCodes, wrong } from '../test/codes.ts'
import { call, ORIGIN } from '../test/families.ts'

vi.hoisted(() => vi.resetModules())
vi.mock('../mail.ts', async (original) => ({ ...(await original<typeof import('../mail.ts')>()), sendMail: vi.fn(async () => {}) }))

let n = 0
/** Each test has its own address, which can get three codes. */
const newEmail = () => `person${++n}@example.com`
const names = { familyName: ' Famiglia  Rossi ', memberName: 'Marta' }
const countFamilies = () => env.DB.prepare('SELECT count(*) AS n FROM families').first<number>('n')
const create = (body: object, headers?: Record<string, string>) => call('/families', { method: 'POST', body: { ...names, ...body }, headers })

async function expectRefusal(res: Response, status: number, error: string) {
  expect(res.status).toBe(status)
  expect(await res.json()).toEqual({ error })
  expect(res.headers.get('Set-Cookie')).toBeNull()
}

it('creates the family with its first member and signs the device in', async () => {
  const email = newEmail()
  const res = await create({ email: email.toUpperCase(), code: await askCode(email, 'create') })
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

  // Only the hash of the token and of the address are stored.
  const { token_hash } = (await env.DB.prepare('SELECT token_hash FROM sessions WHERE family_id = ?')
    .bind(me.family.id)
    .first<{ token_hash: string }>())!
  expect(token_hash).toBe(await hashToken(cookie.replace('session=', '')))
  const stored = await env.DB.prepare('SELECT * FROM recovery_emails WHERE family_id = ?').bind(me.family.id).first()
  expect(stored).toEqual({ family_id: me.family.id, member_id: me.member.id, email_hash: expect.stringMatching(/^[0-9a-f]{64}$/) })
  expect(stored!.email_hash).not.toBe(await hashToken(email))
})

it.each([
  ['a blank family name', { familyName: '  ' }, 'invalid_name'],
  ['a missing member name', { memberName: undefined }, 'invalid_name'],
  ['a name over 40 characters', { memberName: 'a'.repeat(41) }, 'invalid_name'],
  ['no email', { email: undefined }, 'invalid_email'],
  ['no code', { code: undefined }, 'invalid_code'],
  ['a code that is not text', { code: 123456 }, 'invalid_code'],
  ['a short code', { code: '12345' }, 'invalid_code'],
])('refuses %s, and the code stays good', async (_, change, error) => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  const before = await countFamilies()
  await expectRefusal(await create({ email, code, ...change }), 400, error)
  expect(await countFamilies()).toBe(before)
  expect((await create({ email, code })).status).toBe(201)
})

it('refuses a wrong code five times, then also the right one', async () => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  const before = await countFamilies()
  for (let i = 0; i < 4; i++) await expectRefusal(await create({ email, code: wrong(code) }), 403, 'wrong_code')
  await expectRefusal(await create({ email, code: wrong(code) }), 403, 'wrong_code')
  await expectRefusal(await create({ email, code }), 403, 'wrong_code')
  expect(await countFamilies()).toBe(before)
  // A new code starts over.
  expect((await create({ email, code: await askCode(email, 'create') })).status).toBe(201)
})

it('counts wrong codes sent together', async () => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  const answers = await Promise.all(Array.from({ length: 8 }, () => create({ email, code: wrong(code) })))
  expect(answers.map(({ status }) => status)).toEqual(Array(8).fill(403))
  await expectRefusal(await create({ email, code }), 403, 'wrong_code')
})

it('accepts the right code at the fifth try', async () => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  for (let i = 0; i < 4; i++) await create({ email, code: wrong(code) })
  expect((await create({ email, code: code.replace(' ', '') })).status).toBe(201)
})

it('refuses an expired code', async () => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  await expireCodes()
  await expectRefusal(await create({ email, code }), 403, 'wrong_code')
})

it('uses a code once, also when it is sent twice together', async () => {
  const email = newEmail()
  const code = await askCode(email, 'create')
  const before = (await countFamilies())!
  const statuses = (await Promise.all([create({ email, code }), create({ email, code })])).map(({ status }) => status)
  expect(statuses.sort()).toEqual([201, 403])
  await expectRefusal(await create({ email, code }), 403, 'wrong_code')
  expect(await countFamilies()).toBe(before + 1)
})

it('only takes the latest code, of the same email, asked for the same thing', async () => {
  const [email, other] = [newEmail(), newEmail()]
  const first = await askCode(email, 'create')
  const second = await askCode(email, 'create')
  if (first !== second) await expectRefusal(await create({ email, code: first }), 403, 'wrong_code')
  await expectRefusal(await create({ email: other, code: second }), 403, 'wrong_code')
  const recovery = await askCode(other, 'recover')
  await expectRefusal(await create({ email: other, code: recovery }), 403, 'wrong_code')
  expect((await create({ email, code: second })).status).toBe(201)
})

it('stops a client that guesses the codes of many emails', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.10' }
  const email = newEmail()
  const code = await askCode(email, 'create')
  for (let i = 0; i < 20; i++) expect((await create({ email: `guess${i}@example.com`, code: '000000' }, headers)).status).toBe(403)
  await expectRefusal(await create({ email, code }, headers), 429, 'too_many_attempts')
  expect((await create({ email, code })).status).toBe(201)
})

it.each(['not json', '[]', 'null', '"text"'])('refuses the body %s', async (raw) => {
  const res = await app.request(`${ORIGIN}/api/families`, { method: 'POST', headers: { Origin: ORIGIN }, body: raw }, env)
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: 'invalid_body' })
})
