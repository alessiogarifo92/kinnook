import { env } from 'cloudflare:workers'
import { expect, it, vi } from 'vitest'
import { askCode, expireCodes, wrong } from '../test/codes.ts'
import { call, createMember } from '../test/families.ts'

vi.hoisted(() => vi.resetModules())
vi.mock('../mail.ts', async (original) => ({ ...(await original<typeof import('../mail.ts')>()), sendMail: vi.fn(async () => {}) }))

let n = 0
const newEmail = () => `creator${++n}@example.com`
const recover = (body: object, headers?: Record<string, string>) => call('/recovery/email', { method: 'POST', body, headers })
const cookieOf = (res: Response) => res.headers.get('Set-Cookie')!.split(';')[0]!
const status = async (cookie: string) => (await call('/me', { headers: { Cookie: cookie } })).status

async function createWithEmail(email: string, familyName: string) {
  const code = await askCode(email, 'create')
  const res = await call('/families', { method: 'POST', body: { email, code, familyName, memberName: 'Marta' } })
  const { family, member } = await res.json<{ family: { id: string }; member: { id: string } }>()
  return { familyId: family.id, memberId: member.id, cookie: cookieOf(res) }
}

it('signs the creator in on a new phone, and leaves the others connected', async () => {
  const email = newEmail()
  const marta = await createWithEmail(email, 'Rossi')
  const code = await askCode(email, 'recover')
  const res = await recover({ email, code })
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ me: { family: { id: marta.familyId }, member: { id: marta.memberId, name: 'Marta' } } })
  expect(await status(cookieOf(res))).toBe(200)
  expect(await status(marta.cookie)).toBe(200)

  const again = await recover({ email, code })
  expect(again.status).toBe(403)
  expect(await again.json()).toEqual({ error: 'wrong_code' })
})

it('disconnects the other phones when asked', async () => {
  const email = newEmail()
  const marta = await createWithEmail(email, 'Rossi')
  const luca = await createMember(marta.familyId, 'Luca')
  const res = await recover({ email, code: await askCode(email, 'recover'), logOutOthers: true })
  expect(await status(cookieOf(res))).toBe(200)
  expect(await status(marta.cookie)).toBe(401)
  expect(await status(luca.cookie)).toBe(200)
})

it('asks which family, and goes on with the same code', async () => {
  const email = newEmail()
  const first = await createWithEmail(email, 'Rossi')
  const second = await createWithEmail(email, 'Bianchi')
  const theirs = await createWithEmail(newEmail(), 'Verdi')
  const code = await askCode(email, 'recover')
  const asked = await recover({ email, code })
  expect(await asked.json()).toEqual({ families: [{ id: second.familyId, name: 'Bianchi' }, { id: first.familyId, name: 'Rossi' }] })
  expect(asked.headers.get('Set-Cookie')).toBeNull()

  for (const familyId of [theirs.familyId, 'unknown', { a: 1 }]) {
    const refused = await recover({ email, code, familyId })
    expect(refused.status).toBe(404)
    expect(refused.headers.get('Set-Cookie')).toBeNull()
  }
  const chosen = await recover({ email, code, familyId: first.familyId })
  expect(await chosen.json()).toMatchObject({ me: { family: { id: first.familyId } } })
})

it('tells only who has the code that an email has no family', async () => {
  const [known, unknown] = [newEmail(), newEmail()]
  await createWithEmail(known, 'Rossi')
  const answers = []
  for (const email of [known, unknown]) {
    const asked = await call('/codes', { method: 'POST', body: { email, purpose: 'recover' } })
    const refused = await recover({ email, code: wrong(await askCode(email, 'recover')) })
    answers.push([asked.status, await asked.text(), refused.status, await refused.text()])
  }
  expect(answers[0]).toEqual(answers[1])

  const code = await askCode(unknown, 'recover')
  const res = await recover({ email: unknown, code })
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'no_family' })
  expect((await recover({ email: unknown, code })).status).toBe(403)
})

it('refuses wrong and expired codes, and those asked to create a family', async () => {
  const email = newEmail()
  await createWithEmail(email, 'Rossi')
  const forCreating = await askCode(email, 'create')
  expect((await recover({ email, code: forCreating })).status).toBe(403)
  const code = await askCode(email, 'recover')
  for (const expected of [403, 403, 403, 403, 403]) expect((await recover({ email, code: wrong(code) })).status).toBe(expected)
  expect((await recover({ email, code })).status).toBe(403)
})

it('refuses an expired code', async () => {
  const email = newEmail()
  await createWithEmail(email, 'Rossi')
  const code = await askCode(email, 'recover')
  await expireCodes()
  expect((await recover({ email, code })).status).toBe(403)
})

it('does not let back in a creator that was removed, not even once they are back in the family', async () => {
  const email = newEmail()
  const marta = await createWithEmail(email, 'Rossi')
  const kept = await createWithEmail(newEmail(), 'Bianchi')
  const code = await askCode(email, 'recover')
  const luca = await createMember(marta.familyId, 'Luca')
  expect((await luca.call(`/members/${marta.memberId}`, { method: 'DELETE' })).status).toBe(204)
  const count = (familyId: string) =>
    env.DB.prepare('SELECT count(*) AS n FROM recovery_emails WHERE family_id = ?').bind(familyId).first('n')
  expect(await count(marta.familyId)).toBe(0)
  expect(await count(kept.familyId)).toBe(1)
  // The code sent before the removal is worth nothing either.
  expect((await recover({ email, code })).status).toBe(404)
})

it('replaces the session of a phone that was in another family', async () => {
  const email = newEmail()
  const marta = await createWithEmail(email, 'Rossi')
  const other = await createWithEmail(newEmail(), 'Bianchi')
  const res = await recover({ email, code: await askCode(email, 'recover') }, { Cookie: other.cookie })
  expect(await res.json()).toMatchObject({ me: { family: { id: marta.familyId } } })
  expect(await status(other.cookie)).toBe(401)
})
