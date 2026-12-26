import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { api } from '../lib/api.ts'
import { failure, luca, marta, me, offline, signedOut, stubApi } from '../test/api.ts'
import { App } from './App.tsx'
import { SessionProvider, useMe, useSession } from './session.tsx'

const title = () => screen.getByRole('heading', { level: 1 }).textContent

it('shows a loading state, then the app', async () => {
  stubApi({ 'GET /me': me })
  render(<App />)
  expect(screen.getByRole('status').textContent).toBe('Un momento…')
  expect(await screen.findByText('Sezione in arrivo')).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

it('explains a missing connection and retries on tap', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': offline }
  stubApi(routes)
  render(<App />)
  expect(await screen.findByText(/senza connessione/)).toBeTruthy()
  routes['GET /me'] = me
  fireEvent.click(screen.getByRole('button', { name: 'Riprova' }))
  expect(await screen.findByText('Sezione in arrivo')).toBeTruthy()
})

it('retries by itself when the connection is back', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': offline }
  stubApi(routes)
  render(<App />)
  await screen.findByText(/senza connessione/)
  routes['GET /me'] = me
  fireEvent(window, new Event('online'))
  expect(await screen.findByText('Sezione in arrivo')).toBeTruthy()
})

it('explains a server error', async () => {
  stubApi({ 'GET /me': failure(500, 'internal_error') })
  render(<App />)
  expect(await screen.findByText(/Qualcosa non ha funzionato/)).toBeTruthy()
})

it('keeps the app open when a refresh fails, and follows it when it succeeds', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': me }
  stubApi(routes)
  function Names() {
    return <p>{useMe().members.map((member) => member.name).join()}</p>
  }
  function Probe() {
    return useSession().session.status === 'in' ? <Names /> : null
  }
  render(<SessionProvider><Probe /></SessionProvider>)
  await screen.findByText('Marta,Luca,Anna')

  routes['GET /me'] = offline
  await act(async () => fireEvent(document, new Event('visibilitychange')))
  expect(screen.getByText('Marta,Luca,Anna')).toBeTruthy()

  routes['GET /me'] = { ...me, members: [marta, luca] }
  fireEvent(document, new Event('visibilitychange'))
  expect(await screen.findByText('Marta,Luca')).toBeTruthy()
})

it('goes back to the welcome screen when any call finds the session ended', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': me, 'GET /items': signedOut }
  stubApi(routes)
  render(<App />)
  await screen.findByText('Sezione in arrivo')
  routes['GET /me'] = signedOut
  await act(async () => void (await api('/items').catch(() => {})))
  expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
  expect(title()).toBe('Kinnook')
})
