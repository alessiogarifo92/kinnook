import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { loadOccurrences, SHOWN_EVENTS } from '../events.ts'
import { call, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

type Event = Record<string, unknown>
type Occurrence = { eventId: string; date: string; title: string; time: string | null; repeats: boolean; memberIds: string[] }

const lesson = (by: TestMember, change: Event = {}) => ({
  title: 'Nuoto', date: '2027-01-11', time: '17:00', repeat: 'weekly', repeatUntil: null, memberIds: [by.memberId], ...change,
})
/** What a form just opened on an event that nobody changed sends. */
const change = (by: TestMember, fields: Event = {}) => ({ ...lesson(by, fields), version: 1, saveId: crypto.randomUUID() })
const post = (by: TestMember, body: object) => by.call('/events', { method: 'POST', body: { id: crypto.randomUUID(), ...body } })
const create = async (by: TestMember, change: Event = {}) => {
  const id = crypto.randomUUID()
  expect((await post(by, { id, ...lesson(by, change) })).status).toBe(204)
  return id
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

  it.each([undefined, 7, '', 'a b', 'a'.repeat(65)])('refuses the id %j', async (id) => {
    const { ours } = await createTwoFamilies()
    await expectError(await post(ours, { ...lesson(ours), id }), 400, 'invalid_event')
    expect(await stored(ours.familyId)).toEqual({ events: 0, members: 0, exceptions: 0 })
  })

  it('adds one event when the same form is sent again, also with a correction', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const id = crypto.randomUUID()
    expect((await post(ours, { ...lesson(ours), id })).status).toBe(204)
    expect(await (await ours.call(`/events/${id}`)).json()).toMatchObject({ version: 1 })
    expect((await post(ours, { ...lesson(ours), id })).status).toBe(204)
    expect(await days(ours, '2027-01-11', '2027-01-18')).toEqual(['2027-01-11 Nuoto', '2027-01-18 Nuoto'])
    expect((await post(ours, { ...lesson(luca, { title: 'Corsa', date: '2027-01-12' }), id })).status).toBe(204)
    expect(await list(ours, '2027-01-11', '2027-01-18')).toMatchObject([{ date: '2027-01-12', title: 'Corsa', memberIds: [luca.memberId] }])
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('adds one event when the same form arrives more times together', async () => {
    const { ours } = await createTwoFamilies()
    const body = { ...lesson(ours), id: crypto.randomUUID() }
    const answers = await Promise.all([post(ours, body), post(ours, body), post(ours, body)])
    expect(answers.map(({ status }) => status)).toEqual([204, 204, 204])
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('does not undo what somebody has made of the event when the form is sent again', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const body = { ...lesson(ours), id: crypto.randomUUID() }
    await post(ours, body)
    expect((await luca.call(`/events/${body.id}`, { method: 'PUT', body: change(luca, { title: 'Corsa' }) })).status).toBe(204)
    await expectError(await post(ours, body), 409, 'event_already_saved')
    expect(await list(ours, '2027-01-11', '2027-01-11')).toMatchObject([{ title: 'Corsa', memberIds: [luca.memberId] }])
  })

  it('stays as it was when the form is sent again with somebody who was removed', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const body = { ...lesson(ours), id: crypto.randomUUID() }
    await post(ours, body)
    await expectError(await post(ours, { ...body, title: 'Corsa', memberIds: [theirs.memberId] }), 404, 'member_not_found')
    expect(await list(ours, '2027-01-11', '2027-01-11')).toMatchObject([{ title: 'Nuoto', memberIds: [ours.memberId] }])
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
    expect(await (await ours.call(at(id, '2027-01-18'))).json()).toEqual({ id, version: 1, ...lesson(ours, { repeatUntil: '2027-03-01' }) })
  })

  it.each(['2027-01-12', '2027-01-04', '2027-02-30', '2200-01-06', 'oggi'])('does not exist on %s', async (date) => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    const body = change(ours)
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
      body: change(ours, { title: 'Nuoto, gara', date: '2027-01-19', time: null }),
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
    const save = () => ours.call(at(id, '2027-01-18'), { method: 'PUT', body: change(ours, { title: 'Gara' }) })
    const statuses = (await Promise.all([save(), save(), save()])).map(({ status }) => status)
    expect(statuses.toSorted()).toEqual([200, 404, 404])
    expect(await stored(ours.familyId)).toEqual({ events: 2, members: 2, exceptions: 1 })
  })

  describe('changed again by the same form, whose answer was lost,', () => {
    const save = (by: TestMember, id: string, body: object) => by.call(at(id, '2027-01-18'), { method: 'PUT', body })

    it('is saved, also with a correction', async () => {
      const { ours } = await createTwoFamilies()
      const luca = await createMember(ours.familyId, 'Luca')
      const id = await create(ours)
      const form = change(ours, { title: 'Gara' })
      const first = await (await save(ours, id, form)).json()
      const again = await save(ours, id, form)
      expect(again.status).toBe(200)
      expect(await again.json()).toEqual(first)
      const corrected = { ...form, title: 'Finale', date: '2027-01-19', memberIds: [luca.memberId] }
      expect((await save(ours, id, corrected)).status).toBe(200)
      expect(await list(ours, '2027-01-18', '2027-01-24')).toMatchObject([
        { date: '2027-01-19', title: 'Finale', repeats: false, memberIds: [luca.memberId] },
      ])
      expect(await stored(ours.familyId)).toEqual({ events: 2, members: 2, exceptions: 1 })
    })

    it('is saved once when the tries arrive together', async () => {
      const { ours } = await createTwoFamilies()
      const id = await create(ours)
      const form = change(ours, { title: 'Gara' })
      const answers = await Promise.all([save(ours, id, form), save(ours, id, form), save(ours, id, form)])
      expect(answers.map(({ status }) => status)).toEqual([200, 200, 200])
      expect(await stored(ours.familyId)).toEqual({ events: 2, members: 2, exceptions: 1 })
    })

    it('is saved also when the series has changed in the meantime', async () => {
      const { ours } = await createTwoFamilies()
      const id = await create(ours)
      const form = change(ours, { title: 'Gara', date: '2027-01-18' })
      await save(ours, id, form)
      expect((await ours.call(`/events/${id}`, { method: 'PUT', body: change(ours, { date: '2027-01-12' }) })).status).toBe(204)
      expect((await save(ours, id, form)).status).toBe(200)
      expect(await days(ours, '2027-01-11', '2027-01-26')).toEqual(['2027-01-12 Nuoto', '2027-01-18 Gara', '2027-01-26 Nuoto'])
    })

    it('does not undo what somebody has made of it', async () => {
      const { ours } = await createTwoFamilies()
      const luca = await createMember(ours.familyId, 'Luca')
      const id = await create(ours)
      const form = change(ours, { title: 'Gara' })
      const one = (await (await save(ours, id, form)).json<{ id: string }>()).id
      const theirs = change(luca, { title: 'Finale', date: '2027-01-18', repeat: null })
      expect((await luca.call(`/events/${one}`, { method: 'PUT', body: theirs })).status).toBe(204)
      await expectError(await save(ours, id, form), 409, 'event_already_saved')
      expect(await days(ours, '2027-01-18', '2027-01-18')).toEqual(['2027-01-18 Finale'])
      await ours.call(`/events/${one}`, { method: 'DELETE' })
      await expectError(await save(ours, id, form), 404, 'event_not_found')
    })
  })

  it('stays as it is when the change is refused', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const id = await create(ours)
    const body = change(ours, { memberIds: [theirs.memberId] })
    await expectError(await ours.call(at(id, '2027-01-18'), { method: 'PUT', body }), 404, 'member_not_found')
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  })

  it('is not changed from a page opened before the series was', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const id = await create(ours)
    expect((await luca.call(`/events/${id}`, { method: 'PUT', body: change(luca, { time: '18:00' }) })).status).toBe(204)
    const save = (fields: Event) => ours.call(at(id, '2027-01-18'), { method: 'PUT', body: { ...change(ours, { title: 'Gara' }), ...fields } })
    await expectError(await save({}), 409, 'event_changed')
    expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
    await expectError(await save({ version: undefined }), 400, 'invalid_version')
    expect((await save({ version: 2 })).status).toBe(200)
  })

  it('does not stop the change of another one', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    for (const day of ['2027-01-18', '2027-01-25']) {
      expect((await ours.call(at(id, day), { method: 'PUT', body: change(ours, { date: day, repeat: null }) })).status).toBe(200)
    }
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
  const put = (by: TestMember, id: string, fields: Event) =>
    by.call(`/events/${id}`, { method: 'PUT', body: { ...change(by), ...fields } })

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

  it('is not overwritten from a page opened before somebody else changed it', async () => {
    const { ours } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const id = await create(ours)
    await cancel(ours, id, '2027-01-18')
    expect((await put(luca, id, { title: 'Corsa' })).status).toBe(204)
    // Neither the event, nor its people, nor its cancelled days, moved or forgotten.
    await expectError(await put(ours, id, { date: '2027-01-12' }), 409, 'event_changed')
    await expectError(await put(ours, id, { repeat: 'monthly' }), 409, 'event_changed')
    expect(await list(ours, '2027-01-11', '2027-01-25')).toMatchObject([
      { date: '2027-01-11', title: 'Corsa', memberIds: [luca.memberId] },
      { date: '2027-01-25', title: 'Corsa', memberIds: [luca.memberId] },
    ])
    expect(await (await ours.call(`/events/${id}`)).json()).toEqual({ id, version: 2, ...lesson(luca, { title: 'Corsa' }) })
  })

  it('is changed again by the same form, whose answer was lost, until somebody else does', async () => {
    const { ours } = await createTwoFamilies()
    const id = await create(ours)
    await cancel(ours, id, '2027-01-18')
    const form = { date: '2027-01-12', version: 1, saveId: crypto.randomUUID() }
    expect((await put(ours, id, form)).status).toBe(204)
    expect((await put(ours, id, { ...form, title: 'Corsa' })).status).toBe(204)
    // The cancelled day has moved once.
    expect(await days(ours, '2027-01-11', '2027-01-26')).toEqual(['2027-01-12 Corsa', '2027-01-26 Corsa'])
    expect((await put(ours, id, { title: 'Tennis', version: 3 })).status).toBe(204)
    await expectError(await put(ours, id, form), 409, 'event_changed')
  })

  it.each([{ version: undefined }, { version: 'x' }, { saveId: undefined }])('is changed only from a known version: %o', async (fields) => {
    const { ours } = await createTwoFamilies()
    await expectError(await put(ours, await create(ours), fields), 400, 'invalid_version')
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
  const body = change(ours)
  const occurrence = `/events/${id}/occurrences/2027-01-18`

  expect(await list(ours, '2027-01-01', '2027-01-31')).toEqual([])
  for (const [path, init] of [
    [`/events/${id}`, { method: 'PUT', body }],
    [`/events/${id}`, { method: 'DELETE' }],
    [`/events/${id}`, {}],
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

it('refuses a window that is still open on another family', async () => {
  const { ours, theirs } = await createTwoFamilies()
  const id = await create(ours)
  const occurrence = `/events/${id}/occurrences/2027-01-18`
  const as = (familyId: string, path: string, method: string, body?: unknown) =>
    ours.call(path, { method, body, headers: { 'X-Family-Id': familyId } })
  for (const res of [
    await as(theirs.familyId, '/events', 'POST', lesson(ours)),
    await as(theirs.familyId, `/events/${id}`, 'PUT', change(ours)),
    await as(theirs.familyId, `/events/${id}`, 'DELETE'),
    await as(theirs.familyId, occurrence, 'PUT', change(ours)),
    await as(theirs.familyId, occurrence, 'DELETE'),
    await as(theirs.familyId, '/calendar-link', 'POST'),
  ]) {
    await expectError(res, 409, 'other_family')
  }
  expect(await stored(ours.familyId)).toEqual({ events: 1, members: 1, exceptions: 0 })
  expect(await (await ours.call('/calendar-link')).json()).toEqual({ active: false })
  expect((await as(ours.familyId, occurrence, 'DELETE')).status).toBe(204)
})
