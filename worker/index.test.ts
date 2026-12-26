import { expect, it } from 'vitest'
import { call, createFamily } from './test/families.ts'

it('answers a JSON 404 on an unknown API path', async () => {
  const res = await (await createFamily('Rossi', 'Marta')).call('/nope')
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'not_found' })
})

it('tells nothing to a signed-out client, not even which paths exist', async () => {
  const res = await call('/nope')
  expect(res.status).toBe(401)
  expect(await res.json()).toEqual({ error: 'signed_out' })
})

it('never lets API answers be cached', async () => {
  for (const path of ['/health', '/nope']) {
    const res = await call(path)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  }
})
