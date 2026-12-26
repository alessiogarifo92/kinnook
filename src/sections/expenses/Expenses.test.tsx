import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App.tsx'
import { SESSION_CHANGED } from '../../lib/api.ts'
import { failure, me, noContent, offline, stubApi } from '../../test/api.ts'

type Routes = Parameters<typeof stubApi>[0]

// Saturday 26 December 2026, 10:00 in Rome.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:00:00Z') }))
afterEach(() => vi.useRealTimers())

const equal = {
  id: 'x1', kind: 'expense', title: 'Supermercato', amountCents: 6231, category: 'groceries', paidBy: 'm2', date: '2026-12-26',
  shares: [{ memberId: 'm1', cents: 3116 }, { memberId: 'm2', cents: 3115 }], version: 3,
}
// Anna (m3) was removed, but she is still in it.
const custom = {
  ...equal, id: 'x2', title: 'Luce', amountCents: 3000, category: 'home', paidBy: 'm3', date: '2026-12-25',
  shares: [{ memberId: 'm1', cents: 1000 }, { memberId: 'm3', cents: 2000 }],
}
const payment = {
  ...equal, id: 'x3', kind: 'settlement', title: '', amountCents: 500, category: null, paidBy: 'm1', date: '2026-12-01',
  shares: [{ memberId: 'm3', cents: 500 }],
}
const LIST = 'GET /expenses'
const BALANCES = 'GET /balances'
const owing = {
  balances: [{ memberId: 'm1', cents: -2450 }, { memberId: 'm2', cents: 2450 }],
  transfers: [{ from: 'm1', to: 'm2', cents: 2450 }],
}
const many = {
  balances: [{ memberId: 'm1', cents: 1500 }, { memberId: 'm2', cents: -2000 }, { memberId: 'm3', cents: 500 }],
  transfers: [{ from: 'm2', to: 'm1', cents: 1500 }, { from: 'm2', to: 'm3', cents: 500 }],
}
const even = { balances: [{ memberId: 'm1', cents: 0 }, { memberId: 'm2', cents: 0 }], transfers: [] }

async function open(path: string, routes: Routes = {}) {
  const calls = stubApi({
    'GET /me': me,
    [LIST]: { expenses: [equal, custom, payment], next: null },
    [BALANCES]: owing,
    'GET /expenses/x1': equal,
    'GET /expenses/x2': custom,
    'GET /expenses/x3': payment,
    ...routes,
  })
  window.history.replaceState(null, '', path)
  render(<App />)
  await vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())
  return calls
}
/** What is read, with plain spaces where the amounts have one that does not break. */
const text = (element: Element | null) => element?.textContent.replaceAll('\u00a0', ' ')
const title = () => text(screen.getByRole('heading', { level: 1 }))
const headings = () => screen.getAllByRole('heading', { level: 2 }).map(text)
const rows = () => screen.queryAllByRole('listitem').map(text)
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
const group = (name: string) => within(screen.getByRole('group', { name }))
const options = (name: string) => group(name).getAllByRole('button').map(text)
const pressed = (name: string) => group(name).getAllByRole('button', { pressed: true }).map(text)
const tapIn = (name: string, option: string) => fireEvent.click(group(name).getByRole('button', { name: option }))
const sent = (calls: Awaited<ReturnType<typeof open>>, method: string) => calls.filter(({ route }) => route.startsWith(method))
const path = () => window.location.pathname
/** Tapping "Modifica" reads the expense again before the form is there. */
const openForm = async () => {
  tap('Modifica')
  await screen.findByRole('button', { name: 'Salva spesa' })
}
const headersOf = (fetch: { mock: { calls: unknown[][] } }, route: string) =>
  fetch.mock.calls.filter(([url]) => url === `/api${route}`).map(([, init]) => (init as RequestInit).headers)

