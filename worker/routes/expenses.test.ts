import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { BALANCES, loadMemberBalance, settle as settleIn } from '../balances.ts'
import { call, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

type Fields = Record<string, unknown>
type Share = { memberId: string; cents: number }
type Expense = {
  id: string; kind: string; title: string; amountCents: number; category: string | null; paidBy: string; date: string; shares: Share[]
  version: number
}
type Balances = { balances: Share[]; transfers: { from: string; to: string; cents: number }[] }

const share = (member: TestMember, cents: unknown) => ({ memberId: member.memberId, cents })
/** € 10,00 paid by `by`, for themselves only. */
const groceries = (by: TestMember, change: Fields = {}) => ({
  id: crypto.randomUUID(),
  title: 'Mercato', amountCents: 1000, category: 'groceries', paidBy: by.memberId, date: '2026-12-26', shares: [share(by, 1000)],
  ...change,
})
const post = (by: TestMember, body: unknown) => by.call('/expenses', { method: 'POST', body })
const create = async (by: TestMember, change: Fields = {}) => {
  const body = groceries(by, change)
  expect((await post(by, body)).status).toBe(204)
  return body.id
}
/** Changes an expense as it is now, from a form just opened. */
const put = async (by: TestMember, id: string, change: Fields = {}) => {
  const version = await env.DB.prepare('SELECT version FROM expenses WHERE family_id = ? AND id = ?').bind(by.familyId, id).first('version')
  const body = groceries(by, { id: undefined, version: version ?? 1, saveId: crypto.randomUUID(), ...change })
  return by.call(`/expenses/${id}`, { method: 'PUT', body })
}
const remove = (by: TestMember, id: string) => by.call(`/expenses/${id}`, { method: 'DELETE' })
const leave = async (by: TestMember, member: TestMember) =>
  expect((await by.call(`/members/${member.memberId}`, { method: 'DELETE' })).status).toBe(204)
const list = async (by: TestMember, query = '') =>
  await (await by.call(`/expenses${query}`)).json<{ expenses: Expense[]; next: string | null }>()
const read = async (by: TestMember, id: string) => await (await by.call(`/expenses/${id}`)).json<Expense>()
const debts = async (by: TestMember) => await (await by.call('/balances')).json<Balances>()
const settle = (by: TestMember, from: TestMember, to: TestMember, cents: unknown, change: Fields = {}) =>
  by.call('/settlements', {
    method: 'POST',
    body: { id: crypto.randomUUID(), from: from.memberId, to: to.memberId, cents, date: '2026-12-27', ...change },
  })
const expectError = async (res: Response, status: number, error: string) => {
  expect(await res.json()).toEqual({ error })
  expect(res.status).toBe(status)
}
const stored = (familyId: string) =>
  env.DB.prepare(
    `SELECT (SELECT count(*) FROM expenses WHERE family_id = ?1) AS expenses,
            (SELECT count(*) FROM expense_shares WHERE family_id = ?1) AS shares`,
  )
    .bind(familyId)
    .first()

/** Marta and Luca of one family, Paolo of another. */
async function setUp() {
  const { ours: marta, theirs: paolo } = await createTwoFamilies()
  return { marta, luca: await createMember(marta.familyId, 'Luca'), paolo }
}

describe('expenses', () => {
  it('are saved with payer, category and split, and listed from the latest', async () => {
    const { marta, luca } = await setUp()
    const old = await create(marta, { title: ' Farmacia  sotto casa ', category: 'health', date: '2026-12-20' })
    const first = await create(marta)
    const second = await create(luca, { paidBy: marta.memberId, shares: [share(marta, 334), share(luca, 666)] })
    const { expenses, next } = await list(luca)
    expect(expenses.map(({ id }) => id)).toEqual([second, first, old])
    expect(next).toBeNull()
    expect(expenses[2]).toEqual({
      id: old, kind: 'expense', title: 'Farmacia sotto casa', amountCents: 1000, category: 'health', paidBy: marta.memberId,
      date: '2026-12-20', shares: [share(marta, 1000)], version: 1,
    })
    // Shares come in family order.
    expect((await read(luca, second)).shares).toEqual([share(marta, 334), share(luca, 666)])
  })

  it('are listed thirty at a time', async () => {
    const { marta } = await setUp()
    // Two dates, so that a page ends in the middle of a day.
    for (let i = 0; i < 65; i++) await create(marta, { title: `n${i}`, date: i < 20 ? '2026-12-01' : '2026-12-02' })
    const titles: string[] = []
    const sizes: number[] = []
    let next: string | null = null
    do {
      const page = await list(marta, next ? `?before=${next}` : '')
      titles.push(...page.expenses.map(({ title }) => title))
      sizes.push(page.expenses.length)
      next = page.next
    } while (next)
    expect(sizes).toEqual([30, 30, 5])
    expect(titles).toEqual(Array.from({ length: 65 }, (_, i) => `n${64 - i}`))
  })

  it.each([
    ['id', { id: 'a b' }, 'invalid_expense'],
    ['id', { id: undefined }, 'invalid_expense'],
    ['amount', { amountCents: 0 }, 'invalid_amount'],
    ['amount', { amountCents: -1000 }, 'invalid_amount'],
    ['amount', { amountCents: 10.5 }, 'invalid_amount'],
    ['amount', { amountCents: null }, 'invalid_amount'],
    ['amount', { amountCents: '1000' }, 'invalid_amount'],
    ['amount', { amountCents: 100_000_001 }, 'invalid_amount'],
    ['title', { title: '  ' }, 'invalid_expense_title'],
    ['title', { title: 'a'.repeat(101) }, 'invalid_expense_title'],
    ['title', { title: 7 }, 'invalid_expense_title'],
    ['category', { category: 'yacht' }, 'invalid_category'],
    ['category', { category: null }, 'invalid_category'],
    ['payer', { paidBy: 1 }, 'invalid_expense'],
    ['date', { date: '2026-02-30' }, 'invalid_date'],
    ['date', { date: '0026-12-26' }, 'invalid_date'],
    ['split', { shares: [] }, 'no_members'],
    ['split', { shares: 'm1' }, 'no_members'],
    ['split', { shares: [null] }, 'invalid_expense'],
    ['split', { shares: [{ cents: 1000 }] }, 'invalid_expense'],
  ])('refuse a wrong %s: %o', async (_, change, error) => {
    const { marta } = await setUp()
    await expectError(await post(marta, groceries(marta, change)), 400, error)
    expect(await stored(marta.familyId)).toEqual({ expenses: 0, shares: 0 })
  })

  it('refuse shares that are not the total', async () => {
    const { marta, luca } = await setUp()
    for (const [ours, theirs] of [[500, 499], [500, 501], [1100, -100], [500.5, 499.5], [null, 1000], ['500', 500]]) {
      await expectError(await post(marta, groceries(marta, { shares: [share(marta, ours), share(luca, theirs)] })), 400, 'invalid_shares')
    }
    // The same person twice.
    await expectError(await post(marta, groceries(marta, { shares: [share(marta, 500), share(marta, 500)] })), 400, 'invalid_shares')
    expect(await stored(marta.familyId)).toEqual({ expenses: 0, shares: 0 })
  })

  it('are saved once by a double tap', async () => {
    const { marta, luca } = await setUp()
    const body = groceries(marta, { shares: [share(marta, 500), share(luca, 500)] })
    const statuses = (await Promise.all([post(marta, body), post(marta, body), post(marta, body)])).map(({ status }) => status)
    expect(statuses).toEqual([204, 204, 204])
    expect(await stored(marta.familyId)).toEqual({ expenses: 1, shares: 2 })
    // The answer was lost, the form was corrected and sent again: what counts is the last version.
    expect((await post(marta, { ...body, title: 'Pescheria', shares: [share(luca, 1000)] })).status).toBe(204)
    expect((await list(marta)).expenses).toMatchObject([{ title: 'Pescheria', shares: [share(luca, 1000)] }])
  })

  it('are changed with their split', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    const change = {
      title: 'Luce', amountCents: 501, category: 'home', paidBy: luca.memberId, date: '2026-12-24', shares: [share(marta, 251), share(luca, 250)],
    }
    expect((await put(marta, id, change)).status).toBe(204)
    expect(await read(marta, id)).toEqual({ id, kind: 'expense', version: 2, ...change })
    expect((await debts(marta)).balances).toEqual([share(marta, -251), share(luca, 251)])

    await expectError(await put(marta, id, { amountCents: 999 }), 400, 'invalid_shares')
    expect(await read(marta, id)).toMatchObject(change)
  })

  it('are not overwritten from a page opened before somebody else changed them', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    const { version } = await read(marta, id)
    expect((await put(luca, id, { title: 'Pescheria', version, shares: [share(luca, 1000)] })).status).toBe(204)
    await expectError(await put(marta, id, { title: 'Panificio', version }), 409, 'expense_changed')
    // The split is left alone too.
    expect(await read(marta, id)).toMatchObject({ title: 'Pescheria', shares: [share(luca, 1000)], version: 2 })
    expect((await put(marta, id, { title: 'Panificio', version: 2 })).status).toBe(204)
  })

  it('are changed again by the same form, whose answer was lost, until somebody else does', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    const form = { version: 1, saveId: crypto.randomUUID() }
    const again = (title: string) => put(marta, id, { ...form, title })
    expect((await Promise.all([again('Pane'), again('Pane')])).map(({ status }) => status)).toEqual([204, 204])
    expect((await again('Pane e latte')).status).toBe(204)
    expect(await read(marta, id)).toMatchObject({ title: 'Pane e latte', shares: [share(marta, 1000)] })
    // Who saw it between two tries does not overwrite the last one.
    await expectError(await put(luca, id, { version: 2 }), 409, 'expense_changed')
    expect((await put(luca, id, { title: 'Pescheria' })).status).toBe(204)
    await expectError(await again('Pane e latte'), 409, 'expense_changed')
    expect(await read(marta, id)).toMatchObject({ title: 'Pescheria' })
  })

  it('say that they were changed also when a person of the old version cannot be in them any more', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta, { shares: [share(luca, 1000)] })
    await leave(marta, luca)
    expect((await put(marta, id)).status).toBe(204)
    await expectError(await put(marta, id, { version: 1, shares: [share(luca, 1000)] }), 409, 'expense_changed')
  })

  it('are not overwritten when their first version is sent again', async () => {
    const { marta, luca } = await setUp()
    const body = groceries(marta)
    expect((await post(marta, body)).status).toBe(204)
    expect((await put(luca, body.id, { title: 'Pescheria', shares: [share(luca, 1000)] })).status).toBe(204)
    await expectError(await post(marta, body), 409, 'expense_already_saved')
    expect((await list(marta)).expenses).toMatchObject([{ title: 'Pescheria', shares: [share(luca, 1000)] }])
  })

  it('saved before versions existed can be changed', async () => {
    const { marta } = await setUp()
    const id = await create(marta)
    await env.DB.prepare('UPDATE expenses SET last_save = NULL WHERE id = ?').bind(id).run()
    expect((await put(marta, id, { title: 'Pane', version: 1 })).status).toBe(204)
    expect(await read(marta, id)).toMatchObject({ title: 'Pane', version: 2 })
  })

  it.each([{ version: undefined }, { version: '1' }, { version: 0 }, { saveId: undefined }, { saveId: 'a b' }])(
    'are changed only from a known version: %o',
    async (change) => {
      const { marta } = await setUp()
      await expectError(await put(marta, await create(marta), change), 400, 'invalid_version')
    },
  )

  it('no longer count once deleted, and do not come back', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta, { shares: [share(luca, 1000)] })
    expect((await remove(luca, id)).status).toBe(204)
    expect((await list(marta)).expenses).toEqual([])
    expect(await debts(marta)).toEqual({ balances: [share(marta, 0), share(luca, 0)], transfers: [] })
    await expectError(await marta.call(`/expenses/${id}`), 404, 'expense_not_found')
    await expectError(await remove(marta, id), 404, 'expense_not_found')
    await expectError(await put(marta, id), 404, 'expense_not_found')
    await expectError(await post(marta, groceries(marta, { id })), 404, 'expense_not_found')
  })

  it('need a session', async () => {
    for (const path of ['/expenses', '/balances']) await expectError(await call(path), 401, 'signed_out')
    await expectError(await call('/settlements', { method: 'POST', body: {} }), 401, 'signed_out')
  })
})

