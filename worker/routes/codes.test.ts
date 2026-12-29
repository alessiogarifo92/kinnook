import { env } from 'cloudflare:workers'
import { beforeEach, expect, it, vi } from 'vitest'
import app from '../index.ts'
import { MailError, sendMail } from '../mail.ts'
import { askCode, codeSentTo } from '../test/codes.ts'
import { call, ORIGIN } from '../test/families.ts'

vi.hoisted(() => vi.resetModules())
vi.mock('../mail.ts', async (original) => ({ ...(await original<typeof import('../mail.ts')>()), sendMail: vi.fn(async () => {}) }))

const EMAIL = 'marta@example.com'
const ask = (body: object, headers?: Record<string, string>) => call('/codes', { method: 'POST', body, headers })
const rows = (table: string) => env.DB.prepare(`SELECT * FROM ${table}`).all().then(({ results }) => results)

beforeEach(async () => {
  vi.mocked(sendMail).mockClear()
  await env.DB.batch(['rate_limits', 'email_codes'].map((table) => env.DB.prepare(`DELETE FROM ${table}`)))
})

it('sends a code of six digits and stores neither it nor the address', async () => {
  const res = await ask({ email: ' Marta@Example.com ', purpose: 'create' })
  expect(res.status).toBe(204)
  expect(res.headers.get('Set-Cookie')).toBeNull()
  const code = codeSentTo(EMAIL)
  const [, mail] = vi.mocked(sendMail).mock.calls[0]!
  expect(mail.subject).toBe(`${code} è il tuo codice per Kinnook`)
  expect(mail.text).toContain('per creare la tua famiglia')

  const stored = JSON.stringify([await rows('email_codes'), await rows('rate_limits')]).toLowerCase()
  for (const secret of ['marta', 'example', code, code.replace(' ', '')]) expect(stored).not.toContain(secret)
})

it('says in the email what the code is for', async () => {
  await askCode(EMAIL, 'recover')
  expect(vi.mocked(sendMail).mock.calls[0]![1].text).toContain('per rientrare nella tua famiglia')
})

it.each([undefined, '', 'marta', 'marta@', '@example.com', 'marta@example', 'a b@example.com', 'a@b.it,c@d.it', 'a@b.it\r\nRCPT TO:<c@d.it>',
  'a@@b.it', 'è@example.com', `${'a'.repeat(250)}@b.it`, { a: 1 }])('refuses the email %j', async (email) => {
  const res = await ask({ email, purpose: 'create' })
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: 'invalid_email' })
  expect(sendMail).not.toHaveBeenCalled()
  expect(await rows('rate_limits')).toEqual([])
})

it.each([undefined, 'other', 1])('refuses the purpose %j', async (purpose) => {
  const res = await ask({ email: EMAIL, purpose })
  expect(res.status).toBe(400)
  expect(sendMail).not.toHaveBeenCalled()
})

it('sends three codes an hour to one email, whoever asks and for whatever', async () => {
  for (const purpose of ['create', 'recover', 'create']) expect((await ask({ email: EMAIL, purpose })).status).toBe(204)
  const before = [await rows('rate_limits'), await rows('email_codes')]
  const res = await ask({ email: 'MARTA@example.com', purpose: 'recover' })
  expect(res.status).toBe(429)
  expect(await res.json()).toEqual({ error: 'too_many_codes' })
  expect([await rows('rate_limits'), await rows('email_codes')]).toEqual(before)
  expect(sendMail).toHaveBeenCalledTimes(3)
  expect((await ask({ email: 'luca@example.com', purpose: 'create' })).status).toBe(204)
})

it('sends ten codes in a quarter of an hour for one client', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.40' }
  for (let i = 0; i < 10; i++) expect((await ask({ email: `m${i}@example.com`, purpose: 'create' }, headers)).status).toBe(204)
  const res = await ask({ email: EMAIL, purpose: 'create' }, headers)
  expect(res.status).toBe(429)
  expect(await res.json()).toEqual({ error: 'too_many_attempts' })
  expect(sendMail).toHaveBeenCalledTimes(10)
})

