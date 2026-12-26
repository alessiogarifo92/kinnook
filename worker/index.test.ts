import { exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'

it('answers a JSON 404 on an unknown API path', async () => {
  const res = await exports.default.fetch('https://kinnook.test/api/nope')
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'not_found' })
})

it('never lets API answers be cached', async () => {
  for (const path of ['health', 'nope']) {
    const res = await exports.default.fetch(`https://kinnook.test/api/${path}`)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  }
})
