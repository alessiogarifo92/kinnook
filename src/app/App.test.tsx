import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { App } from './App.tsx'

const open = (path: string) => {
  window.history.replaceState(null, '', path)
  return render(<App />)
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const tabs = () => screen.getAllByRole('link').map((a) => a.textContent)
const currentTab = () => screen.queryByRole('link', { current: 'page' })?.textContent

it('always shows the five sections, in order', () => {
  open('/')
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
])('%s opens %s', (path, name, id) => {
  const { container } = open(path)
  expect(title()).toBe(name)
  expect(currentTab()).toBe(name)
  expect(container.querySelector('.app')?.getAttribute('data-section')).toBe(id)
  expect(screen.getByText(/in arrivo/)).toBeTruthy()
})

it('changes section from the tab bar', () => {
  open('/')
  fireEvent.click(screen.getByRole('link', { name: 'Spesa' }))
  expect(title()).toBe('Spesa')
})

it('explains an unknown address and leads back to Oggi', () => {
  open('/spese')
  expect(title()).toBe('Pagina non trovata')
  expect(currentTab()).toBeUndefined()
  fireEvent.click(screen.getByRole('button', { name: 'Vai a Oggi' }))
  expect(title()).toBe('Oggi')
})