describe('balances', () => {
  it('are what everybody paid minus their shares, with who should pay whom', async () => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    await create(marta, { amountCents: 6230, shares: [share(marta, 2077), share(luca, 2077), share(anna, 2076)] })
    await create(luca, { amountCents: 1800, shares: [share(marta, 900), share(luca, 900)] })
    expect(await debts(anna)).toEqual({
      balances: [share(marta, 3253), share(luca, -1177), share(anna, -2076)],
      transfers: [
        { from: luca.memberId, to: marta.memberId, cents: 1177 },
        { from: anna.memberId, to: marta.memberId, cents: 2076 },
      ],
    })
  })

  it('read every expense once, and no share of a deleted one', async () => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT * FROM (${BALANCES})`).bind('f').all<{ detail: string }>()
    expect(results.map(({ detail }) => detail).filter((detail) => /^(SEARCH|SCAN) [es]\b|expense/.test(detail))).toEqual([
      expect.stringMatching(/^SEARCH e USING INDEX expenses_active \(family_id=\?\)/),
      expect.stringMatching(/^SEARCH s USING INDEX \S+ \(family_id=\? AND expense_id=\?\)/),
    ])
  })

  it('give the one of a single member to other modules', async () => {
    const { marta, luca, paolo } = await setUp()
    await create(marta, { shares: [share(marta, 400), share(luca, 600)] })
    expect(await loadMemberBalance(env.DB, marta.familyId, marta.memberId)).toBe(600)
    expect(await loadMemberBalance(env.DB, marta.familyId, luca.memberId)).toBe(-600)
    expect(await loadMemberBalance(env.DB, paolo.familyId, paolo.memberId)).toBe(0)
  })

  it('name removed members until their balance is zero', async () => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    await create(marta, { shares: [share(marta, 400), share(luca, 600)] })
    await leave(marta, luca)
    await leave(marta, anna)
    expect(await debts(marta)).toEqual({
      balances: [share(marta, 600), share(luca, -600)],
      transfers: [{ from: luca.memberId, to: marta.memberId, cents: 600 }],
    })
    expect((await settle(marta, luca, marta, 600)).status).toBe(204)
    expect(await debts(marta)).toEqual({ balances: [share(marta, 0)], transfers: [] })
  })
})

describe('removed members', () => {
  it('cannot be in a new expense, but stay in those they were already in', async () => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    const paid = await create(marta, { paidBy: luca.memberId })
    const shared = await create(marta, { shares: [share(luca, 1000)] })
    await leave(marta, luca)
    await leave(marta, anna)

    await expectError(await post(marta, groceries(marta, { paidBy: luca.memberId })), 404, 'member_not_found')
    await expectError(await post(marta, groceries(marta, { shares: [share(luca, 1000)] })), 404, 'member_not_found')
    expect(await stored(marta.familyId)).toEqual({ expenses: 2, shares: 2 })

    const both = { title: 'Corretta', paidBy: luca.memberId, shares: [share(marta, 1), share(luca, 999)] }
    expect((await put(marta, paid, both)).status).toBe(204)
    expect((await put(marta, shared, both)).status).toBe(204)
    expect(await read(marta, shared)).toMatchObject(both)
    // Anna was never in it.
    await expectError(await put(marta, paid, { shares: [share(anna, 1000)] }), 404, 'member_not_found')
  })
})

describe('settlements', () => {
  it('zero the debt and stay in the list', async () => {
    const { marta, luca } = await setUp()
    await create(marta, { shares: [share(marta, 500), share(luca, 500)] })
    const id = crypto.randomUUID()
    expect((await settle(luca, luca, marta, 500, { id })).status).toBe(204)
    expect(await debts(marta)).toEqual({ balances: [share(marta, 0), share(luca, 0)], transfers: [] })
    const settlement = {
      id, kind: 'settlement', title: '', amountCents: 500, category: null, paidBy: luca.memberId, date: '2026-12-27', shares: [share(marta, 500)],
      version: 1,
    }
    expect((await list(marta)).expenses[0]).toEqual(settlement)

    // It is not an expense that can be changed, but it can be undone.
    await expectError(await put(marta, id), 404, 'expense_not_found')
    await expectError(await post(marta, groceries(marta, { id })), 404, 'expense_not_found')
    expect(await read(marta, id)).toEqual(settlement)
    expect((await remove(marta, id)).status).toBe(204)
    expect((await debts(marta)).transfers).toEqual([{ from: luca.memberId, to: marta.memberId, cents: 500 }])
  })

  it('are recorded once by a double tap, or when the answer was lost', async () => {
    const { marta, luca } = await setUp()
    await create(marta, { shares: [share(luca, 1000)] })
    const id = crypto.randomUUID()
    const again = () => settle(luca, luca, marta, 1000, { id })
    expect((await Promise.all([again(), again(), again()])).map(({ status }) => status)).toEqual([204, 204, 204])
    expect((await again()).status).toBe(204)
    expect(await stored(marta.familyId)).toEqual({ expenses: 2, shares: 2 })
    expect((await debts(marta)).transfers).toEqual([])
  })

  it('take no second share when an id is used again', async () => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    const id = crypto.randomUUID()
    await create(marta, { shares: [share(luca, 1000)] })
    expect((await settle(luca, luca, marta, 1000, { id })).status).toBe(204)
    // The same payer to somebody else, then another payer.
    await create(anna, { shares: [share(luca, 1000)] })
    await expectError(await settle(luca, luca, anna, 1000, { id }), 409, 'debt_changed')
    await create(luca, { shares: [share(marta, 2000)], amountCents: 2000 })
    const [transfer] = (await debts(marta)).transfers
    expect(transfer).toMatchObject({ from: marta.memberId, to: luca.memberId })
    await expectError(await settle(marta, marta, luca, transfer!.cents, { id }), 409, 'debt_changed')
    expect((await read(marta, id)).shares).toEqual([share(marta, 1000)])
  })

  it('cancelled by somebody are not taken for recorded when they are sent again', async () => {
    const { marta, luca } = await setUp()
    await create(marta, { shares: [share(luca, 1000)] })
    const id = crypto.randomUUID()
    expect((await settle(luca, luca, marta, 1000, { id })).status).toBe(204)
    expect((await remove(marta, id)).status).toBe(204)
    await expectError(await settle(luca, luca, marta, 1000, { id }), 409, 'debt_changed')
    expect((await debts(marta)).transfers).toEqual([{ from: luca.memberId, to: marta.memberId, cents: 1000 }])
  })

  it.each(['who pays', 'who receives'])('are refused when the balance of %s changes at the last moment', async (who) => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    await create(marta, { shares: [share(luca, 1000)] })
    const changed = who === 'who pays' ? luca : marta
    // After the balances were read, before the payment is saved. The balance of the other one stays the same.
    const db = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        await create(anna, { amountCents: 300, shares: [share(changed, 300)] })
        return env.DB.batch(statements)
      },
    } as D1Database
    const payment = { id: crypto.randomUUID(), from: luca.memberId, to: marta.memberId, cents: 1000, date: '2026-12-27' }
    await expect(settleIn(db, marta.familyId, payment)).rejects.toThrow('debt_changed')
    expect(await stored(marta.familyId)).toEqual({ expenses: 2, shares: 2 })
  })

  it('are recorded once when both people do it', async () => {
    const { marta, luca } = await setUp()
    const anna = await createMember(marta.familyId, 'Anna')
    await create(marta, { shares: [share(luca, 500), share(anna, 500)] })
    const statuses = (await Promise.all([settle(luca, luca, marta, 500), settle(marta, luca, marta, 500)])).map(({ status }) => status)
    expect(statuses.toSorted()).toEqual([204, 409])
    await expectError(await settle(marta, luca, marta, 500), 409, 'debt_changed')
    expect((await debts(marta)).transfers).toEqual([{ from: anna.memberId, to: marta.memberId, cents: 500 }])
  })

  it('are only for a debt as it is now', async () => {
    const { marta, luca } = await setUp()
    await create(marta, { shares: [share(luca, 1000)] })
    for (const cents of [999, 1001]) await expectError(await settle(luca, luca, marta, cents), 409, 'debt_changed')
    await expectError(await settle(luca, marta, luca, 1000), 409, 'debt_changed')
    for (const change of [{ id: 7 }, { from: null }, { to: 3 }, { cents: 0 }, { cents: 1.5 }, { cents: '1000' }]) {
      await expectError(await settle(luca, luca, marta, 1000, change), 400, 'invalid_settlement')
    }
    await expectError(await settle(luca, luca, marta, 1000, { date: 'oggi' }), 400, 'invalid_date')
    expect(await stored(marta.familyId)).toEqual({ expenses: 1, shares: 1 })
  })
})

it('cannot touch another family', async () => {
  const { marta, paolo } = await setUp()
  const sara = await createMember(paolo.familyId, 'Sara')
  const id = await create(paolo, { shares: [share(sara, 1000)] })

  expect(await list(marta)).toEqual({ expenses: [], next: null })
  expect(await list(marta, `?before=${id}`)).toEqual({ expenses: [], next: null })
  for (const { memberId } of (await debts(marta)).balances) expect([paolo.memberId, sara.memberId]).not.toContain(memberId)
  await expectError(await marta.call(`/expenses/${id}`), 404, 'expense_not_found')
  await expectError(await put(marta, id), 404, 'expense_not_found')
  await expectError(await remove(marta, id), 404, 'expense_not_found')
  // Neither their members in our expenses nor our payments for their debts.
  await expectError(await post(marta, groceries(marta, { paidBy: paolo.memberId })), 404, 'member_not_found')
  await expectError(await post(marta, groceries(marta, { shares: [share(marta, 500), share(paolo, 500)] })), 404, 'member_not_found')
  await expectError(await settle(marta, sara, paolo, 1000), 409, 'debt_changed')
  // The same id in our family is another expense, and a family in the request does not count.
  await create(marta, { id, title: 'Nostra', familyId: paolo.familyId })

  expect((await list(paolo)).expenses).toMatchObject([{ id, title: 'Mercato' }])
  expect(await stored(paolo.familyId)).toEqual({ expenses: 1, shares: 1 })
  expect((await debts(paolo)).transfers).toEqual([{ from: sara.memberId, to: paolo.memberId, cents: 1000 }])
})

it('refuses a window that is still open on another family', async () => {
  const { marta, luca, paolo } = await setUp()
  const id = await create(marta, { shares: [share(luca, 1000)] })
  const as = (familyId: string, path: string, method: string, body?: unknown) =>
    marta.call(path, { method, body, headers: { 'X-Family-Id': familyId } })
  const payment = { id: crypto.randomUUID(), from: luca.memberId, to: marta.memberId, cents: 1000, date: '2026-12-27' }

  for (const res of [
    await as(paolo.familyId, '/expenses', 'POST', groceries(marta)),
    await as(paolo.familyId, `/expenses/${id}`, 'PUT', groceries(marta)),
    await as(paolo.familyId, '/expenses', 'GET'),
    await as(paolo.familyId, `/expenses/${id}`, 'GET'),
    await as(paolo.familyId, '/balances', 'GET'),
    await as(paolo.familyId, `/expenses/${id}`, 'DELETE'),
    await as(paolo.familyId, '/settlements', 'POST', payment),
  ]) {
    await expectError(res, 409, 'other_family')
  }
  expect(await stored(marta.familyId)).toEqual({ expenses: 1, shares: 1 })
  expect(await stored(paolo.familyId)).toEqual({ expenses: 0, shares: 0 })
  expect(await read(marta, id)).toMatchObject({ title: 'Mercato', shares: [share(luca, 1000)] })

  expect((await as(marta.familyId, '/settlements', 'POST', payment)).status).toBe(204)
  expect((await as(marta.familyId, `/expenses/${id}`, 'DELETE')).status).toBe(204)
})
