import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_CHANGED } from '../../lib/api.ts'
import { failure, noContent, offline, signedOut, stubApi } from '../../test/api.ts'
import type { Item } from './list.ts'
import { createListStore, forgetLists, POLL_MS } from './store.ts'

const milk: Item = { id: 'i1', name: 'Latte', qty: null, aisle: null, done: false, updatedAt: '2026-01-01T10:00:00.000Z' }
const bread: Item = { ...milk, id: 'i2', name: 'Pane' }

type Routes = Parameters<typeof stubApi>[0]
const stops: (() => void)[] = []

/** A started store, as after the app opened. `watch` is what the shopping screen does. */
function open(routes: Routes, { watch = true, familyId = 'f1' } = {}) {
  const calls = stubApi(routes)
  const store = createListStore(familyId)
  stops.push(store.start())
  if (watch) stops.push(store.watch())
  const shown = () => store.getSnapshot().items.map(({ name, done }) => (done ? `${name} ✓` : name))
  const sent = () => calls.map(({ route }) => route).filter((route) => route !== 'GET /items')
  return { store, calls, shown, sent }
}
const settle = () => vi.advanceTimersByTimeAsync(0)
const poll = () => vi.advanceTimersByTimeAsync(POLL_MS)
function setVisible(visible: boolean) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden')
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-01-02T10:00:00.000Z') }))
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('polling', () => {
  it('shows the changes of others within 5 seconds', async () => {
    expect(POLL_MS).toBeLessThan(5000)
    const routes: Routes = { 'GET /items': [milk] }
    const { store, shown } = open(routes)
    expect(store.getSnapshot()).toMatchObject({ items: [], loaded: false })
    await settle()
    expect(store.getSnapshot().loaded).toBe(true)
    expect(shown()).toEqual(['Latte'])
    routes['GET /items'] = [milk, bread]
    await poll()
    expect(shown()).toEqual(['Latte', 'Pane'])
  })

  it('stops while the app is hidden and starts again at once when it is back', async () => {
    const { calls } = open({ 'GET /items': [] })
    await settle()
    setVisible(false)
    await vi.advanceTimersByTimeAsync(10 * POLL_MS)
    expect(calls).toHaveLength(1)
    setVisible(true)
    await settle()
    expect(calls).toHaveLength(2)
  })

  it('reads less often for a screen that asks so, but sends changes and serves the list as always', async () => {
    const { store, calls } = open({ 'GET /items': [], 'POST /items': noContent }, { watch: false })
    const reads = () => calls.filter(({ route }) => route === 'GET /items').length
    const leave = store.watch(60_000)
    await settle()
    expect(reads()).toBe(1)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(reads()).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(reads()).toBe(2)

    // The shopping list opens: at once, then at its own pace.
    leave()
    stops.push(store.watch())
    await settle()
    expect(reads()).toBe(3)
    await poll()
    expect(reads()).toBe(4)
  })

  it('does nothing on the other screens', async () => {
    const { calls } = open({ 'GET /items': [] }, { watch: false })
    await poll()
    expect(calls).toEqual([])
  })
})

describe('changes', () => {
  it('shows at once and are sent, each with its time', async () => {
    const { store, calls, shown } = open({
      'GET /items': [milk, bread],
      'POST /items': noContent,
      'PATCH /items/i1': noContent,
      'DELETE /items/i2': noContent,
    })
    await settle()
    calls.length = 0
    store.check('i1', true)
    store.remove('i2')
    const id = store.add({ name: 'Uova', qty: '6', aisle: 'dairy_eggs' })
    expect(shown()).toEqual(['Latte ✓', 'Uova'])
    await settle()
    const at = '2026-01-02T10:00:00.000Z'
    expect(calls).toEqual([
      { route: 'PATCH /items/i1', body: { done: true, at } },
      { route: 'DELETE /items/i2', body: undefined },
      { route: 'POST /items', body: { id, name: 'Uova', qty: '6', aisle: 'dairy_eggs', at } },
      { route: 'GET /items', body: undefined },
    ])
  })

  it('are not undone by an answer that was already on its way', async () => {
    let answer: (response: Response) => void = () => {}
    const { store, shown } = open({
      'GET /items': () => new Promise<Response>((resolve) => (answer = resolve)),
      'PATCH /items/i1': () => new Promise(() => {}),
    })
    await settle()
    answer(Response.json([milk]))
    await settle()
    await poll()
    store.check('i1', true)
    answer(Response.json([milk]))
    await settle()
    expect(shown()).toEqual(['Latte ✓'])
  })

  it('give way to a newer one made on another phone', async () => {
    const routes: Routes = { 'GET /items': [milk], 'PATCH /items/i1': offline }
    const { store, shown } = open(routes)
    await settle()
    store.check('i1', true)
    await settle()
    routes['PATCH /items/i1'] = noContent
    routes['GET /items'] = [{ ...milk, updatedAt: '2026-01-02T10:00:01.000Z' }]
    await poll()
    expect(shown()).toEqual(['Latte'])
  })

  it('are sent also after leaving the shopping screen', async () => {
    const routes: Routes = { 'POST /items': offline }
    const { store, sent } = open(routes, { watch: false })
    store.add({ name: 'Uova', qty: null, aisle: null })
    await settle()
    routes['POST /items'] = noContent
    await poll()
    expect(sent()).toEqual(['POST /items', 'POST /items'])
    await poll()
    expect(sent()).toHaveLength(2)
  })
})

