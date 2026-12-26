import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api.ts'
import { failure, hanging, luca, marta, me, noContent, offline, signedOut, stubApi } from '../test/api.ts'
import { App } from './App.tsx'
import { SessionProvider, useMe, useSession } from './session.tsx'

const title = () => screen.getByRole('heading', { level: 1 }).textContent

it('shows a loading state, then the app', async () => {
  stubApi({ 'GET /me': me })
  render(<App />)
  expect(screen.getByRole('status').textContent).toBe('Un momento…')
  expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

it('explains a missing connection and retries on tap', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': offline }
  stubApi(routes)
  render(<App />)
  expect(await screen.findByText(/senza connessione/)).toBeTruthy()
  routes['GET /me'] = me
  fireEvent.click(screen.getByRole('button', { name: 'Riprova' }))
  expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
})

it('retries by itself when the connection is back', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': offline }
  stubApi(routes)
  render(<App />)
  await screen.findByText(/senza connessione/)
  routes['GET /me'] = me
  fireEvent(window, new Event('online'))
  expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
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
  await screen.findByRole('button', { name: 'Aggiungi evento' })
  routes['GET /me'] = signedOut
  await act(async () => void (await api('/items').catch(() => {})))
  expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
  expect(title()).toBe('Kinnook')
})

it.each([
  ['a call of the session before this one', signedOut],
  ['a call for another family', failure(409, 'other_family')],
])('asks again who is signed in after %s, and stays if it is still so', async (_, answer) => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': me, 'GET /items': answer }
  const calls = stubApi(routes)
  render(<App />)
  await screen.findByRole('button', { name: 'Aggiungi evento' })
  calls.length = 0
  await act(async () => void (await api('/items').catch(() => {})))
  expect(calls.map(({ route }) => route)).toEqual(['GET /items', 'GET /me'])
  expect(screen.getByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
  expect(localStorage.getItem('kinnook.me')).not.toBeNull()
})

const resume = () => act(async () => void fireEvent(document, new Event('visibilitychange')))

it('keeps a form that is being filled in when a refresh fails', async () => {
  const routes: Parameters<typeof stubApi>[0] = { 'GET /me': signedOut }
  stubApi(routes)
  window.history.replaceState(null, '', '/crea-famiglia')
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Il tuo nome'), { target: { value: 'Marta' } })
  for (const answer of [offline, failure(500, 'internal_error'), signedOut]) {
    routes['GET /me'] = answer
    await resume()
    expect(screen.getByLabelText<HTMLInputElement>('Il tuo nome').value).toBe('Marta')
  }
})

describe('a device that was connected', () => {
  const start = async (answer: Parameters<typeof stubApi>[0][string]) => {
    stubApi({ 'GET /me': answer })
    const view = render(<App />)
    await act(async () => {})
    return view
  }
  const connect = async () => (await start(me)).unmount()

  it.each([
    ['without a connection', offline],
    ['while the server fails', failure(500, 'internal_error')],
  ])('opens %s', async (_, answer) => {
    await connect()
    await start(answer)
    expect(screen.getByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'La tua famiglia' }).textContent).toBe('M')
  })

  it('opens from what is saved when the network hangs, without waiting as long as a new device', async () => {
    const waits: { ms: number; end: AbortController }[] = []
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      waits.push({ ms, end: new AbortController() })
      return waits.at(-1)!.end.signal
    })
    try {
      const first = await start(hanging)
      expect(title()).toBe('Oggi')
      await act(async () => waits[0]!.end.abort())
      expect(screen.getByText(/senza connessione/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Riprova' })).toBeTruthy()
      first.unmount()

      await connect()
      const before = waits.length
      await start(hanging)
      expect(screen.queryByRole('button', { name: 'Aggiungi evento' })).toBeNull()
      await act(async () => waits[before]!.end.abort())
      expect(screen.getByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
      expect([waits[0]!.ms, waits[before]!.ms]).toEqual([10_000, 3000])
    } finally {
      timeout.mockRestore()
    }
  })

  it('is told when it was disconnected, and does not open offline any more', async () => {
    await connect()
    const { unmount } = await start(signedOut)
    expect(screen.getByText(/non è più collegato alla famiglia/)).toBeTruthy()
    await resume()
    expect(screen.getByText(/non è più collegato alla famiglia/)).toBeTruthy()
    unmount()
    await start(offline)
    expect(screen.getByText(/senza connessione/)).toBeTruthy()
  })

  it('is told when it is disconnected while the app is open', async () => {
    const routes: Parameters<typeof stubApi>[0] = { 'GET /me': me }
    stubApi(routes)
    render(<App />)
    await screen.findByRole('button', { name: 'Aggiungi evento' })
    routes['GET /me'] = signedOut
    await resume()
    expect(screen.getByText(/non è più collegato alla famiglia/)).toBeTruthy()
  })

  it('ignores a damaged copy', async () => {
    localStorage.setItem('kinnook.me', '{')
    await start(offline)
    expect(screen.getByText(/senza connessione/)).toBeTruthy()
  })
})

it('explains nothing to a device that was never connected', async () => {
  stubApi({ 'GET /me': signedOut })
  render(<App />)
  await screen.findByRole('button', { name: 'Ho un invito' })
  expect(screen.queryByText(/non è più collegato/)).toBeNull()
})

describe('a slow answer of GET /me', () => {
  function Probe() {
    const { session, signIn, logOut } = useSession()
    return (
      <>
        <output>{session.status === 'in' ? session.me.member.name : session.status}</output>
        <button onClick={() => signIn({ ...me, member: luca })}>signIn</button>
        <button onClick={() => void logOut()}>logOut</button>
      </>
    )
  }
  const shown = () => screen.getByRole('status').textContent

  /** Renders the provider; the answers of GET /me stay pending until the returned function gives them one. */
  function open() {
    const pending: ((answer: Response) => void)[] = []
    stubApi({ 'GET /me': () => new Promise<Response>((resolve) => pending.push(resolve)), 'POST /logout': noContent })
    render(<SessionProvider><Probe /></SessionProvider>)
    return (answer: Response) => act(async () => pending.splice(0).forEach((resolve) => resolve(answer)))
  }

  it.each([
    ['signed out', () => signedOut()],
    ['another member', () => Response.json(me)],
  ])('%s does not undo signIn', async (_, answer) => {
    const settle = open()
    fireEvent.click(screen.getByRole('button', { name: 'signIn' }))
    await settle(answer())
    expect(shown()).toBe('Luca')
    expect(localStorage.getItem('kinnook.me')).toContain('"member":{"id":"m2"')
  })

  it('does not undo logOut', async () => {
    const settle = open()
    await settle(Response.json(me))
    expect(shown()).toBe('Marta')
    await resume()
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'logOut' })))
    await settle(Response.json(me))
    expect(shown()).toBe('out')
    expect(localStorage.getItem('kinnook.me')).toBeNull()
  })
})
