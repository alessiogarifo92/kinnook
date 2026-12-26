import { env } from 'cloudflare:workers'
import { afterEach, expect, it, vi } from 'vitest'
import { hashToken, newToken } from '../lib/tokens.ts'
import { call, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const newLink = async (by: TestMember) => (await (await by.call('/calendar-link', { method: 'POST' })).json<{ token: string }>()).token
const feed = (token: string) => call(`/ics/${token}`, { headers: { Origin: '' } })
const create = async (by: TestMember, change: Record<string, unknown> = {}) => {
  const body = { title: 'Nuoto', date: '2027-01-11', time: '17:00', repeat: 'weekly', repeatUntil: null, memberIds: [by.memberId], ...change }
  const id = crypto.randomUUID()
  await by.call('/events', { method: 'POST', body: { id, ...body } })
  return id
}

it('serves the events of the family to who has the link, without a session', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  const id = await create(ours, { memberIds: [luca.memberId, ours.memberId] })
  await create(theirs, { title: 'Segreto' })
  await ours.call(`/events/${id}/occurrences/2027-01-18`, { method: 'DELETE' })

  const token = await newLink(luca)
  const res = await feed(token)
  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8')
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const text = await res.text()
  for (const line of [
    'X-WR-CALNAME:Kinnook Rossi',
    'TZID:Europe/Rome',
    `UID:${id}@kinnook`,
    'DTSTART;TZID=Europe/Rome:20270111T170000',
    'RRULE:FREQ=WEEKLY',
    'EXDATE;TZID=Europe/Rome:20270118T170000',
    'DESCRIPTION:Marta\\, Luca',
  ]) {
    expect(text.split('\r\n')).toContain(line)
  }
  expect(text).not.toContain('Segreto')
  // The calendar app recognizes the event at its next visit, and nothing in the file gives the link away.
  expect(await (await feed(token)).text()).toContain(`UID:${id}@kinnook`)
  expect(text).not.toContain(token)
})

it('leaves out what ended more than a year ago', async () => {
  const { ours } = await createTwoFamilies()
  const token = await newLink(ours)
  const once = { repeat: null, time: null }
  await create(ours, { ...once, title: 'Vecchio', date: '2026-01-10' })
  await create(ours, { ...once, title: 'Un anno fa', date: '2026-01-11' })
  await create(ours, { title: 'Corso finito', date: '2020-01-06', repeatUntil: '2026-01-10' })
  await create(ours, { title: 'Corso appena finito', date: '2020-01-06', repeatUntil: '2026-01-11' })
  await create(ours, { title: 'Compleanno', date: '1950-05-02', repeat: 'yearly' })
  await create(ours, { ...once, title: 'Lontano', date: '2199-12-31' })

  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-11T12:00:00Z') })
  const text = await (await feed(token)).text()
  expect(Array.from(text.matchAll(/^SUMMARY:(.*)\r$/gm), ([, title]) => title)).toEqual([
    'Compleanno', 'Corso appena finito', 'Un anno fa', 'Lontano',
  ])
})

it('stores only the hash of the token and tells only whether there is a link', async () => {
  const { ours } = await createTwoFamilies()
  expect(await (await ours.call('/calendar-link')).json()).toEqual({ active: false })
  const res = await ours.call('/calendar-link', { method: 'POST' })
  expect(res.status).toBe(201)
  const { token } = await res.json<{ token: string }>()
  expect(token).toMatch(/^[\w-]{43}$/)
  expect(await env.DB.prepare('SELECT ics_token_hash FROM members WHERE id = ?').bind(ours.memberId).first('ics_token_hash')).toBe(
    await hashToken(token),
  )
  expect(await (await ours.call('/calendar-link')).json()).toEqual({ active: true })
})

it('a new link replaces only the old one of the same member', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  const [first, his, other] = [await newLink(ours), await newLink(luca), await newLink(theirs)]
  const second = await newLink(ours)
  const status = async (token: string) => (await feed(token)).status
  expect([await status(first), await status(second), await status(his), await status(other)]).toEqual([404, 200, 200, 200])
})

it('stops with the removal of its member', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  const token = await newLink(luca)
  await ours.call(`/members/${luca.memberId}`, { method: 'DELETE' })
  expect((await feed(token)).status).toBe(404)
  // Even if the hash were still there.
  await env.DB.prepare('UPDATE members SET ics_token_hash = ? WHERE id = ?').bind(await hashToken(token), luca.memberId).run()
  expect((await feed(token)).status).toBe(404)
})

it('answers 404 to a wrong token without repeating it', async () => {
  for (const token of [newToken(), 'x', '%00']) {
    const res = await feed(token)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  }
})

it('keeps the token out of logs and errors when something breaks', async () => {
  const { ours } = await createTwoFamilies()
  const token = await newLink(ours)
  await create(ours)
  // A time zone nobody knows makes the feed fail.
  await env.DB.prepare("UPDATE families SET timezone = 'Mars/Base' WHERE id = ?").bind(ours.familyId).run()
  const logged: unknown[] = []
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(...args))
  }
  const res = await feed(token)
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: 'internal_error' })
  expect(logged).toHaveLength(1)
  const text = String((logged[0] as Error).stack)
  expect(text).toContain('Mars/Base')
  expect(text).not.toContain(token)
  expect(text).not.toContain(await hashToken(token))
})

it('needs a session to create a link', async () => {
  for (const method of ['GET', 'POST']) expect((await call('/calendar-link', { method })).status).toBe(401)
})