describe('without a connection', () => {
  const down: Routes = { 'GET /items': offline, 'POST /items': offline, 'PATCH /items/i1': offline, 'DELETE /items/i2': offline }

  it('opens the saved list, queues, and replays in order after a restart', async () => {
    const first = open({ 'GET /items': [milk, bread] })
    await settle()
    stops.splice(0).forEach((stop) => stop())

    const second = open({ ...down })
    expect(second.shown()).toEqual(['Latte', 'Pane'])
    await settle()
    expect(second.store.getSnapshot().problem).toBe('offline')
    second.store.check('i1', true)
    second.store.remove('i2')
    second.store.add({ name: 'Uova', qty: null, aisle: null })
    await settle()
    expect(second.shown()).toEqual(['Latte ✓', 'Uova'])
    expect(second.sent()).not.toContain('POST /items')
    stops.splice(0).forEach((stop) => stop())
    expect(first.shown()).toEqual(['Latte', 'Pane'])

    const routes: Routes = { ...down }
    const third = open(routes)
    expect(third.shown()).toEqual(['Latte ✓', 'Uova'])
    await settle()
    third.calls.length = 0
    Object.assign(routes, { 'POST /items': noContent, 'PATCH /items/i1': noContent, 'DELETE /items/i2': noContent, 'GET /items': [] })
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(third.calls.map(({ route }) => route)).toEqual(['PATCH /items/i1', 'DELETE /items/i2', 'POST /items', 'GET /items'])
    expect(third.store.getSnapshot()).toMatchObject({ items: [], problem: null })
  })

  it('sends again, unchanged, a change whose answer was lost', async () => {
    const routes: Routes = { 'GET /items': [], 'POST /items': offline }
    const { store, calls } = open(routes)
    await settle()
    store.add({ name: 'Uova', qty: null, aisle: null })
    await settle()
    routes['POST /items'] = noContent
    await poll()
    const [lost, again] = calls.filter(({ route }) => route === 'POST /items')
    expect(again).toEqual(lost)
  })

  it('lets a phone that never saw the list add to it', async () => {
    const { store, shown } = open({ ...down })
    await settle()
    expect(store.getSnapshot()).toMatchObject({ items: [], loaded: false, problem: 'offline' })
    store.add({ name: 'Uova', qty: null, aisle: null })
    expect(shown()).toEqual(['Uova'])
  })

  it('gives up on a call that hangs, and tries again', async () => {
    const hanging = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(hanging.signal)
    const { store, shown } = open({ 'GET /items': [] })
    await settle()
    stubHanging()
    await poll()
    expect(store.getSnapshot().problem).toBeNull()
    expect(timeout).toHaveBeenLastCalledWith(10_000)
    hanging.abort()
    await settle()
    expect(store.getSnapshot().problem).toBe('offline')
    timeout.mockRestore()
    stubApi({ 'GET /items': [milk] })
    await poll()
    expect(shown()).toEqual(['Latte'])
    expect(store.getSnapshot().problem).toBeNull()
  })
})

/** A network where nothing answers: a call ends only when its signal says so. */
function stubHanging() {
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) =>
    new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))),
  )
}

describe('before the first answer of the server', () => {
  const eggs = { name: 'Uova', qty: null, aisle: null }

  it('keeps showing an item that was sent while the list still cannot be read', async () => {
    const routes: Routes = { 'GET /items': failure(500, 'internal_error'), 'POST /items': noContent }
    const { store, shown, sent } = open(routes)
    await settle()
    store.add(eggs)
    await settle()
    expect(sent()).toEqual(['POST /items'])
    expect(shown()).toEqual(['Uova'])
    expect(store.getSnapshot()).toMatchObject({ loaded: false, unsent: false })
    routes['GET /items'] = [milk]
    await poll()
    expect(shown()).toEqual(['Latte'])
    expect(store.getSnapshot().loaded).toBe(true)
  })

  it('does not take adding and deleting for a list that is known to be empty', async () => {
    const { store, shown } = open({ 'GET /items': offline, 'POST /items': offline })
    store.remove(store.add(eggs))
    expect(shown()).toEqual([])
    expect(store.getSnapshot().loaded).toBe(false)
  })
})