describe('overview', () => {
  it('says what the member owes, and lists expenses and payments', async () => {
    await open('/conti')
    expect(title()).toBe('Conti')
    expect(headings()).toEqual(['Devi € 24,50 a Luca'])
    expect(rows()).toEqual([
      'SupermercatoPagato da Luca, oggi€ 62,31',
      'LucePagato da Anna, ieri€ 30,00',
      'Pagamento di Marta ad Anna1 dicembre 2026€ 5,00',
    ])
    expect(screen.getByRole('button', { name: 'Aggiungi spesa' })).toBeTruthy()
    // With two people everything is said already.
    expect(screen.queryByRole('button', { name: 'Saldi di tutti' })).toBeNull()
  })

  it('says what the member is owed, and leaves the others to their page', async () => {
    await open('/conti', { [BALANCES]: many })
    expect(headings()).toEqual(['Luca ti deve € 15,00'])
    tap('Saldi di tutti')
    expect(path()).toBe('/conti/saldi')
    await screen.findByText('In pari dopo questi pagamenti')
    expect(rows()).toEqual([
      'MMartadeve avere € 15,00',
      'LLucadeve dare € 20,00',
      'AAnnaNon è più in famigliadeve avere € 5,00',
      'Luca ti deve € 15,00',
      'Luca deve € 5,00 ad Anna',
    ])
    fireEvent.click(screen.getByRole('link', { name: /Luca deve/ }))
    expect(path()).toBe('/conti/salda/m2/m3')
  })

  it('has one line for each debt of the member', async () => {
    await open('/conti', {
      [BALANCES]: { ...many, transfers: [{ from: 'm1', to: 'm2', cents: 100 }, { from: 'm1', to: 'm3', cents: 123456 }] },
    })
    expect(headings()).toEqual(['Devi € 1,00 a Luca', 'Devi € 1.234,56 ad Anna'])
    expect(screen.getAllByRole('button', { name: /Segna come saldato/ })).toHaveLength(2)
  })

  it('says when nobody owes anything, and when there is nothing yet', async () => {
    await open('/conti', { [BALANCES]: even })
    expect(headings()).toEqual(['Sei in pari'])
    expect(screen.queryByRole('button', { name: /Segna come saldato/ })).toBeNull()
  })

  it('invites to add the first expense', async () => {
    await open('/conti', { [BALANCES]: even, [LIST]: { expenses: [], next: null } })
    expect(headings()).toEqual(['Nessuna spesa'])
  })

  it('shows older expenses when asked', async () => {
    const older = { ...custom, id: 'x9', title: 'Affitto', date: '2026-11-01' }
    const calls = await open('/conti', {
      [LIST]: { expenses: [equal], next: 'x1' },
      'GET /expenses?before=x1': { expenses: [older], next: null },
    })
    expect(sent(calls, 'GET /expenses?')).toEqual([])
    tap('Mostra le precedenti')
    expect(await screen.findByText('Affitto')).toBeTruthy()
    expect(rows()).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Mostra le precedenti' })).toBeNull()
  })

  it('explains a failure and tries again', async () => {
    const calls = await open('/conti', { [BALANCES]: offline })
    expect(screen.getByRole('alert').textContent).toMatch(/senza connessione/)
    tap('Riprova')
    await vi.waitFor(() => expect(sent(calls, BALANCES)).toHaveLength(2))
  })

  it('is read again when the app comes back', async () => {
    let answer: object = owing
    await open('/conti', { [BALANCES]: () => Response.json(answer) })
    answer = even
    await act(async () => void fireEvent(document, new Event('visibilitychange')))
    expect(await screen.findByText('Sei in pari')).toBeTruthy()
  })

  it('is not read every minute: the balances go through all the expenses', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-12-26T09:00:00Z') })
    const calls = await open('/conti')
    await act(async () => void vi.advanceTimersByTime(10 * 60_000))
    expect(sent(calls, BALANCES)).toHaveLength(1)
    // Both together, so that the list never shows an expense that the balances do not have.
    expect(sent(calls, LIST)).toHaveLength(1)
    await act(async () => void fireEvent(document, new Event('visibilitychange')))
    expect([sent(calls, BALANCES), sent(calls, LIST)].map(({ length }) => length)).toEqual([2, 2])
  })

  it.each(['/conti/altro', '/conti/spesa', '/conti/spesa/x1/altro', '/conti/salda/m1', '/conti/nuova/altro', '/conti/saldi/altro'])(
    '%s is not a page',
    async (address) => {
      await open(address)
      expect(title()).toBe('Pagina non trovata')
    },
  )
})

