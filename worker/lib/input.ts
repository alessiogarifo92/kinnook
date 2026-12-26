import type { Context } from 'hono'
import { apiError } from './errors.ts'

const MAX_NAME = 40

/** The JSON object in the request body. Its fields are unchecked. */
export async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw apiError(400, 'invalid_body')
  return body as Record<string, unknown>
}

/** A family or person name: trimmed, single spaces, 1 to 40 characters. */
export function readName(value: unknown) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (name === '' || name.length > MAX_NAME) throw apiError(400, 'invalid_name')
  return name
}
