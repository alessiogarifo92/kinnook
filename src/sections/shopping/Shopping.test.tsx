import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App.tsx'
import { navigate } from '../../app/router.tsx'
import { failure, me, noContent, offline, signedOut, stubApi } from '../../test/api.ts'
import type { Item } from './list.ts'

const item = (id: string, name: string, change: Partial<Item> = {}): Item => ({
  id,
  name,
  qty: null,
  aisle: null,
  done: false,
  updatedAt: '2026-01-01T10:00:00.000Z',
  ...change,
})
const milk = item('i1', 'Latte', { qty: '2 litri', aisle: 'dairy_eggs' })
const apples = item('i2', 'Mele', { aisle: 'produce' })
const bread = item('i3', 'Pane')

type Routes = Parameters<typeof stubApi>[0]

async function open(routes: Routes, path = '/spesa') {
  const all: Routes = { 'GET /me': me, 'POST /items': noContent, ...routes }
  const calls = stubApi(all)
  window.history.replaceState(null, '', path)
  const view = render(<App />)
  await screen.findByRole('link', { name: 'La tua famiglia' })
  await act(async () => {})
  return { calls, routes: all, ...view }
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const headings = () => within(screen.getByRole('main')).getAllByRole('heading').map((h) => h.textContent)
const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent)
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

afterEach(() => void vi.useRealTimers())