it.each([
  ['create', 70, 'recover'],
  ['recover', 30, 'create'],
])('sends a hundred codes a day, those to %s at most %i', async (purpose, max, other) => {
  await ask({ email: EMAIL, purpose })
  await env.DB.prepare('UPDATE rate_limits SET attempts = ?').bind(max - 1).run()
  expect((await ask({ email: 'luca@example.com', purpose })).status).toBe(204)
  const before = [await rows('rate_limits'), await rows('email_codes')]
  const res = await ask({ email: 'anna@example.com', purpose })
  expect(res.status).toBe(429)
  expect(await res.json()).toEqual({ error: 'too_many_emails' })
  expect([await rows('rate_limits'), await rows('email_codes')]).toEqual(before)
  expect(sendMail).toHaveBeenCalledTimes(2)
  expect((await ask({ email: 'anna@example.com', purpose: other })).status).toBe(204)
})

/** As if the windows shorter than a day had ended. */
const later = () => env.DB.prepare("DELETE FROM rate_limits WHERE window_ends_at < ?").bind(new Date(Date.now() + 2 * 3_600_000).toISOString()).run()

it('sends ten codes a day to one mailbox, with whatever address it is written', async () => {
  const addresses = ['marta.rossi@gmail.com', 'martarossi+1@gmail.com', 'MartaRossi@googlemail.com']
  for (let i = 0; i < 10; i++) {
    expect((await ask({ email: addresses[i % 3], purpose: 'create' })).status).toBe(204)
    if (i % 3 === 2) await later()
  }
  await later()
  const res = await ask({ email: addresses[0], purpose: 'create' })
  expect(await res.json()).toEqual({ error: 'too_many_emails' })
  // Elsewhere a dot makes another mailbox.
  for (const email of ['marta.rossi@example.com', 'martarossi@example.com']) for (let i = 0; i < 2; i++) expect((await ask({ email, purpose: 'create' })).status).toBe(204)
})

it('sends twenty codes a day for one client', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.41' }
  for (let i = 0; i < 20; i++) {
    expect((await ask({ email: `d${i}@example.com`, purpose: 'create' }, headers)).status).toBe(204)
    if (i === 9 || i === 19) await later()
  }
  expect(await (await ask({ email: EMAIL, purpose: 'create' }, headers)).json()).toEqual({ error: 'too_many_emails' })
})

it('keeps the code before when a new one does not leave', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await ask({ email: EMAIL, purpose: 'create' })
  const before = await rows('email_codes')
  vi.mocked(sendMail).mockRejectedValueOnce(new MailError('login', 535))
  expect((await ask({ email: EMAIL, purpose: 'create' })).status).toBe(502)
  expect(await rows('email_codes')).toEqual(before)
})

it('counts nothing while there is no account to send from', async () => {
  const init = { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ email: EMAIL, purpose: 'create' }) }
  const res = await app.request(`${ORIGIN}/api/codes`, init, { ...env, GMAIL_APP_PASSWORD: '' })
  expect(await res.json()).toEqual({ error: 'email_disabled' })
  expect(await rows('rate_limits')).toEqual([])
})

it.each([
  [new MailError('message', 550), 502, 'email_failed'],
  [new MailError('connect'), 502, 'email_failed'],
  [new MailError('config'), 503, 'email_disabled'],
])('says that %s', async (error, status, code) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(sendMail).mockRejectedValueOnce(error)
  const res = await ask({ email: EMAIL, purpose: 'create' })
  expect(res.status).toBe(status)
  expect(await res.json()).toEqual({ error: code })
  expect(log.mock.calls.join()).not.toContain('@')
})

it.each([undefined, '', 'only-23-characters-long'])('is off when the secret of the Worker is %o', async (EMAIL_HASH_SECRET) => {
  const bodies = {
    '/codes': { email: EMAIL, purpose: 'create' },
    '/families': { email: EMAIL, code: '123456', familyName: 'Rossi', memberName: 'Marta' },
    '/recovery/email': { email: EMAIL, code: '123456' },
  }
  for (const [path, body] of Object.entries(bodies)) {
    const init = { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify(body) }
    const res = await app.request(`${ORIGIN}/api${path}`, init, { ...env, EMAIL_HASH_SECRET })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'email_disabled' })
  }
  expect(sendMail).not.toHaveBeenCalled()
})
