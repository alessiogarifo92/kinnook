import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Link, navigate, useHash, usePath } from './router.tsx'

function Path() {
  return <output>{usePath()}</output>
}

const path = () => screen.getByRole('status').textContent

it('follows navigate and the browser back button', async () => {
  render(<Path />)
  act(() => navigate('/spesa'))
  expect(path()).toBe('/spesa')
  expect(window.location.pathname).toBe('/spesa')

  window.history.back()
  await vi.waitFor(() => expect(path()).toBe('/'))
})

it('does not add a history entry for the current path', () => {
  const before = window.history.length
  navigate(window.location.pathname)
  expect(window.history.length).toBe(before)
})

it('Link navigates without loading the page', () => {
  render(<><Link href="/conti">Conti</Link><Path /></>)
  const notPrevented = fireEvent.click(screen.getByRole('link'))
  expect(notPrevented).toBe(false)
  expect(path()).toBe('/conti')
})

it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }])(
  'Link leaves %o clicks to the browser',
  (init) => {
    render(<><Link href="/conti">Conti</Link><Path /></>)
    // jsdom cannot open tabs: stop its default action after React has seen the event.
    let prevented = true
    window.addEventListener('click', (e) => { prevented = e.defaultPrevented; e.preventDefault() }, { once: true })
    fireEvent.click(screen.getByRole('link'), init)
    expect(prevented).toBe(false)
    expect(path()).toBe('/')
  },
)

it('follows the fragment, also when the browser changes only that', async () => {
  function Hash() {
    return <output>{useHash()}</output>
  }
  render(<Hash />)
  act(() => navigate('/entra#uno'))
  expect(path()).toBe('uno')
  act(() => navigate('/entra'))
  expect(path()).toBe('')
  window.location.hash = 'due'
  await vi.waitFor(() => expect(path()).toBe('due'))
})

it('replaces the current history entry when asked', () => {
  const before = window.history.length
  navigate('/conti', { replace: true })
  expect(window.location.pathname).toBe('/conti')
  expect(window.history.length).toBe(before)
})