describe('new expense', () => {
  const start = async (routes: Routes = {}) => {
    const calls = await open('/conti', { 'POST /expenses': noContent, ...routes })
    tap('Aggiungi spesa')
    return calls
  }

  it('starts from the usual choices and splits equally', async () => {
    const calls = await start()
    expect(path()).toBe('/conti/nuova')
    expect(title()).toBe('Nuova spesa')
    expect(options('Categoria')).toEqual(['Alimentari', 'Casa e bollette', 'Trasporti', 'Salute', 'Figli e scuola', 'Svago', 'Altro'])
    expect(pressed('Categoria')).toEqual(['Altro'])
    // Anna, who was removed, is not offered.
    expect(options('Chi ha pagato')).toEqual(['MMarta', 'LLuca'])
    expect(pressed('Chi ha pagato')).toEqual(['MMarta'])
    expect(pressed('Quando')).toEqual(['Oggi'])
    expect(pressed('Per chi')).toEqual(['MMarta', 'LLuca'])
    expect(pressed('Come si divide')).toEqual(['In parti uguali'])

    type('Quanto (€)', '12,51')
    expect(text(screen.getByText(/a testa/))).toBe('Circa € 6,25 a testa.')
    type('Che cosa', 'Pane e latte')
    tapIn('Categoria', 'Alimentari')
    tapIn('Chi ha pagato', 'Luca')
    tapIn('Quando', 'Ieri')
    tap('Salva spesa')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'POST')).toEqual([
      {
        route: 'POST /expenses',
        body: {
          id: expect.stringMatching(/^[\w-]{36}$/),
          title: 'Pane e latte', amountCents: 1251, category: 'groceries', paidBy: 'm2', date: '2026-12-25',
          shares: [{ memberId: 'm1', cents: 626 }, { memberId: 'm2', cents: 625 }],
        },
      },
    ])
  })

  it('splits among the chosen people only', async () => {
    const calls = await start()
    type('Quanto (€)', '10')
    expect(text(screen.getByText(/a testa/))).toBe('€ 5,00 a testa.')
    tapIn('Per chi', 'Marta')
    tapIn('Quando', 'Scegli')
    type('Giorno', '2026-12-01')
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1))
    expect(sent(calls, 'POST')[0]!.body).toMatchObject({ date: '2026-12-01', shares: [{ memberId: 'm2', cents: 1000 }] })
  })

  it('takes different shares and says how much is missing', async () => {
    const calls = await start()
    type('Quanto (€)', '10,01')
    tapIn('Come si divide', 'In parti diverse')
    expect([value('Marta'), value('Luca')]).toEqual(['5,01', '5,00'])
    const note = () => text(within(screen.getByRole('main')).getByRole('status'))
    expect(note()).toBe('Le parti fanno il totale.')
    type('Marta', '7')
    expect(note()).toBe('Le parti superano il totale di € 1,99.')
    type('Luca', '')
    expect(note()).toBe('Mancano € 3,01.')
    type('Luca', 'tre')
    expect(note()).toBe('Scrivi le parti in euro, per esempio 12,50.')
    type('Luca', '3,01')
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1))
    expect(sent(calls, 'POST')[0]!.body).toMatchObject({
      amountCents: 1001, shares: [{ memberId: 'm1', cents: 700 }, { memberId: 'm2', cents: 301 }],
    })
  })

  it('sends the same id when it is tapped again', async () => {
    const calls = await start({ 'POST /expenses': offline })
    type('Quanto (€)', '10')
    const save = screen.getByRole('button', { name: 'Salva spesa' })
    // Two taps before the first answer, and one after it.
    fireEvent.click(save)
    fireEvent.click(save)
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    expect(sent(calls, 'POST')).toHaveLength(1)
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2))
    const ids = sent(calls, 'POST').map(({ body }) => (body as { id: string }).id)
    expect(ids[0]).toBe(ids[1])
  })

  it.each([
    ['invalid_amount', /Scrivi quanto/],
    ['invalid_expense_title', /Scrivi che cosa/],
    ['invalid_shares', /Le parti/],
    ['no_members', /almeno una persona/],
    ['expense_already_saved', /già stata salvata.*qualcuno l’ha cambiata/],
  ])('explains %s and keeps what was typed', async (code, message) => {
    await start({ 'POST /expenses': failure(400, code) })
    type('Che cosa', 'Pane')
    tap('Salva spesa')
    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(value('Che cosa')).toBe('Pane')
  })

  it('leaves an amount that cannot be read to the server, which refuses it', async () => {
    const calls = await start({ 'POST /expenses': failure(400, 'invalid_amount') })
    type('Quanto (€)', 'dieci')
    tap('Salva spesa')
    await screen.findByRole('alert')
    expect(sent(calls, 'POST')[0]!.body).toMatchObject({ amountCents: null })
  })
})

