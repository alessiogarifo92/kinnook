import { expect, it, vi } from 'vitest'
import { api, ApiError } from './api.ts'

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
