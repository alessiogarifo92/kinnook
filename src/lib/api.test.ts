import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, serverNow } from './api.ts'
import { holdUpdate, releaseUpdate } from './update.ts'

vi.mock('./update.ts', () => ({ holdUpdate: vi.fn(), releaseUpdate: vi.fn() }))

function stubFetch(answer: Response | Error) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    if (answer instanceof Error) throw answer
    return answer
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

it('returns the JSON answer of a GET', async () => {
  const fetch = stubFetch(Response.json({ status: 'ok' }))
  await expect(api('/health')).resolves.toEqual({ status: 'ok' })
  expect(fetch).toHaveBeenCalledWith('/api/health', { method: 'GET' })
})

it('sends the body as JSON', async () => {
  const fetch = stubFetch(Response.json({}))
  await api('/items', { method: 'POST', body: { name: 'Latte' } })
  expect(fetch).toHaveBeenCalledWith('/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"name":"Latte"}',
  })
})

it('says which family the call is for', async () => {
  const fetch = stubFetch(new Response(null, { status: 204 }))
  await api('/items/1', { method: 'DELETE', family: 'f1' })
  expect(fetch).toHaveBeenCalledWith('/api/items/1', { method: 'DELETE', headers: { 'X-Family-Id': 'f1' } })
})

it('returns undefined for an empty 204 answer', async () => {
  stubFetch(new Response(null, { status: 204 }))
  await expect(api('/items/1', { method: 'DELETE' })).resolves.toBeUndefined()
})

it.each([
  ['an API error', Response.json({ error: 'not_found' }, { status: 404 }), 404, 'not_found'],
  ['an error that is not JSON', new Response('<h1>Bad gateway</h1>', { status: 502 }), 502, 'invalid_response'],
  ['an error without a code', Response.json(null, { status: 500 }), 500, 'invalid_response'],
  ['a success that is not JSON', new Response('<!doctype html>'), 200, 'invalid_response'],
  ['no connection', new TypeError('Failed to fetch'), 0, 'offline'],
])('throws an ApiError for %s', async (_, answer, status, code) => {
  stubFetch(answer)
  const error = await api('/x').catch((e: unknown) => e)
  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({ status, code })
})

it('gives up when its signal says so', async () => {
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) =>
    new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))),
  )
  const controller = new AbortController()
  const answer = api('/items', { signal: controller.signal }).catch((e: unknown) => e)
  controller.abort()
  expect(await answer).toMatchObject({ status: 0, code: 'offline' })
})

it.each([
  ['an answer', () => new Response(null, { status: 204 })],
  ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
])('a new version of the app waits for a change until %s has been dealt with', async (_, answer) => {
  // The tests before this one have changes to release.
  await new Promise((resolve) => setTimeout(resolve))
  vi.clearAllMocks()
  vi.stubGlobal('fetch', async () => answer())
  await api('/items', { method: 'POST' }).catch(() => {})
  expect(holdUpdate).toHaveBeenCalledOnce()
  // What follows the answer, like leaving the form, still belongs to the change.
  expect(releaseUpdate).not.toHaveBeenCalled()
  await new Promise((resolve) => setTimeout(resolve))
  expect(vi.mocked(releaseUpdate).mock.calls).toEqual(vi.mocked(holdUpdate).mock.calls)
})

it('a new version of the app does not wait for a read', async () => {
  vi.clearAllMocks()
  stubFetch(Response.json({}))
  await api('/items')
  expect(holdUpdate).not.toHaveBeenCalled()
})

describe('serverNow', () => {
  const NOW = Date.parse('2026-01-02T10:00:00.400Z')
  const answer = (date: string | null, status = 200) => Response.json({}, { status, headers: date ? { Date: date } : {} })
  const skew = async (response: Response, tookMs = 0) => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    vi.stubGlobal('fetch', async () => {
      vi.setSystemTime(NOW + tookMs)
      return response
    })
    await api('/x').catch(() => {})
    return serverNow() - Date.now()
  }
  afterEach(async () => {
    await skew(answer('Fri, 02 Jan 2026 10:00:00 GMT'))
    vi.useRealTimers()
  })

  it('is the clock of the phone when the two agree, also after a slow answer', async () => {
    expect(await skew(answer('Fri, 02 Jan 2026 10:00:00 GMT'))).toBe(0)
    expect(await skew(answer('Fri, 02 Jan 2026 10:00:00 GMT'), 9000)).toBe(0)
    expect(await skew(answer('Fri, 02 Jan 2026 10:00:09 GMT'), 9000)).toBe(0)
  })

  it('corrects a clock that is ahead or behind, never into the future of the server', async () => {
    expect(await skew(answer('Fri, 02 Jan 2026 09:00:00 GMT'))).toBe(-3_600_400)
    expect(await skew(answer('Fri, 02 Jan 2026 11:00:00 GMT'))).toBe(3_599_600)
    // The clock was put right.
    expect(await skew(answer('Fri, 02 Jan 2026 10:00:00 GMT'))).toBe(0)
  })

  it('keeps what it knew after an answer without a date, or not from the Worker', async () => {
    await skew(answer('Fri, 02 Jan 2026 09:00:00 GMT'))
    expect(await skew(answer(null))).toBe(-3_600_400)
    const page = new Response('<!doctype html>', { headers: { Date: 'Thu, 01 Jan 1970 00:00:00 GMT' } })
    expect(await skew(page)).toBe(-3_600_400)
  })
})