describe('answers that are not the expected ones', () => {
  it.each([
    ['a server error', failure(500, 'internal_error')],
    ['a page of a public Wi-Fi', () => new Response('<!doctype html>')],
    ['something that is not a list', () => Response.json({})],
  ])('%s keeps the list and is retried', async (_, answer) => {
    const routes: Routes = { 'GET /items': [milk] }
    const { store, shown } = open(routes)
    await settle()
    routes['GET /items'] = answer
    await poll()
    expect(shown()).toEqual(['Latte'])
    expect(store.getSnapshot().problem).toBe('error')
    routes['GET /items'] = [milk]
    await poll()
    expect(store.getSnapshot().problem).toBeNull()
  })

  it('a refused change is dropped and reported, and does not stop the others', async () => {
    const routes: Routes = { 'GET /items': [], 'POST /items': failure(400, 'invalid_quantity') }
    const { store, shown, sent } = open(routes)
    await settle()
    store.add({ name: 'Uova', qty: 'x', aisle: null })
    await settle()
    expect(shown()).toEqual([])
    expect(store.getSnapshot().refused).toMatchObject({ code: 'invalid_quantity' })
    await poll()
    expect(sent()).toHaveLength(1)
    routes['POST /items'] = noContent
    store.add({ name: 'Uova', qty: null, aisle: null })
    expect(store.getSnapshot().refused).toBeNull()
  })

  it.each([
    ['an answer of something that is not the Worker', () => new Response('<h1>Bad request</h1>', { status: 400 })],
    ['a 400 without a code', () => Response.json({}, { status: 400 })],
    ['a 403', failure(403, 'wrong_origin')],
    ['a 404', failure(404, 'not_found')],
    ['a 429', failure(429, 'too_many_attempts')],
    ['a server error', failure(500, 'internal_error')],
  ])('%s does not drop a change, and does not stop the reads', async (_, answer) => {
    const routes: Routes = { 'GET /items': [milk], 'POST /items': answer }
    const { store, shown, sent } = open(routes)
    await settle()
    store.add({ name: 'Uova', qty: null, aisle: null })
    store.check('i1', true)
    routes['GET /items'] = [milk, bread]
    await settle()
    expect(shown()).toEqual(['Latte ✓', 'Pane', 'Uova'])
    expect(store.getSnapshot()).toMatchObject({ refused: null, problem: 'unsent', unsent: true })
    // In order: what comes after waits too.
    expect(sent()).toEqual(['POST /items'])
    Object.assign(routes, { 'POST /items': noContent, 'PATCH /items/i1': noContent })
    await poll()
    expect(sent()).toEqual(['POST /items', 'POST /items', 'PATCH /items/i1'])
    expect(store.getSnapshot()).toMatchObject({ problem: null, unsent: false })
  })

  it.each([
    ['ended', signedOut],
    ['belongs to another family', failure(409, 'other_family')],
  ])('a session that %s is reported, and the changes wait', async (_, answer) => {
    const changed = vi.fn()
    window.addEventListener(SESSION_CHANGED, changed)
    const routes: Routes = { 'GET /items': [milk], 'PATCH /items/i1': answer }
    const { store, calls, shown } = open(routes)
    await settle()
    calls.length = 0
    store.check('i1', true)
    await settle()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(calls.map(({ route }) => route)).toEqual(['PATCH /items/i1'])
    // It may have been the late answer of an older session: the store goes on until it is stopped.
    routes['PATCH /items/i1'] = noContent
    routes['GET /items'] = [{ ...milk, done: true }]
    await poll()
    expect(store.getSnapshot()).toMatchObject({ problem: null, unsent: false })
    expect(shown()).toEqual(['Latte ✓'])
    window.removeEventListener(SESSION_CHANGED, changed)
  })
})

it('says in every call which family it is for', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => (init!.method === 'GET' ? Response.json([milk]) : noContent()))
  const { store } = open({})
  vi.stubGlobal('fetch', fetch)
  store.check('i1', true)
  store.add({ name: 'Uova', qty: null, aisle: null })
  store.remove('i1')
  await poll()
  expect(new Set(fetch.mock.calls.map(([, init]) => init!.method))).toEqual(new Set(['GET', 'POST', 'PATCH', 'DELETE']))
  for (const [, init] of fetch.mock.calls) expect(new Headers(init!.headers).get('X-Family-Id')).toBe('f1')
})

