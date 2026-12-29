import { beforeEach, expect, it } from 'vitest'
import { saveMe } from '../lib/me.ts'
import { me } from '../test/api.ts'
import { resumePath, savedPending, savePending } from './pending.ts'

const EMAIL = 'marta@example.com'
beforeEach(() => localStorage.clear())

it('starts the app at the code it was waiting for', () => {
  savePending({ purpose: 'create', email: EMAIL, sentAt: Date.now() })
  expect(resumePath('/')).toBe('/crea-famiglia/codice')
  expect(resumePath('/entra')).toBeNull()
  savePending({ purpose: 'recover', email: EMAIL, sentAt: Date.now() })
  expect(resumePath('/')).toBe('/recupero/codice')
  // A phone that is in a family opens on it.
  saveMe(me)
  expect(resumePath('/')).toBeNull()
})

it.each([600_000, -1000])('forgets a code sent %i ms ago, address included', (age) => {
  savePending({ purpose: 'create', email: EMAIL, sentAt: Date.now() - age })
  expect(savedPending()).toBeNull()
  expect(localStorage.length).toBe(0)
})

it('does without what it cannot read', () => {
  localStorage.setItem('kinnook.code', '{')
  expect(savedPending()).toBeNull()
})