describe('states', () => {
  it('loading', async () => {
    await open({ 'GET /items': () => new Promise(() => {}) })
    expect(title()).toBe('Spesa')
    expect(screen.getByRole('status').textContent).toBe('Un momento…')
    expect(screen.getByRole('button', { name: 'Aggiungi prodotto' })).toBeTruthy()
  })

  it('empty', async () => {
    await open({ 'GET /items': [] })
    expect(headings()).toEqual(['La lista è vuota'])
  })

  it('a plain list, without aisles', async () => {
    await open({ 'GET /items': [bread, item('i4', 'Uova', { qty: '6' })] })
    expect(headings()).toEqual(['2 da comprare'])
    expect(rows()).toEqual(['Pane', 'Uova6'])
  })

  it('a list by aisle, with what was already taken at the end', async () => {
    await open({ 'GET /items': [bread, milk, apples, item('i4', 'Sale', { done: true })] })
    expect(headings()).toEqual(['3 da comprare', 'Frutta e verdura', 'Latte e uova', 'Altro', 'Già presi'])
    expect(rows()).toEqual(['Mele', 'Latte2 litri', 'Pane', 'Sale'])
    expect(box(/Sale/).checked).toBe(true)
  })

  it('everything taken', async () => {
    await open({ 'GET /items': [item('i4', 'Sale', { done: true })] })
    expect(headings()).toEqual(['Tutto preso', 'Già presi'])
  })

  it('offline with a saved list', async () => {
    const first = await open({ 'GET /items': [bread] })
    first.unmount()
    await open({ 'GET /items': offline })
    expect(rows()).toEqual(['Pane'])
    expect(screen.getByRole('alert').textContent).toMatch(/senza connessione.*appena torna la rete/)
  })

  it('offline without a saved list', async () => {
    await open({ 'GET /items': offline })
    expect(headings()).toEqual(['La lista non è ancora arrivata'])
    expect(screen.queryByText('La lista è vuota')).toBeNull()
    expect(screen.getByRole('alert').textContent).toMatch(/senza connessione/)
  })

  it('an item added before the list arrived: no count of a list that is not known', async () => {
    await open({ 'GET /items': failure(500, 'internal_error') }, '/spesa/nuovo')
    type('Prodotto', 'Pane')
    await tap('Aggiungi alla lista')
    await act(async () => void fireEvent.click(screen.getByRole('link', { name: 'Indietro' })))
    expect(headings()).toEqual(['La lista non è ancora arrivata'])
    expect(rows()).toEqual(['Pane'])
    await tap('Togli Pane')
    expect(headings()).toEqual(['La lista non è ancora arrivata'])
    expect(rows()).toEqual([])
  })

  it('changes that do not leave, while the list is read', async () => {
    await open({ 'GET /items': [bread], 'PATCH /items/i3': failure(500, 'internal_error') })
    await act(async () => void fireEvent.click(box(/Pane/)))
    expect(screen.getByRole('alert').textContent).toMatch(/modifiche.*non sono ancora partite/)
  })

  it('a server error, until it is over', async () => {
    const { routes } = await open({ 'GET /items': failure(500, 'internal_error') })
    expect(screen.getByRole('alert').textContent).toMatch(/non si aggiorna/)
    routes['GET /items'] = [bread]
    await act(async () => void fireEvent(window, new Event('online')))
    expect(rows()).toEqual(['Pane'])
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('check-off', () => {
  it('counts at once, keeps the rows still for a moment, then moves the item to the end', async () => {
    const { calls } = await open({ 'GET /items': [apples, bread], 'PATCH /items/i2': offline })
    // Only now: `open` waits with the real ones.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.click(box(/Mele/))
    expect(headings()[0]).toBe('1 da comprare')
    expect(rows()).toEqual(['Mele', 'Pane'])
    // The next tap starts the wait again.
    await act(async () => void vi.advanceTimersByTime(1500))
    fireEvent.click(box(/Pane/))
    await act(async () => void vi.advanceTimersByTime(1500))
    expect(headings()).toEqual(['Tutto preso', 'Frutta e verdura', 'Altro'])
    await act(async () => void vi.advanceTimersByTime(500))
    expect(headings()).toEqual(['Tutto preso', 'Già presi'])
    expect(calls).toContainEqual({ route: 'PATCH /items/i2', body: { done: true, at: expect.any(String) } })
  })

  it('is undone by a second tap', async () => {
    const { calls } = await open({ 'GET /items': [{ ...bread, done: true }], 'PATCH /items/i3': noContent })
    fireEvent.click(box(/Pane/))
    expect(box(/Pane/).checked).toBe(false)
    expect(headings()).toEqual(['1 da comprare'])
    await vi.waitFor(() =>
      expect(calls).toContainEqual({ route: 'PATCH /items/i3', body: { done: false, at: expect.any(String) } }),
    )
  })
})

describe('delete', () => {
  it('can be undone: the same product comes back as a new item', async () => {
    const { calls } = await open({ 'GET /items': [{ ...milk, done: true }], 'DELETE /items/i1': noContent })
    await tap('Togli Latte')
    expect(screen.getByText('Latte tolto dalla lista.')).toBeTruthy()
    await tap('Annulla')
    expect(screen.queryByText('Latte tolto dalla lista.')).toBeNull()
    await vi.waitFor(() => expect(calls.map(({ route }) => route)).toContain('POST /items'))
    const { body } = calls.find(({ route }) => route === 'POST /items')! as { body: { id: string } }
    expect(body).toMatchObject({ name: 'Latte', qty: '2 litri', aisle: 'dairy_eggs' })
    expect(body.id).not.toBe('i1')
    // It had been taken already, and still is.
    await vi.waitFor(() => expect(calls.map(({ route }) => route)).toContain(`PATCH /items/${body.id}`))
  })

  it('drops the offer to undo when something else is done', async () => {
    await open({ 'GET /items': [milk, bread], 'DELETE /items/i1': offline })
    await tap('Togli Latte')
    expect(rows()).toEqual(['Pane'])
    fireEvent.click(box(/Pane/))
    expect(screen.queryByRole('button', { name: 'Annulla' })).toBeNull()
  })
})

describe('new item', () => {
  const field = () => screen.getByLabelText<HTMLInputElement>('Prodotto')

  it('is added with its aisle, and leaves the form ready for the next one', async () => {
    const { calls } = await open({ 'GET /items': [] })
    await tap('Aggiungi prodotto')
    expect(title()).toBe('Nuovo prodotto')
    type('Prodotto', '  Latte  intero ')
    type('Quantità (facoltativa)', '2 litri')
    await tap('Carne e pesce')
    await tap('Latte e uova')
    expect(screen.getByRole('button', { name: 'Carne e pesce', pressed: false })).toBeTruthy()
    await tap('Aggiungi alla lista')

    expect(calls).toContainEqual({
      route: 'POST /items',
      body: { id: expect.any(String), name: 'Latte intero', qty: '2 litri', aisle: 'dairy_eggs', at: expect.any(String) },
    })
    expect(screen.getByRole('status').textContent).toBe('Latte intero è in lista.')
    expect(field().value).toBe('')
    expect(document.activeElement).toBe(field())
    expect(screen.queryByRole('button', { pressed: true })).toBeNull()

    type('Prodotto', 'Pane')
    await tap('Aggiungi alla lista')
    expect(calls).toContainEqual({ route: 'POST /items', body: expect.objectContaining({ name: 'Pane', qty: null, aisle: null }) })
  })

  it('needs a name', async () => {
    const { calls } = await open({ 'GET /items': [] }, '/spesa/nuovo')
    type('Prodotto', '   ')
    await tap('Aggiungi alla lista')
    expect(screen.getByRole('alert').textContent).toMatch(/Scrivi il nome del prodotto/)
    expect(calls.map(({ route }) => route)).not.toContain('POST /items')
  })

  it('takes an aisle back with a second tap', async () => {
    await open({ 'GET /items': [] }, '/spesa/nuovo')
    await tap('Panetteria')
    await tap('Panetteria')
    expect(screen.queryByRole('button', { pressed: true })).toBeNull()
  })

  it('works without a connection', async () => {
    await open({ 'GET /items': offline, 'POST /items': offline }, '/spesa/nuovo')
    type('Prodotto', 'Pane')
    await tap('Aggiungi alla lista')
    await act(async () => void fireEvent.click(screen.getByRole('link', { name: 'Indietro' })))
    expect(rows()).toEqual(['Pane'])
  })
})

it('has no other pages', async () => {
  await open({ 'GET /items': [] }, '/spesa/altro')
  expect(title()).toBe('Pagina non trovata')
})

it('explains a change that the server refused', async () => {
  await open({ 'GET /items': [], 'POST /items': failure(400, 'invalid_quantity') }, '/spesa/nuovo')
  type('Prodotto', 'Pane')
  await tap('Aggiungi alla lista')
  expect(screen.getByRole('alert').textContent).toMatch(/quantità più corta/)
})

it('deletes the list from the phone when the session ends', async () => {
  const { routes } = await open({ 'GET /items': [bread] })
  expect(localStorage.getItem('kinnook.items.f1')).toContain('Pane')
  routes['GET /items'] = signedOut
  routes['GET /me'] = signedOut
  await act(async () => void fireEvent(window, new Event('online')))
  expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
  expect(localStorage.getItem('kinnook.items.f1')).toBeNull()
})

describe('a phone that changes family', () => {
  const others = { ...me, family: { ...me.family, id: 'f2', name: 'Bianchi' } }
  const lists = () => Object.keys(localStorage).filter((key) => key.startsWith('kinnook.items.'))

  it('forgets the list and the waiting changes of the family it left', async () => {
    const { calls } = await open({
      'GET /items': [bread],
      'PATCH /items/i3': offline,
      'POST /join/preview': { family: 'Bianchi', member: null },
      'POST /join': others,
    })
    await act(async () => void fireEvent.click(box(/Pane/)))
    expect(lists()).toEqual(['kinnook.items.f1'])
    calls.length = 0
    act(() => navigate(`/entra#${'a'.repeat(43)}`))
    fireEvent.change(await screen.findByLabelText('Il tuo nome'), { target: { value: 'Marta' } })
    await screen.findByRole('button', { name: 'Entra in famiglia' })
    await tap('Entra in famiglia')
    act(() => navigate('/spesa'))
    expect(lists().filter((key) => key !== 'kinnook.items.f2')).toEqual([])
    expect(calls.map(({ route }) => route)).not.toContain('PATCH /items/i3')
  })

  it('in another window follows it here', async () => {
    const { routes } = await open({ 'GET /items': [bread] })
    routes['GET /me'] = others
    let refused = 0
    routes['GET /items'] = () => (refused++ === 0 ? failure(409, 'other_family')() : Response.json([milk]))
    // The next read, without the refresh of the session that comes with it.
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => void fireEvent.click(box(/Pane/)))
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)))
    expect(rows()).toEqual(['Latte2 litri'])
    expect(lists()).toEqual(['kinnook.items.f2'])
    vi.restoreAllMocks()
  })
})