it('dates a change by the clock of the server when the one of the phone is ahead', async () => {
  const SERVER_TIME = 'Fri, 02 Jan 2026 09:00:00 GMT'
  const routes: Routes = {
    'GET /items': () => Response.json([milk], { headers: { Date: SERVER_TIME } }),
    'PATCH /items/i1': failure(500, 'internal_error'),
  }
  const { store, calls } = open(routes)
  await settle()
  store.check('i1', true)
  await settle()
  await poll()
  const sent = calls.filter(({ route }) => route === 'PATCH /items/i1')
  expect(sent.length).toBeGreaterThan(1)
  // The phone says 10:00. Sending it again does not change its time.
  for (const { body } of sent) expect(body).toEqual({ done: true, at: '2026-01-02T09:00:00.000Z' })
  // Leaves the clock as the other tests expect it.
  routes['GET /items'] = () => Response.json([milk], { headers: { Date: new Date().toUTCString() } })
  await poll()
})

describe('flush', () => {
  const eggs = { name: 'Uova', qty: null, aisle: null }

  it('sends what is waiting and tells that nothing is left', async () => {
    const routes: Routes = { 'POST /items': offline }
    const { store, sent } = open(routes, { watch: false })
    store.add(eggs)
    store.add(eggs)
    await settle()
    routes['POST /items'] = noContent
    expect(await store.flush()).toBe(true)
    expect(sent()).toHaveLength(3)
    expect(await store.flush()).toBe(true)
    expect(sent()).toHaveLength(3)
  })

  it('waits for the exchange that is going on', async () => {
    let answer: (response: Response) => void = () => {}
    const { store, sent } = open({ 'POST /items': () => new Promise<Response>((resolve) => (answer = resolve)) }, { watch: false })
    store.add(eggs)
    const flushed = store.flush()
    answer(noContent())
    expect(await flushed).toBe(true)
    expect(sent()).toHaveLength(1)
  })

  it.each([['offline', offline], ['a server error', failure(500, 'internal_error')]])('tells that something is left: %s', async (_, answer) => {
    const { store } = open({ 'POST /items': answer }, { watch: false })
    store.add(eggs)
    await settle()
    expect(await store.flush()).toBe(false)
  })

  it('counts the changes of another window of the same phone', async () => {
    const routes: Routes = { 'POST /items': offline }
    const one = open(routes, { watch: false })
    const two = open(routes, { watch: false })
    one.store.add(eggs)
    await settle()
    expect(await two.store.flush()).toBe(false)
  })
})

describe('the copy on the device', () => {
  it('belongs to one family', async () => {
    open({ 'GET /items': [milk] })
    await settle()
    expect(open({ 'GET /items': offline }, { familyId: 'f2' }).store.getSnapshot()).toMatchObject({ items: [], loaded: false })
    expect(open({ 'GET /items': offline }).shown()).toEqual(['Latte'])
  })

  it('can be forgotten, and a stopped store does not write it again', async () => {
    const { store } = open({ 'GET /items': [milk], 'POST /items': noContent })
    await settle()
    localStorage.setItem('other', 'x')
    store.add({ name: 'Uova', qty: null, aisle: null })
    stops.splice(0).forEach((stop) => stop())
    forgetLists()
    await poll()
    expect(Object.keys(localStorage)).toEqual(['other'])
  })

  it('can be forgotten for every family but one', () => {
    for (const key of ['kinnook.items.f1', 'kinnook.items.f2', 'kinnook.items.f10', 'other']) localStorage.setItem(key, 'x')
    forgetLists('f1')
    expect(Object.keys(localStorage).sort()).toEqual(['kinnook.items.f1', 'other'])
  })

  it.each(['{', 'null', '{"items":3}', '{"items":[],"loaded":true,"queue":{}}', '{"items":[],"queue":[]}'])('is ignored when damaged: %s', async (saved) => {
    localStorage.setItem('kinnook.items.f1', saved)
    const { store, shown } = open({ 'GET /items': [milk] })
    expect(store.getSnapshot()).toMatchObject({ items: [], loaded: false })
    await settle()
    expect(shown()).toEqual(['Latte'])
  })

  it('is not needed: everything works while storage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const { store, shown } = open({ 'GET /items': [milk], 'POST /items': offline })
    await settle()
    store.add({ name: 'Uova', qty: null, aisle: null })
    store.check('i1', true)
    await settle()
    expect(shown()).toEqual(['Latte ✓', 'Uova'])
  })

  it('collects the changes of two windows of the same phone', async () => {
    const routes: Routes = { 'GET /items': [], 'POST /items': offline }
    const one = open(routes)
    const two = open(routes)
    await settle()
    one.store.add({ name: 'Uova', qty: null, aisle: null })
    two.store.add({ name: 'Pane', qty: null, aisle: null })
    expect(two.shown()).toEqual(['Uova', 'Pane'])
  })
})
