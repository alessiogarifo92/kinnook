import { expect, it } from 'vitest'
import { ApiError } from './api.ts'
import { errorMessage } from './messages.ts'

it('explains the known errors and has an answer for the others', () => {
  expect(errorMessage(new ApiError(410, 'invite_used'))).toContain('già stato usato')
  expect(errorMessage(new ApiError(410, 'invite_expired'))).toContain('scaduto')
  expect(errorMessage(new ApiError(0, 'offline'))).toContain('senza connessione')
  const generic = 'Qualcosa non ha funzionato. Riprova.'
  expect(errorMessage(new ApiError(500, 'internal_error'))).toBe(generic)
  expect(errorMessage(new ApiError(500, 'toString'))).toBe(generic)
  expect(errorMessage(new Error('x'))).toBe(generic)
})
