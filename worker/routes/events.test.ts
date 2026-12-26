import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { loadOccurrences, SHOWN_EVENTS } from '../events.ts'
import { call, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

type Event = Record<string, unknown>
type Occurrence = { eventId: string; date: string; title: string; time: string | null; repeats: boolean; memberIds: string[] }

const lesson = (by: TestMember, change: Event = {}) => ({
  title: 'Nuoto', date: '2027-01-11', time: '17:00', repeat: 'weekly', repeatUntil: null, memberIds: [by.memberId], ...change,
})
const post = (by: TestMember, body: unknown) => by.call('/events', { method: 'POST', body })
const create = async (by: TestMember, change: Event = {}) => {
  const res = await post(by, lesson(by, change))
  expect(res.status).toBe(201)
  return (await res.json<{ id: string }>()).id
}
const list = async (by: TestMember, from: string, to: string) =>
  (await (await by.call(`/events?from=${from}&to=${to}`)).json<{ occurrences: Occurrence[] }>()).occurrences
const days = async (by: TestMember, from: string, to: string) => (await list(by, from, to)).map(({ date, title }) => `${date} ${title}`)
const expectError = async (res: Response, status: number, error: string) => {
  expect(await res.json()).toEqual({ error })
  expect(res.status).toBe(status)
}
const stored = (familyId: string) =>
  env.DB.prepare(
    `SELECT (SELECT count(*) FROM events WHERE family_id = ?1) AS events,
            (SELECT count(*) FROM event_members WHERE family_id = ?1) AS members,
            (SELECT count(*) FROM event_exceptions WHERE family_id = ?1) AS exceptions`,
  )
    .bind(familyId)
    .first()

describe('creating and listing', () => {
  it('lists every occurrence of the days asked for, all-day events first, then by time', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const swimming = await create(ours)
    await create(ours, { title: ' Cena   dai nonni ', time: '09:30', repeat: null, memberIds: [luca.memberId, ours.memberId, ours.memberId] })
    await create(ours, { title: 'Compleanno', date: '1950-01-11', time: null, repeat: 'yearly' })

    const occurrences = await list(luca, '2027-01-11', '2027-01-18')
    expect(occurrences.map(({ date, time, title }) => [date, time, title])).toEqual([
      ['2027-01-11', null, 'Compleanno'],
      ['2027-01-11', '09:30', 'Cena dai nonni'],
      ['2027-01-11', '17:00', 'Nuoto'],
      ['2027-01-18', '17:00', 'Nuoto'],
    ])
    expect(occurrences[1]!.memberIds.toSorted()).toEqual([luca.memberId, ours.memberId].toSorted())
    expect(occurrences[2]).toEqual({
      eventId: swimming, date: '2027-01-11', title: 'Nuoto', time: '17:00', repeats: true, memberIds: [ours.memberId],
    })
  })

  it('gives the occurrences of one day to other modules', async () => {
    const { ours } = await createTwoFamilies()
    await create(ours)
    expect(await loadOccurrences(env.DB, ours.familyId, '2027-01-18', '2027-01-18')).toMatchObject([{ title: 'Nuoto', date: '2027-01-18' }])
    expect(await loadOccurrences(env.DB, ours.familyId, '2027-01-19', '2027-01-19')).toEqual([])
  })

  it('stops a series after its last day', async () => {
    const { ours } = await createTwoFamilies()
    await create(ours, { repeatUntil: '2027-01-18' })
    expect(await days(ours, '2027-01-01', '2027-02-28')).toEqual(['2027-01-11 Nuoto', '2027-01-18 Nuoto'])
  })

  it('does not read the events of other days', async () => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT e.id FROM ${SHOWN_EVENTS} e`)
      .bind('f', '2027-01-01', '2027-01-31')
      .all<{ detail: string }>()
    const reads = results.map(({ detail }) => detail).filter((detail) => /SEARCH|SCAN events/.test(detail))
    expect(reads).toEqual([
      expect.stringMatching(/events_date \(family_id=\? AND date>\? AND date<\?\)/),
      expect.stringMatching(/events_series \(family_id=\? AND repeat_until=\?/),
      expect.stringMatching(/events_series \(family_id=\? AND repeat_until>\?/),
    ])
  })

  it.each([
    ['title', { title: '  ' }, 'invalid_title'],
    ['title', { title: 'a'.repeat(101) }, 'invalid_title'],
    ['title', { title: 7 }, 'invalid_title'],
    ['date', { date: '2027-02-30' }, 'invalid_date'],
    ['date', { date: '0002-01-01' }, 'invalid_date'],
    ['date', { date: undefined }, 'invalid_date'],
    ['time', { time: '9:30' }, 'invalid_time'],
    ['time', { time: '24:00' }, 'invalid_time'],
    ['time', { time: '' }, 'invalid_time'],
    ['time', { time: undefined }, 'invalid_time'],
    ['repeat', { repeat: 'hourly' }, 'invalid_repeat'],
    ['repeat', { repeat: null, repeatUntil: '2027-02-01' }, 'invalid_repeat'],
    ['repeat', { repeatUntil: '2027-01-10' }, 'invalid_repeat_end'],
    ['repeat', { repeatUntil: '2027-02-30' }, 'invalid_repeat_end'],
    ['people', { memberIds: [] }, 'no_members'],
    ['people', { memberIds: 'm1' }, 'no_members'],
    ['people', { memberIds: [1] }, 'no_members'],
  ])('refuses a wrong %s: %o', async (_, change, error) => {
    const { ours } = await createTwoFamilies()
    await expectError(await post(ours, lesson(ours, change)), 400, error)
    expect(await stored(ours.familyId)).toEqual({ events: 0, members: 0, exceptions: 0 })
  })

  it('turns control characters of a title into spaces', async () => {
    const { ours } = await createTwoFamilies()
    await create(ours, { title: 'Cena\r\nEND:VEVENT\u0000' })
    expect(await days(ours, '2027-01-11', '2027-01-11')).toEqual(['2027-01-11 Cena END:VEVENT'])
  })

  it('refuses a removed member and saves nothing', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    await ours.call(`/members/${luca.memberId}`, { method: 'DELETE' })
    await expectError(await post(ours, lesson(ours, { memberIds: [ours.memberId, luca.memberId] })), 404, 'member_not_found')
    expect(await stored(ours.familyId)).toEqual({ events: 0, members: 0, exceptions: 0 })
  })

  it.each(['', '?from=2027-01-01', '?from=2027-01-02&to=2027-01-01', '?from=2027-01-01&to=2027-02-30', '?from=2027-01-01&to=2028-01-01'])(
    'refuses the range %j',
    async (query) => {
      const { ours } = await createTwoFamilies()
      await expectError(await ours.call(`/events${query}`), 400, 'invalid_range')
    },
  )

  it('needs a session', async () => {
    await expectError(await call('/events?from=2027-01-01&to=2027-01-02'), 401, 'signed_out')
  })
})

describe('one occurrence', () => {
  const at = (id: string, date: string) => `/events/${id}/occurrences/${date}`

  it('is read with the series it belongs to', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours, { repeatUntil: '2027-03-01' })
    expect(await (await ours.call(at(id, '2027-01-18'))).json()).toEqual({ id, ...lesson(ours, { repeatUntil: '2027-03-01' }) })
  })

  it.each(['2027-01-12', '2027-01-04', '2027-02-30', '2200-01-06', 'oggi'])('does not exist on %s', async (date) => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    const body = lesson(ours)
    await expectError(await ours.call(at(id, date)), 404, 'event_not_found')
    await expectError(await ours.call(at(id, date), { method: 'DELETE' }), 404, 'event_not_found')
    await expectError(await ours.call(at(id, date), { method: 'PUT', body }), 404, 'event_not_found')
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('is cancelled alone, once', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    expect((await ours.call(at(id, '2027-01-18'), { method: 'DELETE' })).status).toBe(204)
    expect(await days(ours, '2027-01-11', '2027-01-25')).toEqual(['2027-01-11 Nuoto', '2027-01-25 Nuoto'])
    await expectError(await ours.call(at(id, '2027-01-18'), { method: 'DELETE' }), 404, 'event_not_found')
  })

  it('is changed alone: the day is cancelled and a single event takes its place', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    const res = await ours.call(at(id, '2027-01-18'), {
      method: 'PUT',
      body: lesson(ours, { title: 'Nuoto, gara', date: '2027-01-19', time: null }),
    })
    expect(res.status).toBe(200)
    const moved = (await res.json<{ id: string }>()).id
    expect(moved).not.toBe(id)
    expect(await days(ours, '2027-01-11', '2027-01-26')).toEqual(['2027-01-11 Nuoto', '2027-01-19 Nuoto, gara', '2027-01-25 Nuoto'])
    expect(await (await ours.call(at(moved, '2027-01-19'))).json()).toMatchObject({ repeat: null, repeatUntil: null })
  })

  it('is changed only once when two people do it together', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    const change = () => ours.call(at(id, '2027-01-18'), { method: 'PUT', body: lesson(ours, { title: 'Gara' }) })
    const statuses = (await Promise.all([change(), change(), change()])).map(({ status }) => status)
    expect(statuses.toSorted()).toEqual([200, 404, 404])
    expect(await stored(ours.familyId)).toEqual({ events: 2, members: 2, exceptions: 1 })
  })

  it('stays as it is when the change is refused', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const id = await create(ours)
    const body = lesson(ours, { memberIds: [theirs.memberId] })
    await expectError(await ours.call(at(id, '2027-01-18'), { method: 'PUT', body }), 404, 'member_not_found')
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('of an event that does not repeat is the event itself', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours, { repeat: null })
    expect((await ours.call(at(id, '2027-01-11'))).status).toBe(200)
    await expectError(await ours.call(at(id, '2027-01-11'), { method: 'DELETE' }), 404, 'event_not_found')
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })
})

describe('the whole event', () => {
  const cancel = (by: TestMember, id: string, date: string) => by.call(`/events/${id}/occurrences/${date}`, { method: 'DELETE' })
  const put = (by: TestMember, id: string, change: Event) => by.call(`/events/${id}`, { method: 'PUT', body: lesson(by, change) })

  it('is changed with its people, and keeps the cancelled days', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const id = await create(ours)
    await cancel(ours, id, '2027-01-11')
    expect((await put(ours, id, { title: 'Corsa', time: null, memberIds: [luca.memberId] })).status).toBe(204)
    expect(await list(ours, '2027-01-11', '2027-01-18')).toEqual([
      { eventId: id, date: '2027-01-18', title: 'Corsa', time: null, repeats: true, memberIds: [luca.memberId] },
    ])
  })

  it.each([
    ['later', '2027-01-13', ['2027-01-13', '2027-01-27']],
    ['earlier', '2027-01-08', ['2027-01-08', '2027-01-22']],
    ['by a whole week', '2027-01-18', ['2027-01-18']],
  ])('takes the cancelled days along when a weekly one is moved %s', async (_, date, expected) => {
    const { ours, theirs } = await createTwoFamilies()
    const [id, other] = [await create(ours), await create(theirs)]
    await cancel(ours, id, '2027-01-18')
    await cancel(theirs, other, '2027-01-18')
    expect((await put(ours, id, { date })).status).toBe(204)
    expect(await days(ours, '2027-01-01', '2027-01-28')).toEqual(expected.map((day) => `${day} Nuoto`))
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 1 })
    expect(await days(theirs, '2027-01-11', '2027-01-25')).toEqual(['2027-01-11 Nuoto', '2027-01-25 Nuoto'])
  })

  // Each cancelled day lands on the place of another one.
  it.each([
    ['2027-01-12', ['2027-01-12', '2027-01-16']],
    ['2027-01-10', ['2027-01-10', '2027-01-14', '2027-01-15', '2027-01-16']],
  ])('takes cancelled days in a row along when a daily one is moved to %s', async (date, expected) => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours, { repeat: 'daily' })
    for (const day of ['2027-01-12', '2027-01-13', '2027-01-14']) await cancel(ours, id, day)
    expect((await put(ours, id, { date, repeat: 'daily' })).status).toBe(204)
    expect(await days(ours, '2027-01-01', '2027-01-16')).toEqual(expected.map((day) => `${day} Nuoto`))
  })

  it.each([
    ['a monthly one is moved', 'monthly', { date: '2027-01-12', repeat: 'monthly' }, ['2027-01-12', '2027-02-12']],
    ['a yearly one is moved', 'yearly', { date: '2027-01-12', repeat: 'yearly' }, ['2027-01-12']],
    ['the rhythm changes', 'weekly', { repeat: 'monthly' }, ['2027-01-11', '2027-02-11']],
    ['it stops repeating', 'weekly', { repeat: null }, ['2027-01-11']],
  ])('forgets the cancelled days when %s', async (_, repeat, change, expected) => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours, { repeat })
    await cancel(ours, id, '2027-01-11')
    expect((await put(ours, id, change)).status).toBe(204)
    expect(await days(ours, '2027-01-01', '2027-02-28')).toEqual(expected.map((day) => `${day} Nuoto`))
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('keeps the cancelled days of a monthly one that is not moved', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours, { repeat: 'monthly' })
    await cancel(ours, id, '2027-01-11')
    await put(ours, id, { title: 'Affitto', repeat: 'monthly', repeatUntil: '2027-03-11' })
    expect(await days(ours, '2027-01-01', '2027-02-28')).toEqual(['2027-02-11 Affitto'])
  })

  it('stays as it is when the change is refused', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const id = await create(ours)
    await cancel(ours, id, '2027-01-18')
    const res = await put(ours, id, { title: 'Corsa', repeat: null, memberIds: [ours.memberId, theirs.memberId] })
    await expectError(res, 404, 'member_not_found')
    await expectError(await put(ours, id, { date: '2027-01-12', memberIds: [theirs.memberId] }), 404, 'member_not_found')
    await expectError(await put(ours, id, { title: '' }), 400, 'invalid_title')
    expect(await days(ours, '2027-01-11', '2027-01-25')).toEqual(['2027-01-11 Nuoto', '2027-01-25 Nuoto'])
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 1 })
  })

  it('is deleted with everything it has', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    await cancel(ours, id, '2027-01-18')
    expect((await ours.call(`/events/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await stored(ours.familyId)).toEqual({ events: 0, members: 0, exceptions: 0 })
    await expectError(await ours.call(`/events/${id}`, { method: 'DELETE' }), 404, 'event_not_found')
    await expectError(await put(ours, id, {}), 404, 'event_not_found')
  })
})

it('cannot touch another family', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const id = await create(theirs)
  const body = lesson(ours)
  const occurrence = `/events/${id}/occurrences/2027-01-18`

  expect(await list(ours, '2027-01-01', '2027-01-31')).toEqual([])
  for (const [path, init] of [
    [`/events/${id}`, { method: 'PUT', body }],
    [`/events/${id}`, { method: 'DELETE' }],
    [occurrence, {}],
    [occurrence, { method: 'PUT', body }],
    [occurrence, { method: 'DELETE' }],
  ] as const) {
    await expectError(await ours.call(path, init), 404, 'event_not_found')
  }
  // Neither their members on our events nor our events in their family.
  await expectError(await post(ours, { ...body, memberIds: [theirs.memberId] }), 404, 'member_not_found')
  await create(ours, { familyId: theirs.familyId })

  expect(await days(theirs, '2027-01-11', '2027-01-18')).toEqual(['2027-01-11 Nuoto', '2027-01-18 Nuoto'])
  expect(await stored(theirs.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
})
