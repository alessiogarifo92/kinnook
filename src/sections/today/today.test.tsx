import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App.tsx'
import { failure, hanging, me, offline, stubApi } from '../../test/api.ts'

type Routes = Parameters<typeof stubApi>[0]

// Saturday 26 December 2026, 10:00 in Rome.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:00:00Z') }))
afterEach(() => void vi.useRealTimers())

const EVENTS = 'GET /events?from=2026-12-26&to=2026-12-26'
const event = { eventId: 'e1', date: '2026-12-26', title: 'Dentista', time: '12:45', repeats: false, memberIds: ['m2'] }
const item = { id: 'i1', name: 'Latte', qty: null, aisle: null, done: false, updatedAt: '2026-01-01T10:00:00.000Z' }
const settled = { balances: [{ memberId: 'm1', cents: 0 }, { memberId: 'm2', cents: 0 }], transfers: [] }
const owing = { ...settled, transfers: [{ from: 'm1', to: 'm2', cents: 2450 }] }
const recipe = { id: 'r1', title: 'Pasta alla Norma', servings: 4 }

const full: Routes = {
  'GET /me': me,
  [EVENTS]: { occurrences: [{ ...event, eventId: 'e0', title: 'Mercato', time: '09:30', memberIds: ['m1', 'm2'] }, event] },
  'GET /items': [item, { ...item, id: 'i2' }, { ...item, id: 'i3', done: true }],
  'GET /balances': owing,
  'GET /recipes': [recipe],
}
const empty: Routes = { ...full, [EVENTS]: { occurrences: [] }, 'GET /items': [], 'GET /balances': settled, 'GET /recipes': [] }
const pending = () => new Promise<Response>(() => {})

async function open(routes: Routes) {
  const calls = stubApi(routes)
  const view = render(<App />)
  await screen.findByRole('link', { name: 'La tua famiglia' })
  await act(async () => {})
  return { calls, ...view }
}
const main = () => within(screen.getByRole('main'))
const headings = () => main().getAllByRole('heading').map((h) => h.textContent)
const rows = () => main().queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])
const waiting = () => screen.queryAllByRole('status').length