describe('expense page', () => {
  it('shows the split', async () => {
    await open('/conti')
    fireEvent.click(screen.getByRole('link', { name: /Luce/ }))
    expect(path()).toBe('/conti/spesa/x2')
    expect(await screen.findByRole('heading', { name: 'Luce' })).toBeTruthy()
    const main = text(screen.getByRole('main'))
    expect(main).toContain('€ 30,00')
    expect(main).toContain('Pagato da Anna, ieri')
    expect(main).toContain('Casa e bollette')
    expect(rows()).toEqual(['MMarta€ 10,00', 'AAnna€ 20,00'])
  })

  it('changes an equal split, which stays equal with another amount', async () => {
    const calls = await open('/conti/spesa/x1', { 'PUT /expenses/x1': noContent })
    await openForm()
    expect(title()).toBe('Modifica spesa')
    expect([value('Quanto (€)'), value('Che cosa')]).toEqual(['62,31', 'Supermercato'])
    expect([pressed('Categoria'), pressed('Chi ha pagato'), pressed('Come si divide')]).toEqual([
      ['Alimentari'], ['LLuca'], ['In parti uguali'],
    ])
    type('Quanto (€)', '1.000,00')
    tap('Salva spesa')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'PUT')).toEqual([
      {
        route: 'PUT /expenses/x1',
        body: {
          title: 'Supermercato', amountCents: 100000, category: 'groceries', paidBy: 'm2', date: '2026-12-26',
          shares: [{ memberId: 'm1', cents: 50000 }, { memberId: 'm2', cents: 50000 }],
          version: 3, saveId: expect.stringMatching(/^[\w-]{36}$/),
        },
      },
    ])
  })

  it('keeps a removed member and the different shares', async () => {
    const calls = await open('/conti/spesa/x2/modifica', { 'PUT /expenses/x2': noContent })
    expect(options('Chi ha pagato')).toEqual(['MMarta', 'LLuca', 'AAnna'])
    expect(pressed('Per chi')).toEqual(['MMarta', 'AAnna'])
    expect(pressed('Quando')).toEqual(['Ieri'])
    expect([value('Marta'), value('Anna')]).toEqual(['10,00', '20,00'])
    type('Che cosa', 'Gas')
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(1))
    expect(sent(calls, 'PUT')[0]!.body).toMatchObject({ title: 'Gas', paidBy: 'm3', shares: custom.shares })
  })

  it('opens the form on the expense as it is now', async () => {
    let saved: object = equal
    await open('/conti/spesa/x1', { 'GET /expenses/x1': () => Response.json(saved) })
    saved = { ...equal, title: 'Pescheria', version: 4 }
    await openForm()
    expect(value('Che cosa')).toBe('Pescheria')
  })

  it('says that somebody else changed it, and starts again from there', async () => {
    let saved: object = equal
    let answer = failure(409, 'expense_changed')
    const calls = await open('/conti/spesa/x1/modifica', { 'GET /expenses/x1': () => Response.json(saved), 'PUT /expenses/x1': () => answer() })
    type('Che cosa', 'Pane')
    saved = { ...equal, title: 'Pescheria', version: 4 }
    tap('Salva spesa')
    expect((await screen.findByRole('alert')).textContent).toMatch(/qualcuno ha cambiato questa spesa.*non è stata salvata/)
    expect(value('Che cosa')).toBe('Pescheria')
    expect(path()).toBe('/conti/spesa/x1/modifica')

    answer = noContent
    type('Che cosa', 'Pane e pesce')
    tap('Salva spesa')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'PUT').map(({ body }) => body)).toMatchObject([{ title: 'Pane', version: 3 }, { title: 'Pane e pesce', version: 4 }])
  })

  it('keeps what was typed when the expense as it is now cannot be read', async () => {
    let answer: () => Response | Promise<Response> = () => Response.json(equal)
    await open('/conti/spesa/x1/modifica', { 'GET /expenses/x1': () => answer(), 'PUT /expenses/x1': failure(409, 'expense_changed') })
    type('Che cosa', 'Pane')
    answer = offline
    tap('Salva spesa')
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    expect(value('Che cosa')).toBe('Pane')
    answer = failure(404, 'expense_not_found')
    tap('Salva spesa')
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/non c’è più/))
    expect(value('Che cosa')).toBe('Pane')
  })

  it('is the same form when the answer was lost', async () => {
    const calls = await open('/conti/spesa/x1/modifica', { 'PUT /expenses/x1': offline })
    tap('Salva spesa')
    await screen.findByRole('alert')
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(2))
    expect(sent(calls, 'PUT')[1]!.body).toEqual(sent(calls, 'PUT')[0]!.body)
  })

  it.each([
    ['/conti/nuova', 'POST', '/expenses'],
    ['/conti/spesa/x1/modifica', 'PUT', '/expenses/x1'],
  ])('%s does not wait for an answer for ever', async (address, method, url) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await open(address, { [`${method} ${url}`]: noContent })
    timeout.mockClear()
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap('Salva spesa')
    const signal = expect.any(AbortSignal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api${url}`, expect.objectContaining({ method, signal })))
    expect(timeout).toHaveBeenCalledWith(10_000)
  })

  it('does not wait for ever for the expense as it is now', async () => {
    await open('/conti/spesa/x1/modifica', { 'PUT /expenses/x1': failure(409, 'expense_changed') })
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap('Salva spesa')
    await screen.findByRole('alert')
    expect(fetch).toHaveBeenLastCalledWith('/api/expenses/x1', expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }))
  })

  it('keeps somebody this phone does not know yet', async () => {
    const shares = [{ memberId: 'm1', cents: 1000 }, { memberId: 'm7', cents: 1000 }, { memberId: 'm8', cents: 1000 }]
    const calls = await open('/conti/spesa/x2/modifica', {
      'GET /expenses/x2': { ...custom, paidBy: 'm8', shares }, 'PUT /expenses/x2': noContent,
    })
    expect(pressed('Per chi')).toEqual(['MMarta', 'QQualcuno', 'QQualcuno'])
    expect([pressed('Chi ha pagato'), pressed('Come si divide')]).toEqual([['QQualcuno'], ['In parti uguali']])
    type('Quanto (€)', '31')
    tap('Salva spesa')
    await vi.waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(1))
    expect(sent(calls, 'PUT')[0]!.body).toMatchObject({
      paidBy: 'm8', shares: [{ memberId: 'm1', cents: 1034 }, { memberId: 'm7', cents: 1033 }, { memberId: 'm8', cents: 1033 }],
    })
  })

  it.each([['x1', 'Sì, elimina'], ['x3', 'Sì, annulla']])('%s counts as deleted when it is gone already', async (id, button) => {
    await open(`/conti/spesa/${id}/elimina`, { [`DELETE /expenses/${id}`]: failure(404, 'expense_not_found') })
    tap(button)
    await vi.waitFor(() => expect(path()).toBe('/conti'))
  })

  it('says when it could not be deleted', async () => {
    // A 404 that is not about the expense.
    await open('/conti/spesa/x1/elimina', { 'DELETE /expenses/x1': failure(404, 'not_found') })
    tap('Sì, elimina')
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(path()).toBe('/conti/spesa/x1/elimina')
  })

  it('deletes after a confirmation', async () => {
    const calls = await open('/conti/spesa/x1', { 'DELETE /expenses/x1': noContent })
    tap('Elimina')
    expect(screen.getByText('Eliminare “Supermercato”?')).toBeTruthy()
    expect(sent(calls, 'DELETE')).toEqual([])
    tap('Sì, elimina')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'DELETE').map(({ route }) => route)).toEqual(['DELETE /expenses/x1'])
  })

  it('cancels a payment, which cannot be changed', async () => {
    const calls = await open('/conti/spesa/x3', { 'DELETE /expenses/x3': noContent })
    expect(headings()).toEqual(['Hai dato € 5,00 ad Anna'])
    expect(screen.queryByRole('button', { name: 'Modifica' })).toBeNull()
    tap('Annulla pagamento')
    expect(screen.getByText('Annullare questo pagamento?')).toBeTruthy()
    tap('Sì, annulla')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'DELETE').map(({ route }) => route)).toEqual(['DELETE /expenses/x3'])
  })

  it('does not open the form for a payment', async () => {
    await open('/conti/spesa/x3/modifica')
    expect(title()).toBe('Pagina non trovata')
  })

  it('says when the expense is gone', async () => {
    await open('/conti/spesa/x1', { 'GET /expenses/x1': failure(404, 'expense_not_found') })
    expect(screen.getByRole('alert').textContent).toMatch(/non c’è più/)
    tap('Vai ai conti')
    expect(path()).toBe('/conti')
  })
})

describe('settling up', () => {
  const SETTLE = 'POST /settlements'

  it('records the payment shown, after a confirmation', async () => {
    const calls = await open('/conti', { [SETTLE]: noContent })
    tap(/Segna come saldato/)
    expect(path()).toBe('/conti/salda/m1/m2')
    await screen.findByRole('button', { name: 'Sì, segna come saldato' })
    expect(headings()).toEqual(['Hai dato € 24,50 a Luca?'])
    tap('Sì, segna come saldato')
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    expect(sent(calls, 'POST')).toEqual([
      { route: SETTLE, body: { id: expect.stringMatching(/^[\w-]{36}$/), from: 'm1', to: 'm2', cents: 2450, date: '2026-12-26' } },
    ])
  })

  it('sends the same id when it is tapped again', async () => {
    const calls = await open('/conti/salda/m1/m2', { [SETTLE]: offline })
    const button = screen.getByRole('button', { name: 'Sì, segna come saldato' })
    fireEvent.click(button)
    fireEvent.click(button)
    await screen.findByRole('alert')
    expect(sent(calls, 'POST')).toHaveLength(1)
    tap('Sì, segna come saldato')
    await vi.waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2))
    expect(sent(calls, 'POST')[0]!.body).toEqual(sent(calls, 'POST')[1]!.body)
  })

  it.each([
    ['m2/m1', 'Luca ti ha dato € 15,00?'],
    ['m2/m3', 'Luca ha dato € 5,00 ad Anna?'],
  ])('asks about %s, whoever the debt is of', async (who, question) => {
    await open(`/conti/salda/${who}`, { [BALANCES]: many })
    expect(headings()).toEqual([question])
  })

  it('shows the debt as it is now when somebody else changed it', async () => {
    let answer: object = owing
    await open('/conti/salda/m1/m2', { [BALANCES]: () => Response.json(answer), [SETTLE]: failure(409, 'debt_changed') })
    answer = { ...owing, transfers: [{ from: 'm1', to: 'm2', cents: 100 }] }
    tap('Sì, segna come saldato')
    await vi.waitFor(() => expect(headings()).toEqual(['Hai dato € 1,00 a Luca?']))
    expect(screen.getByRole('alert').textContent).toMatch(/cambiato/)
  })

  it('says when there is no debt any more', async () => {
    await open('/conti/salda/m1/m2', { [BALANCES]: even })
    expect(headings()).toEqual(['Questo debito non c’è più'])
    tap('Vai ai conti')
    expect(path()).toBe('/conti')
  })
})

describe('a window left open on another family', () => {
  const paolo = { id: 'm9', name: 'Paolo', color: '#B03A2E', removed: false }
  const others = { member: paolo, family: { ...me.family, id: 'f2', name: 'Bianchi' }, members: [paolo] }

  it.each([
    ['/conti/nuova', 'Salva spesa', 'POST', '/expenses'],
    ['/conti/spesa/x1/modifica', 'Salva spesa', 'PUT', '/expenses/x1'],
    ['/conti/spesa/x1/elimina', 'Sì, elimina', 'DELETE', '/expenses/x1'],
    ['/conti/salda/m1/m2', 'Sì, segna come saldato', 'POST', '/settlements'],
  ])('%s says which family is on screen', async (address, button, method, route) => {
    await open(address, { [`${method} ${route}`]: noContent })
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap(button)
    await vi.waitFor(() => expect(path()).toBe('/conti'))
    const headers = expect.objectContaining({ 'X-Family-Id': 'f1' })
    expect(fetch).toHaveBeenCalledWith(`/api${route}`, expect.objectContaining({ method, headers }))
  })

  it.each([
    ['/conti', ['/expenses', '/balances']],
    ['/conti/saldi', ['/balances']],
    ['/conti/spesa/x1', ['/expenses/x1']],
  ])('%s says it also when it reads', async (address, routes) => {
    const real = vi.fn()
    const calls = stubApi({ 'GET /me': me, [LIST]: { expenses: [equal], next: null }, [BALANCES]: owing, 'GET /expenses/x1': equal })
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', (...args: Parameters<typeof fetch>) => (real(...args), answer(...args)))
    window.history.replaceState(null, '', address)
    render(<App />)
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(routes.length))
    for (const route of routes) expect(headersOf(real, route)).toEqual([{ 'X-Family-Id': 'f1' }])
  })

  it('starts over with the family of the phone when a change is refused', async () => {
    let current: object = me
    const calls = await open('/conti/nuova', { 'GET /me': () => Response.json(current), 'POST /expenses': failure(409, 'other_family') })
    type('Che cosa', 'Pane')
    current = others
    tap('Salva spesa')
    await vi.waitFor(() => expect(options('Chi ha pagato')).toEqual(['PPaolo']))
    expect([pressed('Chi ha pagato'), pressed('Per chi')]).toEqual([['PPaolo'], ['PPaolo']])
    expect(value('Che cosa')).toBe('')
    expect(sent(calls, 'POST')).toHaveLength(1)
  })

  it('reads the expenses again as soon as the family changes', async () => {
    let current: object = me
    let list: object = { expenses: [equal], next: null }
    await open('/conti', { 'GET /me': () => Response.json(current), [LIST]: () => Response.json(list) })
    current = others
    list = { expenses: [], next: null }
    await act(async () => void window.dispatchEvent(new Event(SESSION_CHANGED)))
    expect(await screen.findByText('Nessuna spesa')).toBeTruthy()
  })
})
