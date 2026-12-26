import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { me, signedOut, stubApi } from '../test/api.ts'
import { App } from './App.tsx'

const open = async (path: string) => {
  stubApi({ 'GET /me': me })
  window.history.replaceState(null, '', path)
  const view = render(<App />)
  await screen.findByRole('link', { name: 'La tua famiglia' })
  return view
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const tabs = () => within(screen.getByRole('navigation')).getAllByRole('link').map((a) => a.textContent)
const currentTab = () => screen.queryByRole('link', { current: 'page' })?.textContent

it('always shows the five sections, in order', async () => {
  await open('/')
  expect(tabs()).toEqual(['Oggi', 'Agenda', 'Spesa', 'Conti', 'Ricette'])
})

it.each([
  ['/', 'Oggi', 'today'],
  ['/agenda', 'Agenda', 'calendar'],
  ['/spesa', 'Spesa', 'shopping'],
  ['/conti', 'Conti', 'expenses'],
  ['/ricette', 'Ricette', 'recipes'],
  ['/ricette/', 'Ricette', 'recipes'],
  ['/ricette/abc', 'Ricette', 'recipes'],
])('%s opens %s', async (path, name, id) => {
  const { container } = await open(path)
  expect(title()).toBe(name)
  expect(currentTab()).toBe(name)
  expect(container.querySelector('.app')?.getAttribute('data-section')).toBe(id)
  if (id !== 'shopping' && id !== 'calendar') expect(screen.getByText(/in arrivo/)).toBeTruthy()
})

it('changes section from the tab bar', async () => {
  await open('/')
  fireEvent.click(screen.getByRole('link', { name: 'Spesa' }))
  expect(title()).toBe('Spesa')
})

it('explains an unknown address and leads back to Oggi', async () => {
  await open('/spese')
  expect(title()).toBe('Pagina non trovata')
  expect(currentTab()).toBeUndefined()
  fireEvent.click(screen.getByRole('button', { name: 'Vai a Oggi' }))
  expect(title()).toBe('Oggi')
})

it('opens the family page from the avatar', async () => {
  await open('/spesa')
  fireEvent.click(screen.getByRole('link', { name: 'La tua famiglia' }))
  expect(title()).toBe('Famiglia')
  expect(tabs()).toHaveLength(5)
  expect(currentTab()).toBeUndefined()
})

it.each([
  ['/', 'Kinnook'],
  ['/spesa', 'Kinnook'],
  ['/famiglia', 'Kinnook'],
  ['/crea-famiglia', 'Nuova famiglia'],
  ['/entra', 'Entra'],
  ['/recupero', 'Recupero'],
])('signed out, %s shows %s without tabs', async (path, name) => {
  stubApi({ 'GET /me': signedOut })
  window.history.replaceState(null, '', path)
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name })).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
  expect(screen.queryByRole('link', { name: 'La tua famiglia' })).toBeNull()
})