it('shows the events of today and what not to forget, each with its link', async () => {
  await open(full)
  expect(headings()).toEqual(['Sabato 26 dicembre', 'Da non dimenticare', 'Idea per oggi'])
  expect(rows()).toEqual([
    ['09:30MercatoTutti', '/agenda/evento/e0/2026-12-26'],
    ['12:45DentistaLuca', '/agenda/evento/e1/2026-12-26'],
    ['2 cose da comprareApri spesa', '/spesa'],
    ['Devi €\u00a024,50 a LucaApri conti', '/conti'],
    ['Pasta alla NormaApri ricetta', '/ricette/r1'],
  ])
  expect(waiting()).toBe(0)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('gives each reminder the color and the icon of the section it opens', async () => {
  await open(full)
  const reminders = main().getAllByRole('link').slice(2)
  expect(reminders.map((row) => row.dataset.section)).toEqual(['shopping', 'expenses', 'recipes'])
  const tabs = within(screen.getByRole('navigation', { name: 'Sezioni' }))
  expect(reminders.map((row) => row.firstElementChild!.outerHTML)).toEqual(
    ['Spesa', 'Conti', 'Ricette'].map((name) => tabs.getByRole('link', { name }).firstElementChild!.outerHTML),
  )
})

it('says so when there is nothing to do, and has no recipe row without recipes', async () => {
  await open(empty)
  expect(headings()).toEqual(['Sabato 26 dicembre', 'Spesa e conti'])
  expect(screen.getByText('Nessun impegno.')).toBeTruthy()
  expect(rows()).toEqual([
    ['Niente da comprareApri spesa', '/spesa'],
    ['Sei in pariApri conti', '/conti'],
  ])
})

const owed = { ...settled, transfers: [{ from: 'm2', to: 'm1', cents: 500 }] }
const others = { ...settled, transfers: [{ from: 'm2', to: 'm3', cents: 500 }] }
it.each<[string, Routes, string]>([
  ['something is to buy', { 'GET /items': [item] }, 'Da non dimenticare'],
  ['the member owes', { 'GET /balances': owing }, 'Da non dimenticare'],
  ['somebody owes the member', { 'GET /balances': owed }, 'Da non dimenticare'],
  ['the list is late', { 'GET /items': pending }, 'Da non dimenticare'],
  ['the balance is late', { 'GET /balances': pending }, 'Da non dimenticare'],
  ['the list is missing', { 'GET /items': offline }, 'Da non dimenticare'],
  ['the balance is missing', { 'GET /balances': offline }, 'Da non dimenticare'],
  ['only others owe each other', { 'GET /balances': others }, 'Spesa e conti'],
  ['everything is bought', { 'GET /items': [{ ...item, done: true }] }, 'Spesa e conti'],
  ['only the recipes are late', { 'GET /recipes': pending }, 'Spesa e conti'],
])('when %s, names the reminders accordingly', async (_, routes, title) => {
  await open({ ...empty, ...routes })
  expect(headings()).toEqual(['Sabato 26 dicembre', title])
})

it('counts one thing as one, and has a row for each debt', async () => {
  const transfers = [...owing.transfers, { from: 'm3', to: 'm1', cents: 500 }, { from: 'm3', to: 'm2', cents: 100 }]
  await open({ ...full, 'GET /items': [item], 'GET /balances': { ...settled, transfers } })
  expect(rows().slice(2, 5).map(([text]) => text)).toEqual([
    '1 cosa da comprareApri spesa', 'Devi €\u00a024,50 a LucaApri conti', 'Anna ti deve €\u00a05,00Apri conti',
  ])
})

it('suggests another recipe the day after, the same one on every phone', async () => {
  const recipes = ['Uno', 'Due', 'Tre'].map((title, i) => ({ ...recipe, id: `r${i}`, title }))
  const { unmount } = await open({ ...full, 'GET /recipes': recipes })
  const suggested = () => rows().at(-1)![0]
  const first = suggested()
  unmount()
  const again = await open({ ...full, 'GET /recipes': recipes })
  expect(suggested()).toBe(first)
  again.unmount()
  vi.setSystemTime(new Date('2026-12-27T09:00:00Z'))
  await open({ ...full, 'GET /events?from=2026-12-27&to=2026-12-27': { occurrences: [] }, 'GET /recipes': recipes })
  expect(headings()[0]).toBe('Domenica 27 dicembre')
  expect(suggested()).toMatch(/^(Uno|Due|Tre)Apri ricetta$/)
  expect(suggested()).not.toBe(first)
})

it('adds an event with one tap', async () => {
  await open(full)
  fireEvent.click(screen.getByRole('button', { name: 'Aggiungi evento' }))
  expect(window.location.pathname).toBe('/agenda/nuovo')
})

it('waits for each part by itself', async () => {
  await open({ ...full, [EVENTS]: pending })
  expect(waiting()).toBe(1)
  expect(screen.queryByText('Nessun impegno.')).toBeNull()
  expect(rows()).toHaveLength(3)
})

it('shows what arrived when a part is late', async () => {
  await open({ ...full, 'GET /balances': pending })
  expect(waiting()).toBe(1)
  expect(rows()).toHaveLength(4)
})

it('has no title over nothing while only the recipes are on their way', async () => {
  await open({ ...empty, 'GET /items': offline, 'GET /balances': offline, 'GET /recipes': pending })
  expect(headings()).toEqual(['Sabato 26 dicembre'])
  expect(waiting()).toBe(1)
})

it('shows the recipe in its own group when the rest is missing', async () => {
  await open({ ...full, 'GET /items': offline, 'GET /balances': offline })
  expect(headings()).toEqual(['Sabato 26 dicembre', 'Idea per oggi'])
})

it.each(['events', 'items', 'balances', 'recipes'])('says that the %s are missing, and tries only those again', async (name) => {
  const route = Object.keys(full).find((key) => key.startsWith(`GET /${name}`))!
  const routes = { ...full, [route]: failure(500, 'internal_error') }
  const { calls } = await open(routes)
  expect(screen.getByRole('alert').textContent).toMatch(/Qualcosa non ha funzionato/)
  expect(screen.queryByText('Nessun impegno.')).toBeNull()
  expect(waiting()).toBe(0)

  routes[route] = full[route]!
  calls.length = 0
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Riprova' })))
  expect(calls.map((call) => call.route)).toEqual([route])
  expect(screen.queryByRole('alert')).toBeNull()
  expect(rows()).toHaveLength(5)
})

it('offers to try again when the answers never arrive', async () => {
  const ends: AbortController[] = []
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    ends.push(new AbortController())
    return ends.at(-1)!.signal
  })
  try {
    await open({ 'GET /me': me, [EVENTS]: hanging, 'GET /items': hanging, 'GET /balances': hanging, 'GET /recipes': hanging })
    expect(waiting()).toBe(2)
    await act(async () => ends.forEach((end) => end.abort()))
    expect(waiting()).toBe(0)
    expect(screen.getByRole('button', { name: 'Riprova' })).toBeTruthy()
  } finally {
    timeout.mockRestore()
  }
})

it('has no title over nothing when all that arrived is that there are no recipes', async () => {
  await open({ ...empty, 'GET /items': offline, 'GET /balances': offline })
  expect(headings()).toEqual(['Sabato 26 dicembre'])
  expect(screen.getByRole('alert')).toBeTruthy()
})

it('offline, opens with the list saved on the phone and one message', async () => {
  const { unmount } = await open(full)
  unmount()
  await open({ 'GET /me': offline, [EVENTS]: offline, 'GET /items': offline, 'GET /balances': offline, 'GET /recipes': offline })
  expect(rows()).toEqual([['2 cose da comprareApri spesa', '/spesa']])
  expect(screen.getAllByRole('alert')).toHaveLength(1)
})

it('offline without anything saved but the family, says it once', async () => {
  const { unmount } = await open({ 'GET /me': me })
  unmount()
  await open({ 'GET /me': offline, [EVENTS]: offline, 'GET /items': offline, 'GET /balances': offline, 'GET /recipes': offline })
  expect(headings()).toEqual(['Sabato 26 dicembre'])
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([expect.stringMatching(/senza connessione/)])
  expect(rows()).toEqual([])
})
