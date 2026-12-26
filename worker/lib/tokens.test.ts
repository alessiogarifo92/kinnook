import { expect, it } from 'vitest'
import { hashToken, newToken, sameSecret } from './tokens.ts'

it('makes different URL-safe tokens of 256 bits', () => {
  const tokens = new Set(Array.from({ length: 50 }, newToken))
  expect(tokens.size).toBe(50)
  for (const token of tokens) expect(token).toMatch(/^[\w-]{43}$/)
})

it('hashes with SHA-256', async () => {
  expect(await hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

it('compares secrets of any length', async () => {
  expect(await sameSecret('secret', 'secret')).toBe(true)
  expect(await sameSecret('secret', 'secreT')).toBe(false)
  expect(await sameSecret('', 'secret')).toBe(false)
})
