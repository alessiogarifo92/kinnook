import { expect, it } from 'vitest'
import { appLink, shortAddress } from './app-link.ts'

it('is the address of the app and nothing else of the page', () => {
  window.history.replaceState(null, '', `/famiglia/m2/link?x=1#${'a'.repeat(43)}`)
  expect(appLink()).toBe(`${window.location.origin}/`)
})

it.each([
  ['https://kinnook.example.workers.dev/', 'kinnook…workers.dev'],
  ['https://www.kinnook.app/', 'www.kinnook.app'],
  ['https://kinnook.app/', 'kinnook.app'],
  ['http://localhost:5173/', 'localhost:5173'],
])('%s is shown as %s', (link, expected) => expect(shortAddress(link)).toBe(expected))
