import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { addItems } from '../items.ts'
import { call, createFamily, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
/** ISO time of a moment in the past. */
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

type Listed = { id: string; name: string; qty: string | null; aisle: string | null; done: boolean; updatedAt: string }

const add = (by: TestMember, item: object) =>
  by.call('/items', { method: 'POST', body: { id: crypto.randomUUID(), at: ago(0), ...item } })
const check = (by: TestMember, id: string, done: unknown, at: unknown = ago(0)) =>
  by.call(`/items/${id}`, { method: 'PATCH', body: { done, at } })
const remove = (by: TestMember, id: string) => by.call(`/items/${id}`, { method: 'DELETE' })
async function list(by: TestMember) {
  const res = await by.call('/items')
  expect(res.status).toBe(200)
  return res.json<Listed[]>()
}
const names = async (by: TestMember) => (await list(by)).map(({ name }) => name)
const stored = (id: string) => env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first()

it('needs a session', async () => {
  expect((await call('/items')).status).toBe(401)
})

it('shares the list with the whole family, in order of arrival', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  const luca = await createMember(marta.familyId, 'Luca')
  const at = ago(MINUTE)
  expect((await add(marta, { id: 'i1', name: '  Latte   intero ', qty: ' 2 litri ', aisle: 'dairy_eggs', at })).status).toBe(204)
  expect((await add(luca, { id: 'i2', name: 'Pane' })).status).toBe(204)

  expect(await list(luca)).toEqual([
    { id: 'i1', name: 'Latte intero', qty: '2 litri', aisle: 'dairy_eggs', done: false, updatedAt: at },
    { id: 'i2', name: 'Pane', qty: null, aisle: null, done: false, updatedAt: expect.any(String) },
  ])
  expect(await stored('i2')).toMatchObject({ added_by: luca.memberId })
})

it('checks off, undoes and deletes', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  await add(marta, { id: 'i1', name: 'Latte' })
  expect((await check(marta, 'i1', true)).status).toBe(204)
  expect(await list(marta)).toMatchObject([{ id: 'i1', done: true }])
  expect((await check(marta, 'i1', false)).status).toBe(204)
  expect(await list(marta)).toMatchObject([{ id: 'i1', done: false }])
  expect((await remove(marta, 'i1')).status).toBe(204)
  expect(await list(marta)).toEqual([])
})

describe('refuses', () => {
  it.each([
    [{ name: ' ' }, 'invalid_item_name'],
    [{ name: 'x'.repeat(81) }, 'invalid_item_name'],
    [{ name: 7 }, 'invalid_item_name'],
    [{ qty: 'x'.repeat(31) }, 'invalid_quantity'],
    [{ qty: 2 }, 'invalid_quantity'],
    [{ aisle: 'garden' }, 'invalid_aisle'],
    [{ id: '' }, 'invalid_item'],
    [{ id: 'a/b' }, 'invalid_item'],
    [{ id: 'x'.repeat(65) }, 'invalid_item'],
    [{ at: 'yesterday' }, 'invalid_item'],
    [{ at: undefined }, 'invalid_item'],
  ])('an item with %o', async (change, error) => {
    const marta = await createFamily('Rossi', 'Marta')
    const res = await add(marta, { name: 'Latte', ...change })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error })
    expect(await list(marta)).toEqual([])
  })

  it('a check-off without an absolute value or a time', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    await add(marta, { id: 'i1', name: 'Latte' })
    for (const res of [await check(marta, 'i1', undefined), await check(marta, 'i1', 'toggle'), await check(marta, 'i1', true, 'now')]) {
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_item' })
    }
    expect(await list(marta)).toMatchObject([{ done: false }])
  })
})

it('accepts the longest name and quantity, and an empty quantity as none', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  await add(marta, { name: 'x'.repeat(80), qty: 'y'.repeat(30) })
  await add(marta, { name: 'Pane', qty: '  ', aisle: null })
  expect(await list(marta)).toMatchObject([{ name: 'x'.repeat(80), qty: 'y'.repeat(30) }, { name: 'Pane', qty: null, aisle: null }])
})

describe('changes sent again or late', () => {
  it('gives the same list when a whole queue is replayed twice', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const replay = async () => {
      await add(marta, { id: 'i1', name: 'Latte', at: ago(5 * MINUTE) })
      await add(marta, { id: 'i2', name: 'Pane', at: ago(4 * MINUTE) })
      await check(marta, 'i1', true, ago(3 * MINUTE))
      await remove(marta, 'i2')
    }
    await replay()
    const once = (await list(marta)).map(({ id, name, done }) => ({ id, name, done }))
    expect(once).toEqual([{ id: 'i1', name: 'Latte', done: true }])
    await replay()
    expect((await list(marta)).map(({ id, name, done }) => ({ id, name, done }))).toEqual(once)
  })

  it('keeps the last write by the time it was made, not by the time it arrived', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const luca = await createMember(marta.familyId, 'Luca')
    await add(marta, { id: 'i1', name: 'Latte', at: ago(10 * MINUTE) })

    // Marta checked it off offline; Luca put it back later, and his phone was online.
    await check(luca, 'i1', false, ago(2 * MINUTE))
    expect((await check(marta, 'i1', true, ago(5 * MINUTE))).status).toBe(204)
    expect(await list(marta)).toMatchObject([{ done: false }])

    await check(marta, 'i1', true, ago(MINUTE))
    expect(await list(marta)).toMatchObject([{ done: true }])
  })

  it('counts a time in the future as now, so a wrong clock cannot win for ever', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    await add(marta, { id: 'i1', name: 'Latte', at: ago(MINUTE) })
    await check(marta, 'i1', true, ago(-365 * DAY))
    const [item] = await list(marta)
    expect(Date.parse(item!.updatedAt)).toBeLessThanOrEqual(Date.now())
    await check(marta, 'i1', false)
    expect(await list(marta)).toMatchObject([{ done: false }])
  })

  it('keeps a deleted item deleted, whatever arrives after', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    const item = { id: 'i1', name: 'Latte' }
    await add(marta, item)
    await remove(marta, 'i1')
    const { deleted_at: deletedAt } = (await stored('i1'))!

    for (const res of [await add(marta, item), await check(marta, 'i1', false), await check(marta, 'i1', true), await remove(marta, 'i1')]) {
      expect(res.status).toBe(204)
    }
    expect(await list(marta)).toEqual([])
    expect(await stored('i1')).toMatchObject({ deleted_at: deletedAt, done_at: null })
  })

  it('ignores a change to an item that is not there any more', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    expect((await check(marta, 'gone', true)).status).toBe(204)
    expect((await remove(marta, 'gone')).status).toBe(204)
    expect(await list(marta)).toEqual([])
  })
})

