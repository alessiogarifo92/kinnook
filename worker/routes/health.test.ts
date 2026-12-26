import { env, exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import app from '../index.ts'

it('answers ok when the database is reachable', async () => {
  const res = await exports.default.fetch('https://kinnook.test/api/health')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ status: 'ok' })
})

it('answers a JSON 500 without details when the database fails', async () => {
  const DB = {
    prepare() {
      throw new Error('secret detail')
    },
  } as unknown as D1Database
  const res = await app.request('/api/health', {}, { ...env, DB })
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: 'internal_error' })
})