it('cannot read or change the list of another family', async () => {
  const { ours, theirs } = await createTwoFamilies()
  await add(theirs, { id: 'shared-id', name: 'Vino' })
  const before = await stored('shared-id')
  expect(await list(ours)).toEqual([])

  await check(ours, 'shared-id', true)
  await remove(ours, 'shared-id')
  expect(await stored('shared-id')).toEqual(before)

  // The same id is free in our family, and the family always comes from the session.
  await add(ours, { id: 'shared-id', name: 'Latte', familyId: theirs.familyId, addedBy: theirs.memberId })
  expect(await names(ours)).toEqual(['Latte'])
  expect(await names(theirs)).toEqual(['Vino'])
  await remove(ours, 'shared-id')
  expect(await names(theirs)).toEqual(['Vino'])
})

it('refuses a phone that still shows another family, and otherwise goes by the session alone', async () => {
  const { ours, theirs } = await createTwoFamilies()
  await add(ours, { id: 'i1', name: 'Latte' })
  const as = (familyId: string, path: string, init: { method?: string; body?: unknown } = {}) =>
    ours.call(path, { ...init, headers: { 'X-Family-Id': familyId } })
  const change = { method: 'PATCH', body: { done: true, at: ago(0) } }

  for (const res of [
    await as(theirs.familyId, '/items'),
    await as(theirs.familyId, '/items', { method: 'POST', body: { id: 'i2', name: 'Pane', at: ago(0) } }),
    await as(theirs.familyId, '/items/i1', change),
    await as(theirs.familyId, '/items/i1', { method: 'DELETE' }),
  ]) {
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'other_family' })
  }
  expect(await list(ours)).toMatchObject([{ id: 'i1', done: false }])
  expect(await list(theirs)).toEqual([])

  expect((await as(ours.familyId, '/items/i1', change)).status).toBe(204)
  expect(await list(ours)).toMatchObject([{ id: 'i1', done: true }])
})

describe('old items', () => {
  const insert = (by: TestMember, id: string, doneAt: string | null, deletedAt: string | null = null) =>
    env.DB.prepare(
      'INSERT INTO items (family_id, id, name, added_by, done_at, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(by.familyId, id, id, by.memberId, doneAt, deletedAt, ago(400 * DAY))
      .run()

  it('leave the list a day after they were checked off', async () => {
    const marta = await createFamily('Rossi', 'Marta')
    await insert(marta, 'open', null)
    await insert(marta, 'today', ago(23 * 60 * MINUTE))
    await insert(marta, 'yesterday', ago(25 * 60 * MINUTE))
    expect(await names(marta)).toEqual(['open', 'today'])
  })

  it('are purged after 30 days when something is added, in that family only', async () => {
    const { ours, theirs } = await createTwoFamilies()
    await insert(ours, 'open', null)
    await insert(ours, 'done-29', ago(29 * DAY))
    await insert(ours, 'done-31', ago(31 * DAY))
    await insert(ours, 'deleted-29', null, ago(29 * DAY))
    await insert(ours, 'deleted-31', null, ago(31 * DAY))
    await insert(theirs, 'theirs-31', ago(31 * DAY))
    await add(ours, { id: 'new', name: 'Latte' })

    const { results } = await env.DB.prepare('SELECT id FROM items WHERE family_id IN (?, ?) ORDER BY id')
      .bind(ours.familyId, theirs.familyId)
      .all()
    expect(results.map(({ id }) => id)).toEqual(['deleted-29', 'done-29', 'new', 'open', 'theirs-31'])
  })
})

it('adds many items at once for the other modules', async () => {
  const marta = await createFamily('Rossi', 'Marta')
  await add(marta, { id: 'i0', name: 'Latte' })
  const items = Array.from({ length: 60 }, (_, n) => ({ id: `i${n}`, name: `Ingrediente ${n}`, qty: `${n} g`, aisle: null }))
  await addItems(env.DB, marta, items)
  const listed = await list(marta)
  expect(listed).toHaveLength(60)
  expect(listed.slice(0, 2)).toMatchObject([{ id: 'i0', name: 'Latte' }, { id: 'i1', name: 'Ingrediente 1', qty: '1 g' }])
  await addItems(env.DB, marta, [])
  expect(await list(marta)).toHaveLength(60)
})
